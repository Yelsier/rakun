import { regenerateAllRoutesMap } from '../api/utils/routes/updateRoutesMap'
import { tenantRouteOperationImplementations } from './routeOperations'
import {
  effectiveTenantRolePermissions as effectiveRolePermissions,
  recordPermissionCuts,
} from './permissions'
import { getRakunBootstrapOptions } from '../bootstrapState'
import type { z } from 'zod'
import {
  Tenant,
  TenantRole,
  TenantMembership,
  TenantInvitation,
  TenantRouteMapping,
  ManagerUser,
  ManagerRole,
} from '../internal-content-types'
import type { RakunRequestContext } from '../api/context'
import type { RakunOperationImplementationMap } from '../api/operations/types'
import type { tenantOperationContracts } from '../api/operations/tenant-contract'
import { getMongoService } from '../orm'
import type { DBService } from '../orm/dbService'
import { getContentTypes } from '../lib/Registry'
import {
  getContentPermission,
  getOwnershipTransferPermission,
  getPermissionList,
  hasPermissions,
  REVIEW_POLICY_CONFIGURE_PERMISSION,
  REVIEW_SELF_APPROVE_PERMISSION,
} from '../lib/Permissions'
import { supportsOwnership, isTechnicalUser } from '../lib/ownership'
import { throwAppError } from '../lib/errors'
import { recordEvent } from '../eventLog'
import { checkPermissions } from '../api/utils/checkPermissions'
import { tenantsEnabled, getSpaceContext, withoutSpace, resolveTenantUser } from './context'
import {
  TENANT_CREATE,
  TENANT_CEILING,
  TENANT_ACCESS_ANY,
  TENANT_MEMBERS,
  TENANT_ROLES,
  TENANT_ROUTES,
} from './types'
import type * as s from '../schemas/manager/tenants'

const ok = { ok: true as const }

const requireEnabled = () => {
  if (!tenantsEnabled()) throwAppError('FEATURE_UNSUPPORTED', { feature: 'tenants' })
}
const allowedCeiling = () =>
  new Set([
    ...(getRakunBootstrapOptions()?.permissions ?? []).filter(
      (p) => !/^(content|system|tenants)\./.test(p)
    ),
    TENANT_MEMBERS,
    TENANT_ROLES,
    TENANT_ROUTES,
    REVIEW_POLICY_CONFIGURE_PERMISSION,
    REVIEW_SELF_APPROVE_PERMISSION,
    'system.schedules.read',
    'system.schedules.manage',
    'system.jobs.read',
    'system.jobs.manage',
    ...getContentTypes()
      .filter(supportsOwnership)
      .flatMap((ct) =>
        [...['own', 'readAny', 'updateAny', 'deleteAny'].map((action) =>
          getContentPermission(ct, action as 'own')
        ), getOwnershipTransferPermission(ct)]
      )
      .filter((p): p is string => Boolean(p)),
  ])
