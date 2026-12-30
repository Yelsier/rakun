'use client'

import { ChevronDown, Search, X } from 'lucide-react'
import { useId, useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { decodeCamelCase } from '@/helpers/decode-camel-case'
import { useTranslations, type ManagerMessageKey } from '@/i18n'

import {
  groupPermissions,
  isPermissionDisabled,
  matchesPermissionSearch,
  togglePermission,
  togglePermissionGroup,
} from './permissions'

const sectionKeys = new Map<string, ManagerMessageKey>([
  ['content', 'settings.roles.sectionContent'],
  ['system', 'settings.roles.sectionSystem'],
  ['review', 'settings.roles.sectionReview'],
  ['auth', 'settings.roles.sectionAuth'],
  ['tenant', 'spaces.organization'],
  ['tenants', 'spaces.organizations'],
  ['', 'settings.roles.sectionOther'],
])

const permissionKeys = new Map<string, ManagerMessageKey>([
  ['tenants.accessAny', 'settings.roles.permissionAccessAnyOrganization'],
  ['tenants.create', 'settings.roles.permissionCreateOrganizations'],
  ['tenants.delete', 'settings.roles.permissionDeleteOrganizations'],
])

const resourceKeys = new Map<string, ManagerMessageKey>([
  ['tenant.members', 'spaces.members'],
  ['tenant.roles', 'spaces.roles'],
  ['tenant.routes', 'spaces.routes'],
  ['tenants.ceiling', 'spaces.ceiling'],
  ['system.schedules', 'schedules.title'],
  ['system.jobs', 'events.executions'],
  ['system.eventLog', 'settings.logs'],
  ['system.memoryProfiler', 'memoryProfiler.title'],
  ['review.policy', 'settings.reviewPolicies.title'],
  ['review.workflow', 'settings.roles.resourceReviewWorkflow'],
  ['auth.ipBlocks', 'settings.security.title'],
])

const actionKeys = new Map<string, ManagerMessageKey>([
  ['transfer', 'settings.roles.actionTransfer'],
  ['own', 'settings.roles.actionOwn'],
  ['readAny', 'settings.roles.actionReadAny'],
  ['updateAny', 'settings.roles.actionUpdateAny'],
  ['deleteAny', 'settings.roles.actionDeleteAny'],
  ['read', 'settings.roles.actionRead'],
  ['manage', 'settings.roles.actionManage'],
  ['configure', 'settings.roles.actionConfigure'],
  ['selfApprove', 'settings.roles.actionSelfApprove'],
])

export function PermissionsEditor({
  permissions,
  value,
  onChange,
}: {
  permissions: string[]
  value: string[]
  onChange: (permissions: string[]) => void
}) {
  const t = useTranslations()
  const id = useId()
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState<string[]>([])
  const sections = useMemo(() => groupPermissions(permissions), [permissions])
  const searching = Boolean(search.trim())
  const selected = new Set(value)
  const selectedCount = permissions.filter((permission) => selected.has(permission)).length
  const sectionLabel = (section: string) => {
    const key = sectionKeys.get(section)
    return key ? t(key) : decodeCamelCase(section)
  }
  const resourceLabel = (resource: string, section: string) => {
    const key = resourceKeys.get(`${section}.${resource}`)
    return key ? t(key) : decodeCamelCase(resource)
  }
  const permissionLabel = (permission: string) => {
    const fullKey = permissionKeys.get(permission)
    if (fullKey) return t(fullKey)
    if (permission.split('.').length < 3) return permission
    const action = permission.split('.').pop()!
    const key = actionKeys.get(action)
    return key ? t(key) : decodeCamelCase(action)
  }
  const filteredSections = sections
    .map((section) => ({
      ...section,
      groups: section.groups.filter((group) =>
        matchesPermissionSearch(search, [
          sectionLabel(section.id),
          resourceLabel(group.resource, section.id),
          ...group.permissions,
          ...group.permissions.map(decodeCamelCase),
          ...group.permissions.map(permissionLabel),
        ])
      ),
    }))
    .filter((section) => section.groups.length > 0)
  const allExpanded = sections.every((section) => expanded.includes(section.id))

  if (permissions.length === 0) {
    return <p className="text-muted-foreground text-sm">{t('settings.roles.noPermissions')}</p>
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${id}-all`}
            checked={
              selectedCount === permissions.length
                ? true
                : selectedCount > 0
                  ? 'indeterminate'
                  : false
            }
            onCheckedChange={(checked) =>
              onChange(togglePermissionGroup(value, permissions, checked === true))
            }
          />
          <Label htmlFor={`${id}-all`}>{t('settings.roles.toggleAll')}</Label>
        </div>
        <span className="text-muted-foreground text-sm" aria-live="polite">
          {t('settings.roles.selectedCount', {
            selected: selectedCount,
            total: permissions.length,
          })}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-64">
          <Search
            aria-hidden="true"
            className="text-muted-foreground pointer-events-none absolute top-2.5 left-3 size-4"
          />
          <Input
            type="search"
            aria-label={t('settings.roles.search')}
            placeholder={t('settings.roles.search')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="pr-10 pl-9 [&::-webkit-search-cancel-button]:appearance-none"
          />
          {search && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="absolute top-0 right-0 size-9"
              aria-label={t('settings.roles.clearSearch')}
              onClick={() => setSearch('')}
            >
              <X className="size-4" />
            </Button>
          )}
        </div>
        {!searching && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setExpanded(allExpanded ? [] : sections.map((section) => section.id))}
          >
            {t(allExpanded ? 'settings.roles.collapseAll' : 'settings.roles.expandAll')}
          </Button>
        )}
      </div>
      {filteredSections.length === 0 ? (
        <p
          role="status"
          className="text-muted-foreground rounded-lg border p-6 text-center text-sm"
        >
          {t('settings.roles.noResults')}
        </p>
      ) : (
        <div className="space-y-3">
          {filteredSections.map((section) => {
            const sectionPermissions = section.groups.flatMap((group) => group.permissions)
            const count = sectionPermissions.filter((permission) => selected.has(permission)).length
            return (
              <Collapsible
                key={section.id}
                open={searching || expanded.includes(section.id)}
                onOpenChange={(open) => {
                  if (searching) return
                  setExpanded((current) =>
                    open ? [...current, section.id] : current.filter((item) => item !== section.id)
                  )
                }}
                className="overflow-hidden rounded-lg border"
              >
                <h3>
                  <CollapsibleTrigger
                    type="button"
                    disabled={searching}
                    className="hover:bg-muted/50 focus-visible:ring-ring flex w-full items-center gap-3 px-4 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset"
                  >
                    <ChevronDown
                      aria-hidden="true"
                      className={`text-muted-foreground size-4 shrink-0 transition-transform motion-reduce:transition-none ${searching || expanded.includes(section.id) ? '' : '-rotate-90'}`}
                    />
                    <span className="min-w-0 flex-1 break-words text-sm font-semibold">
                      {sectionLabel(section.id)}
                    </span>
                    <span className="text-muted-foreground shrink-0 text-xs font-normal">
                      {t('settings.roles.selectedCount', {
                        selected: count,
                        total: sectionPermissions.length,
                      })}
                    </span>
                  </CollapsibleTrigger>
                </h3>
                <CollapsibleContent className="divide-y border-t">
                  {section.groups.map((group) => {
                    const count = group.permissions.filter((permission) =>
                      selected.has(permission)
                    ).length
                    const groupId = `${id}-${section.id}-${group.id}`

                    if (!section.id) {
                      const permission = group.permissions[0]!
                      return (
                        <div key={group.id} className="p-4">
                          <Label
                            htmlFor={`${id}-${permission}`}
                            title={permission}
                            className="flex min-w-0 items-start gap-2 text-sm leading-5"
                          >
                            <Checkbox
                              id={`${id}-${permission}`}
                              className="mt-0.5"
                              checked={selected.has(permission)}
                              onCheckedChange={(checked) =>
                                onChange(togglePermission(value, permission, checked === true))
                              }
                            />
                            <span className="min-w-0 break-words">
                              {permissionLabel(permission)}
                            </span>
                          </Label>
                        </div>
                      )
                    }

                    return (
                      <div
                        key={group.id}
                        className="grid gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-6"
                      >
                        <div className="flex min-w-0 items-start gap-2">
                          <Checkbox
                            id={groupId}
                            className="mt-0.5"
                            checked={
                              count === group.permissions.length
                                ? true
                                : count > 0
                                  ? 'indeterminate'
                                  : false
                            }
                            aria-label={t('settings.roles.selectResource', {
                              resource: resourceLabel(group.resource, section.id),
                            })}
                            onCheckedChange={(checked) =>
                              onChange(
                                togglePermissionGroup(value, group.permissions, checked === true)
                              )
                            }
                          />
                          <Label
                            htmlFor={groupId}
                            className="flex min-w-0 flex-col items-start gap-1 break-words text-sm leading-5"
                          >
                            <span className="font-semibold">
                              {resourceLabel(group.resource, section.id)}
                            </span>
                            <span className="text-muted-foreground text-xs font-normal">
                              {t('settings.roles.allResourcePermissions')}
                            </span>
                          </Label>
                        </div>
                        <div
                          role="group"
                          aria-label={resourceLabel(group.resource, section.id)}
                          className="border-border ms-2 min-w-0 space-y-1 border-s-2 ps-4 lg:ms-0"
                        >
                          <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                            {group.permissions.map((permission) => {
                              const disabled = isPermissionDisabled(permission, value)
                              return (
                                <Label
                                  key={permission}
                                  htmlFor={`${id}-${permission}`}
                                  title={permission}
                                  className={`flex min-w-0 items-start gap-2 text-sm leading-5 ${disabled ? 'text-muted-foreground' : ''}`}
                                >
                                  <Checkbox
                                    id={`${id}-${permission}`}
                                    className="mt-0.5"
                                    disabled={disabled}
                                    checked={selected.has(permission)}
                                    onCheckedChange={(checked) =>
                                      onChange(
                                        togglePermission(value, permission, checked === true)
                                      )
                                    }
                                  />
                                  <span className="min-w-0 break-words">
                                    {permissionLabel(permission)}
                                  </span>
                                </Label>
                              )
                            })}
                          </div>
                          <p className="text-muted-foreground text-xs font-medium">
                            {t('settings.roles.individualPermissions')}
                          </p>
                        </div>
                      </div>
                    )
                  })}
                </CollapsibleContent>
              </Collapsible>
            )
          })}
        </div>
      )}
    </div>
  )
}
