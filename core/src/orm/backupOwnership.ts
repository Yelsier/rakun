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
      const live = current.get(String(document._id))
      if (live) {
        document.owner = live.owner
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
      if (owner.type === 'tenant')
        throwAppError('FORBIDDEN', { reason: 'Tenant ownership is not enabled' })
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
