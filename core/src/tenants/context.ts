import { effectiveTenantRolePermissions } from './permissions'
import { setPermissionContextResolver } from '../lib/permissionContext'
import { AsyncLocalStorage } from 'node:async_hooks'
import type ContentType from '../lib/ContentType'
import type { RakunRequestContext } from '../api/context'
import type { ManagerUserSchema } from '../internal-content-types/ManagerUser'
import { getRakunBootstrapOptions } from '../bootstrapState'
import { getContentPermission, hasPermissions } from '../lib/Permissions'
import {
  isTechnicalUser,
  isUserOwner,
  supportsOwnership,
  userOwnershipFilter,
} from '../lib/ownership'
import { throwAppError } from '../lib/errors'
import { getMongoService } from '../orm'
import { transformObjectIdsToStrings } from '../orm/utils/transformObjectIdsToStrings'
import { parseId } from '../orm/utils/parseId'

export type TenantConfig = {
  enabled: boolean
  /** Resolve a public scope from a trusted host/application rule. Never grants manager access. */
  publicContext?: (input: {
    path?: string
    headers?: Record<string, string | string[] | undefined>
  }) => { tenantId: string } | undefined | Promise<{ tenantId: string } | undefined>
}
export type TenantAuthority = { ceiling: string[]; permissionCuts: string[]; memberIds: string[] }
const authorities = new WeakMap<object, TenantAuthority>()
export type SpaceContext = {
  tenantId?: string
  user: ManagerUserSchema
  authority?: TenantAuthority
  readAction?: 'readAny' | 'updateAny' | 'deleteAny'
}
const storage = new AsyncLocalStorage<SpaceContext>()
setPermissionContextResolver(
  () => storage.getStore()?.user,
  () => storage.getStore()?.tenantId
)
export const getSpaceContext = () => storage.getStore()
export const tenantsEnabled = () => getRakunBootstrapOptions()?.tenants?.enabled === true
export * from './types'
import { TENANT_CREATE, TENANT_CEILING, TENANT_ACCESS_ANY } from './types'

export const scopedInternalTypes = new Set([
  'ContentTransfer',
  'TenantRouteMapping',
  'TenantRole',
  'TenantMembership',
  'TenantInvitation',
  'ContentTemplate',
  'TemplateContent',
  'ContentVersion',
  'ContentReviewPolicy',
  'ContentReview',
  'ContentReviewDecision',
  'ContentComment',
  'ContentCommentReadState',
  'ManagerNotification',
  'ManagerFavorite',
  'PreviewSnapshot',
  'RouteLocaleVariant',
])
export const supportsSpace = (ct: ContentType) =>
  supportsOwnership(ct) || scopedInternalTypes.has(ct.name)
export const spaceFilter = (tenantId?: string): Record<string, unknown> => ({
  tenantId: tenantId ?? null,
})
export const isSpaceOwner = (document: { owner?: unknown; tenantId?: unknown }, userId: string) => {
  const scope = getSpaceContext()
  return (
    isUserOwner(document, userId) ||
    Boolean(
      scope?.tenantId &&
      scope.user._id === userId &&
      (document.owner as { type?: string; id?: string })?.type === 'tenant' &&
      (document.owner as { id?: string }).id === scope.tenantId
    )
  )
}
export const spaceOwnershipFilter = (userId: string): Record<string, unknown> => {
  const scope = getSpaceContext()
  const personal = userOwnershipFilter(userId)
  return scope?.tenantId && scope.user._id === userId
    ? { $or: [personal, { 'owner.type': 'tenant', 'owner.id': scope.tenantId }] }
    : personal
}