const normalize = (permissions: string[]) => [...new Set(permissions)].sort()
const validateCeiling = (permissions: string[]) => {
  const allowed = allowedCeiling()
  if (permissions.some((p) => !allowed.has(p)))
    throwAppError('VALIDATION', {
      errors: [{ path: ['ceiling'], message: 'A ceiling contains unavailable tenant permissions' }],
    })
  return normalize(permissions)
}
const globalUser = async (ctx: RakunRequestContext) => {
  const db = await getMongoService()
  const current = await db.find(ManagerUser, { _id: ctx.getUser()._id })
  const roleId = (current?.role as { _id?: string } | undefined)?._id
  const role = roleId ? await db.find(ManagerRole, { _id: roleId }) : null
  if (!current || !role || isTechnicalUser(current)) throwAppError('AUTH_REQUIRED')
  return { ...current, role } as unknown as ReturnType<RakunRequestContext['getUser']>
}
const globalAccess = async (ctx: RakunRequestContext, permissions: string[]) => {
  requireEnabled()
  checkPermissions(await globalUser(ctx), permissions)
}
const localAccess = (ctx: RakunRequestContext, permission?: string) => {
  requireEnabled()
  const id = getSpaceContext()?.tenantId
  if (!id) throwAppError('FORBIDDEN', { reason: 'Select a tenant space' })
  if (permission) checkPermissions(ctx.getUser(), [permission])
  return id
}
const tenantSummary = (tenant: Record<string, unknown> & { _id: string }) => ({
  id: tenant._id,
  name: String(tenant.name),
  ceiling: tenant.ceiling as string[],
  revision: Number(tenant.revision),
})
const roleSummary = (role: Record<string, unknown> & { _id: string }) => ({
  id: role._id,
  name: String(role.name),
  permissions: role.permissions as string[],
})
const invitationSummary = (invite: Record<string, unknown> & { _id: string }) => ({
  id: invite._id,
  tenantId: String(invite.tenantId),
  userId: String(invite.userId),
  roleId: String(invite.roleId),
  status: invite.status as 'pending' | 'accepted' | 'revoked',
  expiresAt: new Date(invite.expiresAt as string).toISOString(),
})
const describeInvitation = async (
  db: DBService,
  invite: Record<string, unknown> & { _id: string }
) => {
  const [tenant, role, user] = await Promise.all([
    db.find(Tenant, { _id: String(invite.tenantId) }),
    db.find(TenantRole, { _id: String(invite.roleId), tenantId: String(invite.tenantId) } as never),
    db.find(ManagerUser, { _id: String(invite.userId) }),
  ])
  return {
    ...invitationSummary(invite),
    tenantName: tenant?.name,
    roleName: role?.name,
    userName: user?.name || user?.user,
  }
}
const audit = (
  ctx: RakunRequestContext,
  type: string,
  tenantId: string,
  data: Record<string, import('../eventLog').EventLogJsonValue> = {}
) =>
  recordEvent({
    type,
    category: 'tenants',
    outcome: 'success',
    actor: { type: 'manager-user', id: ctx.getUser()._id },
    resource: { type: 'Tenant', id: tenantId },
    data: { tenantId, ...data },
  })
const impact = async (db: DBService, input: z.infer<typeof s.changeCeilingInput>) => {
  const tenant = await db.get(Tenant, input.tenantId)
  if (tenant.revision !== input.expectedRevision)
    throwAppError('CONFLICT', { key: 'TENANT_REVISION_CHANGED' })
  const ceiling = validateCeiling(input.ceiling)
  const roles = (
    await db.list(TenantRole, {
      filter: { tenantId: input.tenantId } as never,
      options: { limit: 'all' },
    })
  ).items
  const affectedRoles = roles
    .map((role) => ({
      id: role._id,
      name: role.name,
      removedPermissions: normalize(role.permissions.filter((p) => !ceiling.includes(p))),
    }))
    .filter((role) => role.removedPermissions.length)
    .sort((a, b) => a.id.localeCompare(b.id))
  return { tenant: tenantSummary(tenant), ceiling, affectedRoles }
}
const requireRole = async (db: DBService, tenantId: string, id: string) => {
  const role = await db.find(TenantRole, { _id: id, tenantId } as never)
  if (!role) throwAppError('NOT_FOUND', { resource: 'TenantRole', id })
  return role
}

// Authorization runs before entering the trusted ORM scope. These are the only
// manager operations permitted to alter tenant authority records.
export const tenantOperationImplementations = (): RakunOperationImplementationMap<
  ReturnType<typeof tenantOperationContracts>
