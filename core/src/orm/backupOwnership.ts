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
  const tenantIdsInRestore = new Set((plan.get('Tenant') ?? await db.collection('Tenant').find({}).toArray()).map((tenant) => String(tenant._id)))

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
      if (await db.collection('RakunMovedContent').findOne({ _id: `${name}:${String(document._id)}` } as never))
        throwAppError('CONFLICT', { key: 'TRANSFER_SOURCE_MOVED' })
      const live = current.get(String(document._id))
      if (live) {
        document.owner = live.owner
        document.tenantId = live.tenantId
        document._editorialRoleId = live._editorialRoleId
        document.createdBy = live.createdBy
      }
      const owner = OwnerSchema.parse(
        transformObjectIdsToStrings(
          document.owner ??
            userOwner(
              userIds.has(String(document.createdBy)) ? String(document.createdBy) : UNKNOWN_USER_ID
            )
        )
      )
      if (document.tenantId && (!tenantsEnabled() || !tenantIdsInRestore.has(String(document.tenantId)))) throwAppError('CONFLICT', { key: 'TENANT_UNAVAILABLE' })
      if (owner.type === 'tenant') {
        if (!tenantsEnabled() || String(document.tenantId) !== owner.id || !tenantIdsInRestore.has(owner.id)) throwAppError('FORBIDDEN', { reason: 'The restored tenant owner is unavailable' })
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
    // Legacy snapshots inherit the family's authoritative owner as well.
    const byId = new Map(documents.map((document) => [String(document._id), document]))
    for (const document of documents) {
      if (!current.has(String(document._id)) && document._localeVariantGroupId) {
        const primary = byId.get(String(document._localeVariantGroupId))
        if (primary) document.owner = primary.owner
      }
    }
  }
  if (plan.has('Tenant')) {
    const tenantIds = new Set(plan.get('Tenant')!.map((t) => String(t._id)))
    for (const ct of getContentTypes().filter(supportsOwnership)) {
      const docs = plan.get(ct.name) ?? await db.collection(ct.name).find({ tenantId: { $ne: null } }).toArray()
      if (docs.some((d) => d.tenantId && !tenantIds.has(String(d.tenantId)))) throwAppError('CONFLICT', { key: 'TENANT_HAS_CONTENT' })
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
