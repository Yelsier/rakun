import type { Db } from 'mongodb'
import { observeOperation } from '../commands/lifecycle'
import { getContentTypes } from '../lib/Registry'
import {
  OwnerSchema,
  supportsOwnership,
  UNKNOWN_ROLE_ID,
  UNKNOWN_USER_ID,
  userOwner,
} from '../lib/ownership'
import type { DBService } from './dbService'
import { parseId } from './utils/parseId'
import { transformObjectIdsToStrings } from './utils/transformObjectIdsToStrings'
import { transformStringToObjectIds } from './utils/transformStringToObjectIds'

const marker = 'rakun.unknown'

export const ensureUnknownUser = async (db: Db) => {
  let missingIdentity = false
  for (const [collection, id] of [
    ['ManagerRole', UNKNOWN_ROLE_ID],
    ['ManagerUser', UNKNOWN_USER_ID],
  ] as const) {
    const existing = await db.collection(collection).findOne({ _id: parseId(id) })
    if (!existing) missingIdentity = true
    if (existing && existing.systemIdentity !== marker) {
      throw new Error(`Reserved ownership identity is already in use: ${collection}`)
    }
  }
  if (!missingIdentity) return
  await observeOperation(
    'ownership.unknown.initialize',
    async () => {
      await db.collection('ManagerRole').updateOne(
        { _id: parseId(UNKNOWN_ROLE_ID) },
        {
          $setOnInsert: {
            _type: 'ManagerRole',
            name: 'Rakun Unknown (technical)',
            permissions: [],
            systemIdentity: marker,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        },
        { upsert: true }
      )
      await db.collection('ManagerUser').updateOne(
        { _id: parseId(UNKNOWN_USER_ID) },
        {
          $setOnInsert: {
            _type: 'ManagerUser',
            name: 'Unknown',
            user: 'rakun-unknown',
            email: 'unknown@rakun.invalid',
            password: '!',
            twoFactorEnabled: false,
            role: { _id: parseId(UNKNOWN_ROLE_ID), type: 'existing', contentType: 'ManagerRole' },
            systemIdentity: marker,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        },
        { upsert: true }
      )
    },
    { actor: { type: 'system' }, resource: { type: 'ManagerUser', id: UNKNOWN_USER_ID } }
  )
}

/** Idempotent backfill: each document is its own checkpoint; authorship is untouched. */
export const runOwnershipMigration = async (service: DBService) => {
  const db = service.rawDB as Db
  await ensureUnknownUser(db)
  for (const contentType of getContentTypes().filter(supportsOwnership)) {
    const collection = db.collection(contentType.name)
    await collection.createIndex({ 'owner.type': 1, 'owner.id': 1 })
    const missing = { $or: [{ owner: { $exists: false } }, { owner: null }] }
    if (!(await collection.findOne(missing))) continue

    await observeOperation(
      'ownership.migrate',
      async () => {
        // Primaries must be assigned first, so all members inherit their family's owner.
        for await (const document of collection.find(missing).sort({ _localeVariantRole: 1 })) {
          let owner = userOwner(UNKNOWN_USER_ID)
          const creator = document.createdBy
          if (
            creator &&
            (await db
              .collection('ManagerUser')
              .findOne({ _id: { $in: [creator, transformStringToObjectIds(String(creator))] } }))
          ) {
            owner = userOwner(String(creator))
          }
          if (document._localeVariantGroupId) {
            const primary = await collection.findOne({
              $or: [
                { _id: transformStringToObjectIds(document._localeVariantGroupId) },
                {
                  _localeVariantGroupId: document._localeVariantGroupId,
                  _localeVariantRole: 'primary',
                },
              ],
            })
            if (primary?.owner) {
              owner = OwnerSchema.parse(transformObjectIdsToStrings(primary.owner))
            }
          }
          await collection.updateOne(
            { _id: document._id, ...missing },
            {
              $set: { owner: transformStringToObjectIds(owner) },
            }
          )
        }
        if (await collection.countDocuments(missing)) {
          throw new Error(`Ownership migration incomplete: ${contentType.name}`)
        }
      },
      { actor: { type: 'system' }, resource: { type: contentType.name, id: 'ownership-v1' } }
    )
  }
}
