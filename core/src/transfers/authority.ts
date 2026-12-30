import type { Db, Document } from 'mongodb'
import type ContentType from '../lib/ContentType'
import type { ManagerUserSchema } from '../internal-content-types/ManagerUser'
import type { MongoOperationContext } from '../orm/mongoContext'
import {
  getContentPermission,
  getOwnershipTransferPermission,
  hasPermissions,
} from '../lib/Permissions'
import { getAppErrorShape, throwAppError } from '../lib/errors'
import { isTechnicalUser } from '../lib/ownership'
import { parseId } from '../orm/utils/parseId'
import { transformObjectIdsToStrings as decode } from '../orm/utils/transformObjectIdsToStrings'
import { tenantsEnabled } from '../tenants/context'
import { effectiveTenantRolePermissions } from '../tenants/permissions'
import { TENANT_ACCESS_ANY } from '../tenants/types'
import { typeFor } from './proposal'
import { destinationSpace } from './package'

const lockRecord = async (
  db: Db,
  name: string,
  document: Document | null,
  context?: MongoOperationContext
) => {
  if (document && context?.session)
    await db
      .collection(name)
      .updateOne({ _id: document._id }, { $inc: { _transferFence: 1 } }, context)
}

// Reload both ends from the database, independently of the caller's session
// role. During acceptance, write the authority records to serialize concurrent
// membership, ceiling and permission changes with this transaction.
export const actor = async (
  db: Db,
  id: string,
  tenantId?: string,
  context?: MongoOperationContext,
  memberOnly = false
): Promise<ManagerUserSchema> => {
  const user = await db
    .collection('ManagerUser')
    .findOne({ _id: parseId(id), _ownershipDeleting: { $exists: false } }, context)
  if (!user || isTechnicalUser(user)) throwAppError('FORBIDDEN')
  const globalRole = await db.collection('ManagerRole').findOne({ _id: user.role?._id }, context)
  if (!globalRole) throwAppError('FORBIDDEN')
  await lockRecord(db, 'ManagerUser', user, context)
  await lockRecord(db, 'ManagerRole', globalRole, context)
  let result = { ...decode(user), role: decode(globalRole) } as unknown as ManagerUserSchema
  if (!tenantId) return result
  if (!tenantsEnabled()) throwAppError('FORBIDDEN')
  const tenant = await db
    .collection('Tenant')
    .findOne({ _id: parseId(tenantId), deleting: { $ne: true } }, context)
  const membership = await db
    .collection('TenantMembership')
    .findOne({ tenantId: parseId(tenantId), userId: parseId(id), active: true }, context)
  const invitation = membership?.invitationId
    ? await db
        .collection('TenantInvitation')
        .findOne({ _id: membership.invitationId, status: 'accepted' }, context)
    : undefined
  const validMembership = membership && (!membership.invitationId || invitation)
  const role = validMembership
    ? await db
        .collection('TenantRole')
        .findOne({ _id: membership.roleId, tenantId: parseId(tenantId) }, context)
    : null
  if (!tenant || (!role && (memberOnly || !hasPermissions(result, [TENANT_ACCESS_ANY]))))
    throwAppError('FORBIDDEN')
  await lockRecord(db, 'Tenant', tenant, context)
  await lockRecord(db, 'TenantMembership', membership, context)
  await lockRecord(db, 'TenantInvitation', invitation ?? null, context)
  await lockRecord(db, 'TenantRole', role, context)
  result = {
    ...result,
    role: {
      _id: String(role?._id ?? tenant._id),
      _type: 'ManagerRole',
      name: `tenant:${role?.name ?? 'administrator'}`,
      permissions: role
        ? effectiveTenantRolePermissions(
            { permissions: role.permissions, ceilingRevision: role.ceilingRevision },
            { ceiling: tenant.ceiling, permissionCuts: tenant.permissionCuts }
          )
        : tenant.ceiling,
    },
  } as ManagerUserSchema
  return result
}
const permission = (user: ManagerUserSchema, value: string | null) =>
  Boolean(value && hasPermissions(user, [value]))
export const requireTransfer = (user: ManagerUserSchema, ct: ContentType) => {
  if (!permission(user, getOwnershipTransferPermission(ct))) throwAppError('FORBIDDEN')
}
export const canEdit = (
  user: ManagerUserSchema,
  ct: ContentType,
  d: Document,
  tenantId?: string
) => {
  const owner = decode(d.owner)
  const owns =
    (owner?.type === 'user' && owner.id === user._id) ||
    (tenantId && owner?.type === 'tenant' && owner.id === tenantId)
  return (
    permission(user, getContentPermission(ct, 'updateAny')) ||
    Boolean(owns && permission(user, getContentPermission(ct, 'own')))
  )
}
export const receiver = async (
  db: Db,
  p: Document,
  userId: string,
  context?: MongoOperationContext
) => {
  if (p.recipient.type === 'user' && String(p.recipient.id) !== userId) throwAppError('FORBIDDEN')
  const names: string[] = p.manifest
    ? [...new Set<string>(p.manifest.map((entry: Document) => entry.contentType))]
    : [p.contentType]
  const user = await actor(db, userId, destinationSpace(p), context, Boolean(destinationSpace(p)))
  for (const name of names) {
    const ct = typeFor(name)
    requireTransfer(user, ct)
    if (!permission(user, getContentPermission(ct, 'own'))) throwAppError('FORBIDDEN')
  }
  return user
}
export const mayReceive = async (db: Db, p: Document, id: string) => {
  try {
    await receiver(db, p, id)
    return true
  } catch (error) {
    if (getAppErrorShape(error)?.key === 'FORBIDDEN') return false
    throw error
  }
}
