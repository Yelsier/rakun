export const TENANT_CREATE = 'tenants.create'
export const TENANT_CEILING = 'tenants.ceiling.configure'
export const TENANT_ACCESS_ANY = 'tenants.accessAny'
export const TENANT_MEMBERS = 'tenant.members.manage'
export const TENANT_ROLES = 'tenant.roles.manage'
export const TENANT_ROUTES = 'tenant.routes.manage'
export const TENANT_DELETE = 'tenants.delete'
export const tenantPermissions = [
  TENANT_ROUTES,
  TENANT_DELETE,
  TENANT_CREATE,
  TENANT_CEILING,
  TENANT_ACCESS_ANY,
  TENANT_MEMBERS,
  TENANT_ROLES,
]