> => ({
  ...tenantRouteOperationImplementations(),
  'manager.spaces': {
    resolve: async ({ ctx }) =>
      withoutSpace(async () => {
        const user = await globalUser(ctx)
        const globalPermissions = getPermissionList().filter((p) => hasPermissions(user, [p]))
        const permissions = ctx.tenantId
          ? getPermissionList().filter((p) => hasPermissions(ctx.getUser(), [p]))
          : globalPermissions
        if (!tenantsEnabled()) return {
          enabled: false, permissions, globalPermissions, availablePermissions: [], spaces: [],
        }
        const db = await getMongoService()
        const memberships = (
          await db.list(TenantMembership, {
            filter: { userId: user._id, active: true },
            options: { limit: 'all' },
          })
        ).items
        const tenants = (
          await db.list(Tenant, {
            filter: hasPermissions(user, [TENANT_ACCESS_ANY])
              ? {}
              : { _id: { $in: memberships.map((m) => String(m.tenantId)) } },
            options: { limit: 'all' },
          })
        ).items
        return {
          enabled: true,
          tenantId: ctx.tenantId,
          permissions,
          globalPermissions,
          availablePermissions: [...allowedCeiling()].sort(),
          spaces: await Promise.all(tenants.map(async (tenant) => {
            const effective = await resolveTenantUser(user, tenant._id)
            return { ...tenantSummary(tenant), permissions: effective.role.permissions }
          })),
        }
      }),
  },
  'manager.tenants.list': {
    resolve: async ({ ctx }) =>
      withoutSpace(async () => {
        await globalAccess(ctx, [])
        const user = await globalUser(ctx)
        if (![TENANT_CREATE, TENANT_CEILING, 'tenants.delete'].some((p) => hasPermissions(user, [p])))
          throwAppError('FORBIDDEN')
        return (await (await getMongoService()).getAll(Tenant)).map(tenantSummary)
      }),
  },
  'manager.tenants.create': {
    resolve: async ({ ctx, input }) =>
      withoutSpace(async () => {
        await globalAccess(ctx, [TENANT_CREATE, TENANT_CEILING])
        const db = await getMongoService()
        const ceiling = validateCeiling(input.ceiling)
        const tenant = await db.create(Tenant, {
          _type: 'Tenant',
          name: input.name,
          ceiling,
          revision: 1,
          permissionCuts: [],
        })
        await audit(ctx, 'tenant.provisioning.started', tenant._id)
        const role = await db.create(TenantRole, {
          _type: 'TenantRole',
          tenantId: tenant._id,
          name: input.initialRoleName,
          permissions: ceiling,
          ceilingRevision: 1,
        } as never)
        await db.create(TenantMembership, {
          _type: 'TenantMembership',
          tenantId: tenant._id,
          userId: ctx.getUser()._id,
          roleId: role._id,
          active: true,
        } as never)
        await audit(ctx, 'tenant.created', tenant._id, { roleId: role._id })
        return tenantSummary(tenant)
      }),
  },
  'manager.tenants.delete': {
    resolve: async ({ ctx, input }) =>
      withoutSpace(async () => {
        await globalAccess(ctx, ['tenants.delete'])
        const db = await getMongoService()
        await db.delete(Tenant, { _id: input.tenantId })
        for (const ct of [TenantInvitation, TenantMembership, TenantRole, TenantRouteMapping])
          await db.delete(ct, { tenantId: input.tenantId } as never)
        await regenerateAllRoutesMap()
        await audit(ctx, 'tenant.deleted', input.tenantId)
        return ok
      }),
  },
  'manager.tenants.ceiling.preview': {
    resolve: async ({ ctx, input }) =>
      withoutSpace(async () => {
        await globalAccess(ctx, [TENANT_CEILING])
        return impact(await getMongoService(), input)
      }),
  },
  'manager.tenants.ceiling.apply': {
    resolve: async ({ ctx, input }) =>
      withoutSpace(async () => {
        await globalAccess(ctx, [TENANT_CEILING])
        const db = await getMongoService()
        const result = await impact(db, input)
        const confirmed = input.affectedRoles
          .map((r) => ({ id: r.id, removedPermissions: normalize(r.removedPermissions) }))
          .sort((a, b) => a.id.localeCompare(b.id))
        const expected = result.affectedRoles.map(({ id, removedPermissions }) => ({ id, removedPermissions }))
        if (JSON.stringify(confirmed) !== JSON.stringify(expected))
          throwAppError('CONFLICT', { key: 'TENANT_CEILING_IMPACT_CHANGED' })
        const current = await db.get(Tenant, input.tenantId)
        if (current.revision !== input.expectedRevision)
          throwAppError('CONFLICT', { key: 'TENANT_REVISION_CHANGED' })
        const revision = current.revision + 1
        const removed = current.ceiling.filter((p) => !result.ceiling.includes(p))
        // Cuts revoke immediately and survive concurrent role saves and partial trims
        // on standalone MongoDB. Raising never revives a previously removed grant.
        const changed = await db.updateMany(
          Tenant,
          { _id: current._id, revision: current.revision },
          {
            ceiling: result.ceiling,
            revision,
            permissionCuts: recordPermissionCuts(current.permissionCuts ?? [], removed, revision),
          }
        )
        if (changed.updatedCount !== 1)
          throwAppError('CONFLICT', { key: 'TENANT_REVISION_CHANGED' })
        await audit(ctx, 'tenant.ceiling.changed', current._id, {
          revision,
          removedPermissions: removed,
          affectedRoles: expected,
        })
        const roles = (
          await db.list(TenantRole, {
            filter: { tenantId: current._id } as never,
            options: { limit: 'all' },
          })
        ).items
        for (const role of roles) {
          const permissions = effectiveRolePermissions(role, {
            ...current,
            ceiling: result.ceiling,
            permissionCuts: recordPermissionCuts(current.permissionCuts ?? [], removed, revision),
          })
          await db.updateMany(
            TenantRole,
            {
              _id: role._id,
              ceilingRevision: role.ceilingRevision,
              permissions: { $eq: role.permissions },
            } as never,
            { permissions }
          )
        }
        await audit(ctx, 'tenant.ceiling.rolesTrimmed', current._id, {
          revision,
          roleCount: roles.length,
        })
        return { ...result, tenant: { ...result.tenant, ceiling: result.ceiling, revision } }
      }),
  },
  'manager.tenant.roles.list': {
    resolve: async ({ ctx }) => {
      const tenantId = localAccess(ctx)
      if (![TENANT_ROLES, TENANT_MEMBERS].some((p) => hasPermissions(ctx.getUser(), [p])))
        throwAppError('FORBIDDEN')
      return withoutSpace(async () => {
        const db = await getMongoService()
        const tenant = await db.get(Tenant, tenantId)
        return (
          await db.list(TenantRole, { filter: { tenantId } as never, options: { limit: 'all' } })
        ).items.map((r) => roleSummary({ ...r, permissions: effectiveRolePermissions(r, tenant) }))
      })
    },
  },
  'manager.tenant.roles.save': {
    resolve: async ({ ctx, input }) => {
      const tenantId = localAccess(ctx, TENANT_ROLES)
      return withoutSpace(async () => {
        const db = await getMongoService()
        const tenant = await db.get(Tenant, tenantId)
        const permissions = normalize(input.permissions)
        if (permissions.some((p) => !tenant.ceiling.includes(p)))
          throwAppError('FORBIDDEN', { reason: 'Role permissions exceed the ceiling' })
        if (input.id) await requireRole(db, tenantId, input.id)
        const data = { name: input.name, permissions, ceilingRevision: tenant.revision }
        const role = input.id
          ? await db.update(TenantRole, input.id, data)
          : await db.create(TenantRole, { _type: 'TenantRole', ...data, tenantId } as never)
        await audit(ctx, 'tenant.role.saved', tenantId, { roleId: role._id })
        return roleSummary(role)
      })
    },
  },
  'manager.tenant.roles.delete': {
    resolve: async ({ ctx, input }) => {
      const tenantId = localAccess(ctx, TENANT_ROLES)
      return withoutSpace(async () => {
        const db = await getMongoService()
        await requireRole(db, tenantId, input.id)
        if (
          (await db.find(TenantMembership, {
            tenantId,
            roleId: input.id,
            active: true,
          } as never)) ||
          (await db.find(TenantInvitation, {
            tenantId,
            roleId: input.id,
            status: 'pending',
          } as never))
        )
          throwAppError('CONFLICT', { key: 'TENANT_ROLE_IN_USE' })
        // Policies and editorial snapshots retain their historical role identifiers.
        await db.delete(TenantRole, { _id: input.id })
        await audit(ctx, 'tenant.role.deleted', tenantId, { roleId: input.id })
        return ok
      })
    },
  },
  'manager.tenant.members.list': {
    resolve: async ({ ctx }) => {
      const tenantId = localAccess(ctx, TENANT_MEMBERS)
      return withoutSpace(async () =>
        (
          await (
            await getMongoService()
          ).list(TenantMembership, { filter: { tenantId } as never, options: { limit: 'all' } })
        ).items.map((m) => ({ id: m._id, userId: m.userId, roleId: m.roleId, active: m.active }))
      )
    },
  },
  'manager.tenant.members.setRole': {
    resolve: async ({ ctx, input }) => {
      const tenantId = localAccess(ctx, TENANT_MEMBERS)
      return withoutSpace(async () => {
        const db = await getMongoService()
        await requireRole(db, tenantId, input.roleId)
        const changed = await db.updateMany(
          TenantMembership,
          { tenantId, userId: input.userId, active: true } as never,
          { roleId: input.roleId }
        )
        if (!changed.updatedCount)
          throwAppError('NOT_FOUND', { resource: 'TenantMembership', id: input.userId })
        await audit(ctx, 'tenant.membership.roleChanged', tenantId, {
          userId: input.userId,
          roleId: input.roleId,
        })
        return ok
      })
    },
  },
  'manager.tenant.members.revoke': {
    resolve: async ({ ctx, input }) => {
      const tenantId = localAccess(ctx, TENANT_MEMBERS)
      return revokeMembership(ctx, tenantId, input.userId, 'revoked')
    },
  },
  'manager.tenant.leave': {
    resolve: async ({ ctx }) => revokeMembership(ctx, localAccess(ctx), ctx.getUser()._id, 'left'),
  },
  'manager.tenant.invitations.list': {
    resolve: async ({ ctx }) => {
      const tenantId = localAccess(ctx, TENANT_MEMBERS)
      return withoutSpace(async () => {
        const db = await getMongoService()
        const invites = (await db.list(TenantInvitation, {
          filter: { tenantId } as never, options: { limit: 'all' },
        })).items
        return Promise.all(invites.map((invite) => describeInvitation(db, invite)))
      })
    },
  },
  'manager.tenant.invitations.inviteAccount': {
    resolve: async ({ ctx, input }) => {
      localAccess(ctx, TENANT_MEMBERS)
      const user = await withoutSpace(async () => {
        const user = await (await getMongoService()).find(ManagerUser, { email: input.email })
        if (!user || isTechnicalUser(user)) throwAppError('NOT_FOUND', { resource: 'ManagerUser' })
        return user
      })
      return tenantOperationImplementations()['manager.tenant.invitations.create'].resolve({
        ctx, input: { userId: user._id, roleId: input.roleId },
      } as never)
    },
  },
  'manager.tenant.invitations.create': {
    resolve: async ({ ctx, input }) => {
      const tenantId = localAccess(ctx, TENANT_MEMBERS)
      return withoutSpace(async () => {
        const db = await getMongoService()
        await requireRole(db, tenantId, input.roleId)
        const user = await db.find(ManagerUser, { _id: input.userId })
        if (!user || isTechnicalUser(user))
          throwAppError('NOT_FOUND', { resource: 'ManagerUser', id: input.userId })
        const invite = await db.create(TenantInvitation, {
          _type: 'TenantInvitation',
          tenantId,
          userId: input.userId,
          roleId: input.roleId,
          status: 'pending',
          invitedBy: ctx.getUser()._id,
          expiresAt: new Date(Date.now() + 7 * 86400000),
        } as never)
        await audit(ctx, 'tenant.invitation.created', tenantId, {
          invitationId: invite._id,
          userId: input.userId,
        })
        return describeInvitation(db, invite)
      })
    },
  },
  'manager.tenant.invitations.revoke': {
    resolve: async ({ ctx, input }) => {
      const tenantId = localAccess(ctx, TENANT_MEMBERS)
      return withoutSpace(async () => {
        await (
          await getMongoService()
        ).updateMany(TenantInvitation, { _id: input.id, tenantId, status: 'pending' } as never, {
          status: 'revoked',
        })
        await audit(ctx, 'tenant.invitation.revoked', tenantId, { invitationId: input.id })
        return ok
      })
    },
  },
  'manager.invitations.list': {
    resolve: async ({ ctx }) =>
      withoutSpace(async () => {
        requireEnabled()
        const db = await getMongoService()
        const invites = (await db.list(TenantInvitation, {
            filter: {
              userId: ctx.getUser()._id,
              status: 'pending',
              expiresAt: { $gt: new Date() },
            } as never,
            options: { limit: 'all' },
          })).items
        return Promise.all(invites.map((invite) => describeInvitation(db, invite)))
      }),
  },
  'manager.invitations.accept': {
    resolve: async ({ ctx, input }) =>
      withoutSpace(async () => {
        requireEnabled()
        const db = await getMongoService()
        const invite = await db.find(TenantInvitation, {
          _id: input.id,
          userId: ctx.getUser()._id,
        } as never)
        if (
          !invite ||
          !['pending', 'accepted'].includes(invite.status) ||
          new Date(invite.expiresAt).getTime() <= Date.now()
        )
          throwAppError('CONFLICT', { key: 'TENANT_INVITATION_UNAVAILABLE' })
        const tenantId = String(invite.tenantId)
        await requireRole(db, tenantId, invite.roleId)
        await db.get(Tenant, tenantId)
        const inviter = await globalUser({
          ...ctx,
          getUser: () => ({ _id: invite.invitedBy }) as never,
        })
        const authorizedInviter = await resolveTenantUser(inviter, tenantId)
        checkPermissions(authorizedInviter, [TENANT_MEMBERS])
        const accepted =
          invite.status === 'accepted'
            ? { updatedCount: 1 }
            : await db.updateMany(
                TenantInvitation,
                { _id: invite._id, status: 'pending', expiresAt: { $gt: new Date() } } as never,
                { status: 'accepted' }
              )
        if (accepted.updatedCount !== 1)
          throwAppError('CONFLICT', { key: 'TENANT_INVITATION_UNAVAILABLE' })
        await db.upsert(
          TenantMembership,
          { tenantId, userId: ctx.getUser()._id } as never,
          {
            _type: 'TenantMembership',
            tenantId,
            userId: ctx.getUser()._id,
            roleId: invite.roleId,
            active: true,
            invitationId: invite._id,
          } as never
        )
        await audit(ctx, 'tenant.invitation.accepted', tenantId, {
          invitationId: invite._id,
          userId: ctx.getUser()._id,
        })
        return ok
      }),
  },
})

const revokeMembership = (
  ctx: RakunRequestContext,
  tenantId: string,
  userId: string,
  outcome: 'revoked' | 'left'
) =>
  withoutSpace(async () => {
    const db = await getMongoService()
    await db.updateMany(TenantMembership, { tenantId, userId } as never, { active: false })
    // Old pending invitations cannot undo an explicit departure/revocation.
    await db.updateMany(
      TenantInvitation,
      { tenantId, userId, status: { $in: ['pending', 'accepted'] } } as never,
      { status: 'revoked' }
    )
    await audit(ctx, `tenant.membership.${outcome}`, tenantId, { userId })
    return ok
  })
