export type PermissionGroup = {
  id: string
  resource: string
  permissions: string[]
}

export type PermissionSection = {
  id: string
  groups: PermissionGroup[]
}

export const groupPermissions = (permissions: string[]): PermissionSection[] => {
  const sections = new Map<string, Map<string, PermissionGroup>>()

  for (const permission of new Set(permissions)) {
    const parts = permission.split('.')
    const structured = parts.length >= 3 && parts.every(Boolean)
    const section = structured ? parts[0]! : ''
    const id = structured ? parts.slice(0, -1).join('.') : permission
    const resource = structured ? parts.slice(1, -1).join('.') : permission
    if (!sections.has(section)) sections.set(section, new Map())
    const groups = sections.get(section)!
    if (!groups.has(id)) groups.set(id, { id, resource, permissions: [] })
    groups.get(id)!.permissions.push(permission)
  }

  return Array.from(sections, ([id, groups]) => ({
    id,
    groups: Array.from(groups.values()).sort((a, b) => a.resource.localeCompare(b.resource)),
  }))
}

export const normalizePermissionSearch = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export const matchesPermissionSearch = (query: string, labels: string[]) => {
  const text = normalizePermissionSearch(labels.join(' '))
  return normalizePermissionSearch(query)
    .split(/\s+/)
    .every((term) => text.includes(term))
}

export const togglePermissionGroup = (
  selected: string[],
  permissions: string[],
  checked: boolean
) =>
  checked
    ? Array.from(new Set([...selected, ...permissions]))
    : selected.filter((permission) => !permissions.includes(permission))

export const isPermissionDisabled = (permission: string, selected: string[]) => {
  const match = /^(content\..+)\.(own|readAny|updateAny|deleteAny)$/.exec(permission)
  return Boolean(
    match &&
    (match[2] === 'updateAny' || match[2] === 'deleteAny') &&
    !selected.includes(`${match[1]}.own`) &&
    !selected.includes(`${match[1]}.readAny`)
  )
}

export const togglePermission = (selected: string[], permission: string, checked: boolean) => {
  const next = togglePermissionGroup(selected, [permission], checked)
  const match = /^(content\..+)\.(own|readAny)$/.exec(permission)
  if (
    !checked &&
    match &&
    !next.includes(`${match[1]}.own`) &&
    !next.includes(`${match[1]}.readAny`)
  ) {
    return next.filter(
      (value) => value !== `${match[1]}.updateAny` && value !== `${match[1]}.deleteAny`
    )
  }
  return next
}
