import { describe, expect, it } from 'bun:test'

import {
  groupPermissions,
  isPermissionDisabled,
  matchesPermissionSearch,
  togglePermission,
  togglePermissionGroup,
} from './permissions'

describe('role permission editor', () => {
  it('keeps every full identifier, including custom and deeply nested permissions', () => {
    const permissions = [
      'content.Article.readAny',
      'content.Article.own',
      'plugin.analytics.reports.export',
      'preview',
      'custom.action',
      'content.Article.readAny',
    ]
    const sections = groupPermissions(permissions)

    expect(
      sections.flatMap((section) => section.groups.flatMap((group) => group.permissions)).sort()
    ).toEqual([...new Set(permissions)].sort())
    expect(sections.find((section) => section.id === 'plugin')?.groups[0]).toEqual({
      id: 'plugin.analytics.reports',
      resource: 'analytics.reports',
      permissions: ['plugin.analytics.reports.export'],
    })
    expect(sections.find((section) => section.id === '')?.groups).toHaveLength(2)
  })

  it('searches translated labels and identifiers without case or accent sensitivity', () => {
    const labels = ['Revisión y aprobación', 'content.Article.readAny', 'Leer cualquiera']
    expect(matchesPermissionSearch('REVISION leer', labels)).toBe(true)
    expect(matchesPermissionSearch('article.readAny', labels)).toBe(true)
    expect(matchesPermissionSearch('   ', labels)).toBe(true)
    expect(matchesPermissionSearch('revision media', labels)).toBe(false)
  })

  it('changes only the selected resource and preserves permissions outside the catalog', () => {
    const selected = ['content.Article.readAny', 'legacy.custom', 'system.jobs.read']
    const resource = ['content.Article.readAny', 'content.Article.own']
    expect(togglePermissionGroup(selected, resource, true)).toEqual([
      ...selected,
      'content.Article.own',
    ])
    expect(togglePermissionGroup(selected, resource, false)).toEqual([
      'legacy.custom',
      'system.jobs.read',
    ])
  })

  it('removes write access only when the last content read permission is removed', () => {
    const selected = [
      'content.Article.own',
      'content.Article.readAny',
      'content.Article.updateAny',
      'content.Article.deleteAny',
      'system.jobs.manage',
    ]
    const withoutOwn = togglePermission(selected, 'content.Article.own', false)
    expect(withoutOwn).toContain('content.Article.updateAny')
    expect(isPermissionDisabled('content.Article.updateAny', withoutOwn)).toBe(false)
    const withoutRead = togglePermission(withoutOwn, 'content.Article.readAny', false)
    expect(withoutRead).toEqual(['system.jobs.manage'])
    expect(isPermissionDisabled('content.Article.updateAny', withoutRead)).toBe(true)
    expect(isPermissionDisabled('content.Article.deleteAny', withoutRead)).toBe(true)
    expect(isPermissionDisabled('content.Article.own', withoutRead)).toBe(false)
    expect(isPermissionDisabled('system.jobs.manage', withoutRead)).toBe(false)
  })
})