// This is also used by related-resource reads and command internals. Predicates
// supplied by callers can only narrow a scope, including through $or and $expr.
export const scopedFilter = (
  ct: ContentType,
  filter: Record<string, unknown> = {},
  action: 'readAny' | 'updateAny' | 'deleteAny' = getSpaceContext()?.readAction ?? 'readAny'
): Record<string, unknown> => {
  const scope = getSpaceContext()
  if (!scope) return filter
  const constraints: Record<string, unknown>[] = [filter]
  if (supportsSpace(ct)) constraints.push(spaceFilter(scope.tenantId))
  if (scope.tenantId && ct.name === 'ManagerUser')
    constraints.push({ _id: { $in: scope.authority?.memberIds ?? [] } })
  if (scope.tenantId && ct.name === 'ManagerRole') constraints.push({ _id: { $in: [] } })
  if (supportsOwnership(ct)) {
    const any = getContentPermission(ct, action)
    const own = getContentPermission(ct, 'own')
    if (scope.tenantId && !any && !own) constraints.push({ _id: { $in: [] } })
    if (any || own) {
      if (!any || !hasPermissions(scope.user, [any])) {
        constraints.push(
          own && hasPermissions(scope.user, [own])
            ? spaceOwnershipFilter(scope.user._id)
            : { _id: { $in: [] } }
        )
      }
    }
  } else if (
    scope.tenantId &&
    !scopedInternalTypes.has(ct.name) &&
    !['ManagerUser', 'ManagerRole', 'Language', 'Route', 'RouteSettings', 'RouteMap'].includes(
      ct.name
    )
  ) {
    // Global configuration and credentials are never tenant resources.
    constraints.push({ _id: { $in: [] } })
  }
  return constraints.length === 1 ? filter : { $and: constraints }
}

export const assertSpaceImmutable = (data: Record<string, unknown>) => {
  if (
    Object.keys(data).some(
      (key) =>
        key === 'tenantId' ||
        key.startsWith('tenantId.') ||
        key === '_editorialRoleId' ||
        key.startsWith('_editorialRoleId.')
    )
  ) {
    throwAppError('FORBIDDEN', { reason: 'Space and editorial role are protected metadata' })
  }
}

export const resolveTenantUser = async (
  user: ManagerUserSchema,
  tenantId: string,
  raw?: import('mongodb').Db
): Promise<ManagerUserSchema> => {
  if (!/^[a-f\d]{24}$/i.test(tenantId))
    throwAppError('VALIDATION', {
      errors: [{ path: ['tenantId'], message: 'Invalid tenant identifier' }],
    })
  if (!tenantsEnabled() || isTechnicalUser(user))
    throwAppError('FORBIDDEN', { reason: 'Tenant access is unavailable' })
  const db = raw ?? ((await getMongoService()).rawDB as import('mongodb').Db)
  const currentUser = await db.collection('ManagerUser').findOne({ _id: parseId(user._id) })
  const currentRole = currentUser
    ? await db.collection('ManagerRole').findOne({ _id: currentUser.role?._id })
    : null
  if (!currentUser || !currentRole) throwAppError('AUTH_REQUIRED')
  user = { ...user, role: transformObjectIdsToStrings(currentRole) } as unknown as ManagerUserSchema
  const tenant = await db.collection('Tenant').findOne({ _id: parseId(tenantId) })
  if (!tenant) throwAppError('NOT_FOUND', { resource: 'Tenant', id: tenantId })
  const membership = await db
    .collection('TenantMembership')
    .findOne({ tenantId: parseId(tenantId), userId: parseId(user._id), active: true })
  const invitation = membership?.invitationId
    ? await db
        .collection('TenantInvitation')
        .findOne({ _id: membership.invitationId, status: 'accepted' })
    : undefined
  const activeMembership = membership && (!membership.invitationId || invitation)
  const role = activeMembership
    ? await db
        .collection('TenantRole')
        .findOne({ _id: membership.roleId, tenantId: parseId(tenantId) })
    : null
  const ceiling = (tenant.ceiling as string[]).filter(
    (permission) => ![TENANT_CREATE, TENANT_CEILING, TENANT_ACCESS_ANY].includes(permission)
  )
  const global = withoutSpace(() => hasPermissions(user, [TENANT_ACCESS_ANY]))
  if (!role && !global)
    throwAppError('FORBIDDEN', { reason: 'An active tenant membership is required' })
  // Local role names never activate the global admin-role shortcut.
  const permissions =
    global && !role
      ? ceiling
      : effectiveTenantRolePermissions(
          { permissions: role!.permissions, ceilingRevision: role!.ceilingRevision },
          { ceiling, permissionCuts: tenant.permissionCuts }
        )
  const resolved = {
    ...user,
    role: {
      _id: role ? String(role._id) : String(tenant._id),
      _type: 'ManagerRole',
      name: `tenant:${role?.name ?? 'administrator'}`,
      permissions,
    },
  } as ManagerUserSchema
  const members = await db
    .collection('TenantMembership')
    .find({ tenantId: parseId(tenantId), active: true })
    .toArray()
  const acceptedInvitations = await db
    .collection('TenantInvitation')
    .find({
      _id: { $in: members.map((member) => member.invitationId).filter(Boolean) },
      status: 'accepted',
    })
    .project({ _id: 1 })
    .toArray()
  const acceptedIds = new Set(acceptedInvitations.map((invitation) => String(invitation._id)))
  const memberIds = members
    .filter((member) => !member.invitationId || acceptedIds.has(String(member.invitationId)))
    .map((member) => String(member.userId))
  if (!memberIds.includes(user._id)) memberIds.push(user._id)
  authorities.set(resolved, {
    ceiling,
    permissionCuts: (tenant.permissionCuts ?? []) as string[],
    memberIds,
  })
  return resolved
}

