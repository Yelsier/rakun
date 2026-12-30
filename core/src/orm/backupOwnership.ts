import { tenantsEnabled } from '../tenants/context'
import type { Db, Document } from 'mongodb'
import { getContentTypeByName, getContentTypes } from '../lib/Registry'
import {
  OwnerSchema,
  supportsOwnership,
  UNKNOWN_ROLE_ID,
  UNKNOWN_USER_ID,
  userOwner,
} from '../lib/ownership'
import { throwAppError } from '../lib/errors'
import { parseId } from './utils/parseId'
import { ensureUnknownUser } from './ownershipMigration'
import { transformObjectIdsToStrings } from './utils/transformObjectIdsToStrings'
import { transformStringToObjectIds } from './utils/transformStringToObjectIds'

/** Prepare and validate the entire restore before deleting any live collection. */
export const prepareBackupOwnership = async (db: Db, plan: Map<string, Document[]>) => {
  await ensureUnknownUser(db)
  for (const [name, id] of [
    ['ManagerUser', UNKNOWN_USER_ID],
    ['ManagerRole', UNKNOWN_ROLE_ID],
  ] as const) {
    const documents = plan.get(name)
    if (!documents) continue
    const technical = await db.collection(name).findOne({ _id: parseId(id) })
    plan.set(name, [...documents.filter((document) => String(document._id) !== id), technical!])
  }
  const users = plan.get('ManagerUser') ?? (await db.collection('ManagerUser').find({}).toArray())
  const userIds = new Set(users.map((user) => String(user._id)))
  const tenantIdsInRestore = new Set(
    (plan.get('Tenant') ?? (await db.collection('Tenant').find({}).toArray())).map((tenant) =>
      String(tenant._id)
    )
  )

  for (const [name, documents] of plan) {
    const contentType = getContentTypeByName(name)
    if (!contentType || !supportsOwnership(contentType)) continue
    const current = new Map(
      (await db.collection(name).find({}).toArray()).map((document) => [
        String(document._id),
        document,
      ])
    )
    for (const document of documents) {
      for (const id of [document._id, document._localeVariantGroupId].filter(Boolean)) {
        if (
          await db
            .collection('RakunMovedContent')
            .findOne({ _id: `${name}:${String(id)}` } as never)
        )
          throwAppError('CONFLICT', { key: 'TRANSFER_SOURCE_MOVED' })
      }
      const live = current.get(String(document._id))
      if (live) {
        document.owner = live.owner
        document.tenantId = live.tenantId
        document._editorialRoleId = live._editorialRoleId
        document.createdBy = live.createdBy
        document._localeVariantGroupId = live._localeVariantGroupId
        document._localeVariantRole = live._localeVariantRole
      }
    }
    // A deleted variant can predate an accepted family transfer. Resolve its
    // authoritative metadata before validating the old snapshot's tenant/owner.
    const byId = new Map(documents.map((document) => [String(document._id), document]))
    for (const document of documents) {
      if (current.has(String(document._id)) || !document._localeVariantGroupId) continue
      const familyId = String(document._localeVariantGroupId)
      const primary = current.get(familyId) ?? byId.get(familyId)
      if (primary && primary !== document) {
        document.owner = primary.owner
        document.tenantId = primary.tenantId
        document._editorialRoleId = primary._editorialRoleId
      }
    }
    for (const document of documents) {
      const live = current.get(String(document._id))
      if (contentType.versioning) {
        const latest = await db
          .collection('ContentVersion')
          .findOne(
            { contentType: name, documentId: String(document._id) },
            { sort: { revision: -1 }, projection: { revision: 1 } }
          )
        const restoredRevisions = (plan.get('ContentVersion') ?? [])
          .filter(
            (version) =>
              version.contentType === name && String(version.documentId) === String(document._id)
          )
          .map((version) => Number(version.revision ?? 0))
        // A restore must not reuse an old history identity or collaboration
        // revision, even when the document was deleted after the backup.
        document._revision =
          Math.max(
            Number(document._revision ?? 0),
            Number(live?._revision ?? 0),
            Number(latest?.revision ?? 0),
            ...restoredRevisions
          ) + 1
      }
      const owner = OwnerSchema.parse(
        transformObjectIdsToStrings(
          document.owner ??
            userOwner(
              userIds.has(String(document.createdBy)) ? String(document.createdBy) : UNKNOWN_USER_ID
            )
        )
      )
      if (
        document.tenantId &&
        (!tenantsEnabled() || !tenantIdsInRestore.has(String(document.tenantId)))
      )
        throwAppError('CONFLICT', { key: 'TENANT_UNAVAILABLE' })
      if (owner.type === 'tenant') {
        if (
          !tenantsEnabled() ||
          String(document.tenantId) !== owner.id ||
          !tenantIdsInRestore.has(owner.id)
        )
          throwAppError('FORBIDDEN', { reason: 'The restored tenant owner is unavailable' })
        document.owner = transformStringToObjectIds(owner)
        continue
      }
      if (!userIds.has(owner.id)) {
        if (live)
          throwAppError('CONFLICT', {
            key: 'USER_OWNS_CONTENT',
            message: 'A backup cannot remove a current content owner',
          })
        document.owner = transformStringToObjectIds(userOwner(UNKNOWN_USER_ID))
      } else {
        document.owner = transformStringToObjectIds(owner)
      }
    }
    // Missing legacy owners are resolved above; apply the primary's resolved
    // identity once more without depending on snapshot insertion order.
    for (const document of documents) {
      if (!current.has(String(document._id)) && document._localeVariantGroupId) {
        const primary = byId.get(String(document._localeVariantGroupId))
        if (primary) {
          document.owner = primary.owner
          document.tenantId = primary.tenantId
          document._editorialRoleId = primary._editorialRoleId
        }
      }
    }
  }
  if (plan.has('Tenant')) {
    const tenantIds = new Set(plan.get('Tenant')!.map((t) => String(t._id)))
    const pending = await db.collection('ContentTransfer').find({ status: 'pending' }).toArray()
    for (const proposal of [...pending, ...(plan.get('ContentTransfer') ?? [])]) {
      if (proposal.status !== 'pending') continue
      if (
        [proposal.tenantId, proposal.destinationTenantId].some(
          (id) => id && !tenantIds.has(String(id))
        )
      )
        throwAppError('CONFLICT', { key: 'TENANT_HAS_PENDING_TRANSFERS' })
    }
    for (const ct of getContentTypes().filter(
      (ct) => supportsOwnership(ct) || ['ContentTemplate', 'TemplateContent'].includes(ct.name)
    )) {
      const docs =
        plan.get(ct.name) ??
        (await db
          .collection(ct.name)
          .find({ tenantId: { $ne: null } })
          .toArray())
      if (docs.some((d) => d.tenantId && !tenantIds.has(String(d.tenantId))))
        throwAppError('CONFLICT', { key: 'TENANT_HAS_CONTENT' })
    }
  }
  if (plan.has('ManagerUser')) {
    for (const contentType of getContentTypes().filter(supportsOwnership)) {
      const documents =
        plan.get(contentType.name) ??
        (await db.collection(contentType.name).find({ 'owner.type': 'user' }).toArray())
      if (
        documents.some(
          (document) => document.owner?.type === 'user' && !userIds.has(String(document.owner.id))
        )
      ) {
        throwAppError('CONFLICT', {
          key: 'USER_OWNS_CONTENT',
          message: 'A backup cannot remove a current content owner',
        })
      }
    }
  }
}
