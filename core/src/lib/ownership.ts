import { z } from 'zod'
import type ContentType from './ContentType'

export const OwnerSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('user'), id: z.string().min(1) }).strict(),
  z.object({ type: z.literal('tenant'), id: z.string().min(1) }).strict(),
])

export type Owner = z.infer<typeof OwnerSchema>

// Reserved identities are never usable manager accounts, even if a role is changed.
export const UNKNOWN_USER_ID = '000000000000000000000001'
export const UNKNOWN_ROLE_ID = '000000000000000000000002'

export const isTechnicalUser = (user: { _id?: unknown } | null | undefined) =>
  String(user?._id ?? '') === UNKNOWN_USER_ID

export const userOwner = (id: string): Owner => ({ type: 'user', id })

export const getUserOwnerId = (document: { owner?: unknown }): string | null => {
  const parsed = OwnerSchema.safeParse(document.owner)
  return parsed.success && parsed.data.type === 'user' ? parsed.data.id : null
}

export const isUserOwner = (document: { owner?: unknown }, userId: string) =>
  userId !== UNKNOWN_USER_ID && getUserOwnerId(document) === userId

export const userOwnershipFilter = (userId: string) => ({
  'owner.type': 'user',
  'owner.id': userId === UNKNOWN_USER_ID ? { $in: [] as string[] } : userId,
})

// Internal records opt in explicitly; users, roles, logs and configuration do not.
export const supportsOwnership = (contentType: ContentType) =>
  contentType.ownership ?? !contentType.isInternal
