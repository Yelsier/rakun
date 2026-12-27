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

export const tenantRouteMappingInput = z
  .object({
    id: tenantId.optional(),
    expectedRevision: z.number().int().positive().optional(),
    routeId: tenantId,
    pageId: tenantId.optional(),
    slug: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .max(100)
      .optional(),
  })
  .refine((value) => Boolean(value.pageId) === Boolean(value.slug), {
    path: ['slug'],
    message: 'A segmented mapping requires both a page and a slug',
  })
export const tenantRouteMapping = z.object({
  id: tenantId,
  routeId: tenantId,
  pageId: tenantId.optional(),
  slug: z.string().optional(),
  revision: z.number(),
})
export const tenantRouteMappingsOutput = z.object({
  items: z.array(tenantRouteMapping),
  routes: z.array(z.object({ id: tenantId, key: z.string(), contentType: z.string() })),
  pages: z.array(z.object({ id: tenantId, title: z.string() })),
})
