import { z } from 'zod'

export const tenantId = z.string().regex(/^[a-f\d]{24}$/i)
export const tenantPermissionsSchema = z.array(z.string().min(1)).max(1000)
export const tenantSummary = z.object({
  id: tenantId,
  name: z.string(),
  ceiling: tenantPermissionsSchema,
  revision: z.number(),
})
export const tenantRole = z.object({
  id: tenantId,
  name: z.string(),
  permissions: tenantPermissionsSchema,
})
export const ceilingImpact = z.object({
  tenant: tenantSummary,
  ceiling: tenantPermissionsSchema,
  affectedRoles: z.array(
    z.object({
      id: tenantId,
      name: z.string().optional(),
      removedPermissions: tenantPermissionsSchema,
    })
  ),
})
export const createTenantInput = z.object({
  name: z.string().trim().min(1),
  ceiling: tenantPermissionsSchema,
  initialRoleName: z.string().trim().min(1),
})
export const changeCeilingInput = z.object({
  tenantId,
  ceiling: tenantPermissionsSchema,
  expectedRevision: z.number().int().positive(),
})
export const applyCeilingInput = changeCeilingInput.extend({
  affectedRoles: ceilingImpact.shape.affectedRoles,
})
export const saveTenantRoleInput = z.object({
  id: tenantId.optional(),
  name: z.string().trim().min(1),
  permissions: tenantPermissionsSchema,
})
export const tenantMember = z.object({
  id: tenantId,
  userId: tenantId,
  roleId: tenantId,
  active: z.boolean(),
})
export const tenantInvitation = z.object({
  id: tenantId,
  tenantId,
  userId: tenantId,
  roleId: tenantId,
  status: z.enum(['pending', 'accepted', 'revoked']),
  expiresAt: z.string(),
  tenantName: z.string().optional(),
  userName: z.string().optional(),
  roleName: z.string().optional(),
})
export const inviteTenantAccountInput = z.object({
  email: z.string().trim().pipe(z.email()),
  roleId: tenantId,
})
export const inviteTenantMemberInput = z.object({ userId: tenantId, roleId: tenantId })
export const tenantRecordIdInput = z.object({ id: tenantId })
export const tenantOk = z.object({ ok: z.literal(true) })
export const spacesOutput = z.object({
  enabled: z.boolean(),
  tenantId: tenantId.optional(),
  permissions: tenantPermissionsSchema,
  globalPermissions: tenantPermissionsSchema,
  availablePermissions: tenantPermissionsSchema,
  spaces: z.array(tenantSummary.extend({ permissions: tenantPermissionsSchema })),
})
