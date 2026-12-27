import { assertSpaceImmutable, getSpaceContext, tenantsEnabled } from '../tenants/context'
import { prepareSpace } from '../tenants/persistence'
import type { Db } from 'mongodb'
import type ContentType from '../lib/ContentType'
import {
  OwnerSchema,
  supportsOwnership,
  UNKNOWN_ROLE_ID,
  UNKNOWN_USER_ID,
  userOwner,
} from '../lib/ownership'
import { getContentTypes } from '../lib/Registry'
import { throwAppError } from '../lib/errors'
import type { MongoOperationContext } from './mongoContext'
import { parseId } from './utils/parseId'
import { isId } from '../lib/utils/id'
import { transformObjectIdsToStrings } from './utils/transformObjectIdsToStrings'

export const assertImmutableOwnership = (data: Record<string, unknown>) => {
  assertSpaceImmutable(data)
  if (Object.keys(data).some((key) => key === 'owner' || key.startsWith('owner.'))) {
    throwAppError('FORBIDDEN', { reason: 'Ownership changes require an accepted transfer' })
  }
}

export const assertMutableIdentity = (contentType: ContentType, id: string) => {
  if (
    (contentType.name === 'ManagerUser' && id === UNKNOWN_USER_ID) ||
    (contentType.name === 'ManagerRole' && id === UNKNOWN_ROLE_ID)
  ) {
    throwAppError('FORBIDDEN', { reason: 'Reserved technical identities cannot be changed' })
  }
}

export const prepareOwnership = async (
  db: Db,
  contentType: ContentType,
  data: Record<string, unknown>,
  actorId?: string,
  context?: MongoOperationContext,
  intent: 'create' | 'restore-existing' | 'restore-deleted' = 'create'
) => {
  if (!supportsOwnership(contentType)) {
    const { owner: _, ...record } = data
    return prepareSpace(db, contentType, record, context, intent !== 'create')
  }
  for (const id of [data._id, data._localeVariantGroupId].filter((id) => typeof id === 'string')) {
    if (await db.collection('RakunMovedContent').findOne({ _id: `${contentType.name}:${id}` } as never, context))
      throwAppError('CONFLICT', { key: 'TRANSFER_SOURCE_MOVED' })
  }
  data = await prepareSpace(db, contentType, data, context, intent !== 'create')
  let owner = OwnerSchema.parse(
    data.owner ??
      (data.tenantId
        ? { type: 'tenant', id: String(data.tenantId) }
        : userOwner(
            actorId ?? (typeof data.createdBy === 'string' ? data.createdBy : UNKNOWN_USER_ID)
          ))
  )
  let createdBy = data.createdBy
  // A variant is part of the same family, even when another editor creates it.
  if (intent !== 'restore-existing' && typeof data._localeVariantGroupId === 'string') {
    const primary = await db.collection(contentType.name).findOne(
      {
        $or: [
          { _id: parseId(data._localeVariantGroupId) },
          {
            _localeVariantGroupId: parseId(data._localeVariantGroupId),
            _localeVariantRole: 'primary',
          },
        ],
      },
      context
    )
    if (primary) {
      const family = transformObjectIdsToStrings(primary)
      owner = OwnerSchema.parse(family.owner)
      if (String(family.tenantId ?? '') !== String(data.tenantId ?? ''))
        throwAppError('FORBIDDEN', { reason: 'Variants must share their space' })
      if (intent === 'create') createdBy = family.createdBy
    }
  }
  if (owner.type === 'tenant') {
    if (!tenantsEnabled() || owner.id !== data.tenantId)
      throwAppError('FORBIDDEN', { reason: 'Tenant owners must match their space' })
    return { ...data, owner, createdBy }
  }
  if (
    owner.id !== UNKNOWN_USER_ID &&
    (!isId(owner.id).success ||
      !(await db.collection('ManagerUser').findOne({ _id: parseId(owner.id) }, context)))
  ) {
    if (intent === 'create' && data.owner !== undefined) {
      throwAppError('FORBIDDEN', { reason: 'The proposed content owner does not exist' })
    }
    owner = userOwner(UNKNOWN_USER_ID)
  }
  return { ...data, owner, createdBy }
}

export const guardIdentityDeletion = async (
  db: Db,
  contentType: ContentType,
  documents: Array<{ _id: unknown }>,
  context?: MongoOperationContext
) => {
  if (contentType.name !== 'ManagerUser' && contentType.name !== 'ManagerRole') return
  for (const document of documents) {
    assertMutableIdentity(contentType, String(document._id))
    if (contentType.name !== 'ManagerUser') continue
    for (const ownedType of getContentTypes().filter(supportsOwnership)) {
      if (
        await db.collection(ownedType.name).findOne(
          {
            'owner.type': 'user',
            'owner.id': document._id,
          },
          context
        )
      ) {
        throwAppError('CONFLICT', {
          key: 'USER_OWNS_CONTENT',
          message: 'Transfer or delete owned content before deleting this user',
        })
      }
    }
  }
}

// Acceptance locks the same user record in its transaction. Claim deletion
// before checking owned content, so an ordinary standalone delete cannot use a
// pre-transfer ownership check after waiting for an acceptance to commit.
export const beginOwnerDeletion = async (
  db: Db,
  contentType: ContentType,
  documents: Array<{ _id: unknown }>,
  context?: MongoOperationContext
) => {
  const tokens: Array<{ id: unknown; token: string }> = []
  const release = async () => {
    for (const { id, token } of tokens)
      await db
        .collection('ManagerUser')
        .updateOne(
          { _id: id, _ownershipDeleting: token } as never,
          { $unset: { _ownershipDeleting: '' } },
          context
        )
  }
  if (contentType.name !== 'ManagerUser') return release
  try {
    for (const document of documents) {
      assertMutableIdentity(contentType, String(document._id))
      const token = crypto.randomUUID()
      const claimed = await db
        .collection('ManagerUser')
        .updateOne(
          { _id: document._id, _ownershipDeleting: { $exists: false } } as never,
          { $set: { _ownershipDeleting: token } },
          context
        )
      if (!claimed.matchedCount) throwAppError('CONFLICT', { key: 'OWNER_DELETION_BUSY' })
      tokens.push({ id: document._id, token })
    }
    return release
  } catch (error) {
    if (!context?.session) await release()
    throw error
  }
}
