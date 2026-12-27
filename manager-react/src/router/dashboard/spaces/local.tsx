import { TenantRoutes } from './routes'
import { useState } from 'react'
import { useManagerQuery } from '@/client/react'
import type { ManagerOperationOutput } from '@/client/operations'
import { confirm } from '@/components/confirm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useTranslations } from '@/i18n'
import { useManagerUsers } from '@/state/users'
import { useSession } from '@/state/session'
import { useManagerSpace } from '@/spaces/context'
import { SpaceQueryState, useSpaceMutation } from '@/spaces/ui'
import { PermissionsEditor } from '../settings/user-roles/permissions-editor'

type Role = ManagerOperationOutput<'manager.tenant.roles.list'>[number]

const RoleEditor = ({ role, close }: { role?: Role; close: () => void }) => {
  const t = useTranslations()
  const space = useManagerSpace()!
  const [name, setName] = useState(role?.name ?? '')
  const [permissions, setPermissions] = useState(role?.permissions ?? [])
  const save = useSpaceMutation('manager.tenant.roles.save')
  const ceiling = space.data.spaces.find((item) => item.id === space.tenantId)?.ceiling ?? []
  return (
    <form
      className="space-y-4 rounded-lg border p-4"
      onSubmit={(event) => {
        event.preventDefault()
        void save
          .mutateAsync({ id: role?.id, name: name.trim(), permissions })
          .then(close)
          .catch(() => {})
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="local-role-name">{t('spaces.roleName')}</Label>
        <Input
          id="local-role-name"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <p className="text-sm text-muted-foreground">{t('spaces.roleCeilingHint')}</p>
      <PermissionsEditor permissions={ceiling} value={permissions} onChange={setPermissions} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending || !name.trim()}>
          {t('common.save')}
        </Button>
        <Button type="button" variant="outline" onClick={close}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}

const RoleSelect = ({
  roles,
  value,
  onChange,
  label,
  disabled,
}: {
  roles: Role[]
  value: string
  onChange: (value: string) => void
  label: string
  disabled?: boolean
}) => (
  <Select value={value || undefined} onValueChange={onChange} disabled={disabled}>
    <SelectTrigger aria-label={label} className="w-full sm:w-56">
      <SelectValue placeholder={label} />
    </SelectTrigger>
    <SelectContent>
      {roles.map((role) => (
        <SelectItem key={role.id} value={role.id}>
          {role.name}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
)

export const LocalTenant = () => {
  const t = useTranslations()
  const space = useManagerSpace()!
  const { hasPermissions } = useSession()
  const canRoles = hasPermissions(['tenant.roles.manage'])
  const canMembers = hasPermissions(['tenant.members.manage'])
  const { usersById } = useManagerUsers()
  const roles = useManagerQuery({
    name: 'manager.tenant.roles.list',
    input: undefined,
    refetchInterval: 10_000,
    enabled: canRoles || canMembers,
  })
  const members = useManagerQuery({
    name: 'manager.tenant.members.list',
    input: undefined,
    refetchInterval: 10_000,
    enabled: canMembers,
  })
  const invitations = useManagerQuery({
    name: 'manager.tenant.invitations.list',
    input: undefined,
    refetchInterval: 10_000,
    enabled: canMembers,
  })
  const [editing, setEditing] = useState<Role | 'new'>()
  const [email, setEmail] = useState('')
  const [roleId, setRoleId] = useState('')
  const removeRole = useSpaceMutation('manager.tenant.roles.delete')
  const setRole = useSpaceMutation('manager.tenant.members.setRole')
  const revoke = useSpaceMutation('manager.tenant.members.revoke')
  const invite = useSpaceMutation('manager.tenant.invitations.inviteAccount')
  const cancel = useSpaceMutation('manager.tenant.invitations.revoke')
  const leave = useSpaceMutation('manager.tenant.leave')
  const roleList = roles.data ?? []
  const displayName = (id: string) => {
    const user = usersById.get(id)
    return user?.name || user?.user || t('common.unknownUser')
  }
  return (
    <div className="space-y-8">
      {hasPermissions(['tenant.routes.manage']) && <TenantRoutes />}
      {canRoles && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="manager-section-title">{t('spaces.roles')}</h2>
            <Button onClick={() => setEditing('new')}>{t('spaces.createRole')}</Button>
          </div>
          <SpaceQueryState query={roles} empty={roles.data?.length === 0} />
          {editing && (
            <RoleEditor
              key={editing === 'new' ? 'new' : editing.id}
              role={editing === 'new' ? undefined : editing}
              close={() => setEditing(undefined)}
            />
          )}
          {roleList.map((role) => (
            <div
              key={role.id}
              className="flex flex-wrap items-center justify-between gap-3 border-b py-3"
            >
              <span className="min-w-0 break-words font-medium">{role.name}</span>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => setEditing(role)}>
                  {t('common.edit')}
                </Button>
                <Button
                  variant="destructive"
                  disabled={removeRole.isPending}
                  onClick={() =>
                    void confirm({
                      title: t('spaces.deleteRole'),
                      description: t('spaces.deleteRoleWarning'),
                      confirmLabel: t('common.delete'),
                      variant: 'destructive',
                      onConfirm: async () => {
                        await removeRole.mutateAsync({ id: role.id })
                      },
                    })
                  }
                >
                  {t('common.delete')}
                </Button>
              </div>
            </div>
          ))}
        </section>
      )}
      {canMembers && (
        <section className="space-y-4">
          <h2 className="manager-section-title">{t('spaces.members')}</h2>
          {!canRoles && <SpaceQueryState query={roles} />}
          <SpaceQueryState
            query={members}
            empty={members.data?.filter((member) => member.active).length === 0}
          />
          {members.data
            ?.filter((member) => member.active)
            .map((member) => (
              <div
                key={member.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b py-3"
              >
                <span className="min-w-0 break-words font-medium">
                  {displayName(member.userId)}
                </span>
                <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                  <RoleSelect
                    roles={roleList}
                    value={member.roleId}
                    label={t('spaces.role')}
                    disabled={setRole.isPending || !roles.data}
                    onChange={(id) =>
                      void confirm({
                        title: t('spaces.changeRole'),
                        description: t('spaces.authorityWarning'),
                        confirmLabel: t('common.save'),
                        onConfirm: async () => {
                          await setRole.mutateAsync({ userId: member.userId, roleId: id })
                        },
                      })
                    }
                  />
                  <Button
                    variant="destructive"
                    disabled={revoke.isPending}
                    onClick={() =>
                      void confirm({
                        title: t('spaces.revokeMember'),
                        description: t('spaces.authorityWarning'),
                        confirmLabel: t('spaces.revoke'),
                        variant: 'destructive',
                        onConfirm: async () => {
                          await revoke.mutateAsync({ userId: member.userId })
                        },
                      })
                    }
                  >
                    {t('spaces.revoke')}
                  </Button>
                </div>
              </div>
            ))}
          <h3 className="manager-section-title">{t('spaces.inviteAccount')}</h3>
          <p className="text-sm text-muted-foreground">{t('spaces.inviteHint')}</p>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              void invite
                .mutateAsync({ email: email.trim(), roleId })
                .then(() => setEmail(''))
                .catch(() => {})
            }}
          >
            <div className="min-w-0 flex-1 basis-60 space-y-2">
              <Label htmlFor="invite-email">{t('spaces.email')}</Label>
              <Input
                id="invite-email"
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <RoleSelect
              roles={roleList}
              value={roleId}
              onChange={setRoleId}
              label={t('spaces.role')}
            />
            <Button type="submit" disabled={invite.isPending || !email.trim() || !roleId}>
              {t('spaces.invite')}
            </Button>
          </form>
          <h3 className="manager-section-title">{t('spaces.sentInvitations')}</h3>
          <SpaceQueryState query={invitations} empty={invitations.data?.length === 0} />
          {invitations.data?.map((invitation) => (
            <div
              key={invitation.id}
              className="flex flex-wrap items-center justify-between gap-3 border-b py-3"
            >
              <div className="min-w-0 break-words text-sm">
                <p>
                  {invitation.userName || displayName(invitation.userId)} ·{' '}
                  {invitation.roleName || t('spaces.role')}
                </p>
                <p className="text-muted-foreground">
                  {invitation.status === 'accepted'
                    ? t('spaces.accepted')
                    : invitation.status === 'revoked'
                      ? t('spaces.revoked')
                      : new Date(invitation.expiresAt).getTime() <= Date.now()
                        ? t('spaces.expired')
                        : t('spaces.pending')}{' '}
                  · {new Date(invitation.expiresAt).toLocaleString()}
                </p>
              </div>
              {invitation.status === 'pending' && (
                <Button
                  variant="outline"
                  disabled={cancel.isPending}
                  onClick={() =>
                    void confirm({
                      title: t('spaces.revokeInvitation'),
                      confirmLabel: t('spaces.revoke'),
                      onConfirm: async () => {
                        await cancel.mutateAsync({ id: invitation.id })
                      },
                    })
                  }
                >
                  {t('spaces.revoke')}
                </Button>
              )}
            </div>
          ))}
        </section>
      )}
      <Button
        variant="outline"
        disabled={leave.isPending}
        onClick={() =>
          void confirm({
            title: t('spaces.leave'),
            description: t('spaces.leaveWarning'),
            confirmLabel: t('spaces.leave'),
            variant: 'destructive',
            onConfirm: async () => {
              await leave.mutateAsync(undefined)
              space.switchSpace()
            },
          })
        }
      >
        {t('spaces.leave')}
      </Button>
    </div>
  )
}
