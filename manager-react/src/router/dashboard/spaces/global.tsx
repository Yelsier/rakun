import { useState } from 'react'
import { useManagerClient, useManagerQuery } from '@/client/react'
import type { ManagerOperationOutput } from '@/client/operations'
import { confirm } from '@/components/confirm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslations } from '@/i18n'
import { useManagerSpace } from '@/spaces/context'
import { SpaceQueryState, useSpaceMutation } from '@/spaces/ui'
import { PermissionsEditor } from '../settings/user-roles/permissions-editor'

type Tenant = ManagerOperationOutput<'manager.tenants.list'>[number]

const CeilingEditor = ({ tenant, close }: { tenant: Tenant; close: () => void }) => {
  const t = useTranslations()
  const space = useManagerSpace()!
  const client = useManagerClient()
  const [ceiling, setCeiling] = useState(tenant.ceiling)
  const [previewing, setPreviewing] = useState(false)
  const [error, setError] = useState(false)
  const apply = useSpaceMutation('manager.tenants.ceiling.apply')
  return (
    <form
      className="space-y-4 border-t pt-4"
      onSubmit={(event) => {
        event.preventDefault()
        setPreviewing(true)
        setError(false)
        const input = { tenantId: tenant.id, ceiling, expectedRevision: tenant.revision }
        void client
          .request('manager.tenants.ceiling.preview', input)
          .then(async (impact) => {
            await confirm({
              title: t('spaces.ceilingImpact'),
              description: (
                <div className="max-h-80 space-y-3 overflow-y-auto">
                  <p>{t('spaces.ceilingWarning')}</p>
                  {impact.affectedRoles.length ? (
                    impact.affectedRoles.map((role) => (
                      <div key={role.id} className="break-words">
                        <strong>{role.name || role.id}</strong>
                        <ul className="list-inside list-disc">
                          {role.removedPermissions.map((permission) => (
                            <li key={permission}>{permission}</li>
                          ))}
                        </ul>
                      </div>
                    ))
                  ) : (
                    <p>{t('spaces.noImpact')}</p>
                  )}
                </div>
              ),
              confirmLabel: t('common.save'),
              onConfirm: async () => {
                await apply.mutateAsync({
                  ...input,
                  ceiling: impact.ceiling,
                  affectedRoles: impact.affectedRoles,
                })
                close()
              },
            })
          })
          .catch(() => setError(true))
          .finally(() => setPreviewing(false))
      }}
    >
      <PermissionsEditor
        permissions={space.data.availablePermissions}
        value={ceiling}
        onChange={setCeiling}
      />
      {error && (
        <p role="alert" className="text-destructive">
          {t('spaces.actionError')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={previewing || apply.isPending}>
          {t('spaces.previewImpact')}
        </Button>
        <Button type="button" variant="outline" onClick={close}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}

export const GlobalTenants = () => {
  const t = useTranslations()
  const space = useManagerSpace()!
  const grants = space.data.globalPermissions
  const canCreate =
    grants.includes('tenants.create') && grants.includes('tenants.ceiling.configure')
  const canCeiling = grants.includes('tenants.ceiling.configure')
  const canDelete = grants.includes('tenants.delete')
  const [name, setName] = useState('')
  const [roleName, setRoleName] = useState('')
  const [ceiling, setCeiling] = useState<string[]>([])
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<string>()
  const query = useManagerQuery({ name: 'manager.tenants.list', input: undefined })
  const create = useSpaceMutation('manager.tenants.create')
  const remove = useSpaceMutation('manager.tenants.delete')
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="manager-section-title">{t('spaces.organizations')}</h2>
        {canCreate && (
          <Button onClick={() => setCreating((value) => !value)}>
            {t('spaces.createOrganization')}
          </Button>
        )}
      </div>
      {creating && (
        <form
          className="space-y-4 rounded-lg border p-4"
          onSubmit={(event) => {
            event.preventDefault()
            void create
              .mutateAsync({ name: name.trim(), initialRoleName: roleName.trim(), ceiling })
              .then(() => {
                setCreating(false)
                setName('')
                setRoleName('')
                setCeiling([])
              })
              .catch(() => {})
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="tenant-name">{t('spaces.organizationName')}</Label>
              <Input
                id="tenant-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tenant-initial-role">{t('spaces.initialRole')}</Label>
              <Input
                id="tenant-initial-role"
                value={roleName}
                onChange={(event) => setRoleName(event.target.value)}
                required
              />
            </div>
          </div>
          <h3 className="font-medium">{t('spaces.ceiling')}</h3>
          <PermissionsEditor
            permissions={space.data.availablePermissions}
            value={ceiling}
            onChange={setCeiling}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={create.isPending || !name.trim() || !roleName.trim()}>
              {t('common.create')}
            </Button>
            <Button type="button" variant="outline" onClick={() => setCreating(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      )}
      <SpaceQueryState query={query} empty={query.data?.length === 0} />
      {query.data?.map((tenant) => (
        <article key={tenant.id} className="space-y-3 rounded-lg border p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="min-w-0 break-words font-medium">{tenant.name}</h3>
            <div className="flex flex-wrap gap-2">
              {space.data.spaces.some((item) => item.id === tenant.id) && (
                <Button variant="outline" onClick={() => space.switchSpace(tenant.id, '/spaces')}>
                  {t('spaces.open')}
                </Button>
              )}
              {canCeiling && (
                <Button
                  variant="outline"
                  onClick={() => setEditing(editing === tenant.id ? undefined : tenant.id)}
                >
                  {t('spaces.editCeiling')}
                </Button>
              )}
              {canDelete && (
                <Button
                  variant="destructive"
                  disabled={remove.isPending}
                  onClick={() =>
                    void confirm({
                      title: t('spaces.deleteOrganization'),
                      description: t('spaces.deleteWarning'),
                      confirmLabel: t('common.delete'),
                      variant: 'destructive',
                      onConfirm: async () => {
                        await remove.mutateAsync({ tenantId: tenant.id })
                      },
                    })
                  }
                >
                  {t('common.delete')}
                </Button>
              )}
            </div>
          </div>
          {editing === tenant.id && (
            <CeilingEditor
              key={`${tenant.id}:${tenant.revision}`}
              tenant={tenant}
              close={() => setEditing(undefined)}
            />
          )}
        </article>
      ))}
    </section>
  )
}