export const withoutSpace = <T>(run: () => T): T => storage.exit(run)

export const withManagerSpace = async <T>(
  ctx: RakunRequestContext,
  run: (ctx: RakunRequestContext) => Promise<T>
): Promise<T> => {
  const existing = getSpaceContext()
  if (existing) {
    const requested = ctx.tenantId ?? ctx.req?.headers?.['x-rakun-tenant']
    if (requested && requested !== existing.tenantId)
      throwAppError('FORBIDDEN', { reason: 'Nested operations cannot change the active space' })
    const effective = existing.user
    return run({
      ...ctx,
      auditContext: ctx.auditContext ?? ctx,
      tenantId: existing.tenantId,
      user: effective,
      getUser: () => effective,
    })
  }
  const header = ctx.req?.headers?.['x-rakun-tenant']
  const tenantId = ctx.tenantId ?? (Array.isArray(header) ? header[0] : header)
  if (!tenantsEnabled() && !tenantId) return run(ctx)
  const user = ctx.getUser()
  const effective = tenantId ? await resolveTenantUser(user, tenantId) : user
  const scoped = {
    ...ctx,
    auditContext: ctx.auditContext ?? ctx,
    tenantId,
    user: effective,
    getUser: () => effective,
  }
  return storage.run({ tenantId, user: effective, authority: authorities.get(effective) }, () =>
    run(scoped)
  )
}

export const inManagerSpace =
  <A extends { ctx: RakunRequestContext }, R>(handler: (args: A) => Promise<R>) =>
  (args: A): Promise<R> =>
    withManagerSpace(args.ctx, (ctx) => handler({ ...args, ctx }))

export const assertSpaceWrite = (ct: ContentType) => {
  if (getSpaceContext()?.tenantId && !supportsSpace(ct)) {
    throwAppError('FORBIDDEN', {
      reason: 'Global configuration cannot be changed from a tenant space',
    })
  }
}

export const scopedUniqueGroups = (ct: ContentType, groups: readonly (readonly string[])[]) =>
  groups.map((fields) =>
    supportsSpace(ct) && !fields.includes('tenantId') ? ['tenantId', ...fields] : [...fields]
  )

export const assertGlobalAdministration = () => {
  if (getSpaceContext()?.tenantId)
    throwAppError('FORBIDDEN', {
      reason: 'Global database administration is unavailable in a tenant space',
    })
}

export const withReadAuthorization = <T>(
  action: 'readAny' | 'updateAny' | 'deleteAny',
  run: () => T
): T => {
  const scope = getSpaceContext()
  return scope ? storage.run({ ...scope, readAction: action }, run) : run()
}
