export type TenantPermissionAuthority = {
  ceiling: readonly string[]
  permissionCuts?: readonly string[]
}

export const effectiveTenantRolePermissions = (
  role: { permissions: readonly string[]; ceilingRevision?: number },
  tenant: TenantPermissionAuthority
) =>
  role.permissions.filter(
    (permission) =>
      tenant.ceiling.includes(permission) &&
      !(tenant.permissionCuts ?? []).some((cut) => {
        const separator = cut.indexOf(':')
        return (
          Number(cut.slice(0, separator)) > Number(role.ceilingRevision ?? 0) &&
          cut.slice(separator + 1) === permission
        )
      })
  )

export const recordPermissionCuts = (
  previous: readonly string[],
  removed: readonly string[],
  revision: number
) => {
  const cuts = new Map<string, number>()
  for (const cut of previous) {
    const separator = cut.indexOf(':')
    const permission = cut.slice(separator + 1)
    cuts.set(permission, Math.max(cuts.get(permission) ?? 0, Number(cut.slice(0, separator))))
  }
  for (const permission of removed) cuts.set(permission, revision)
  return [...cuts].map(([permission, cutRevision]) => `${cutRevision}:${permission}`)
}
