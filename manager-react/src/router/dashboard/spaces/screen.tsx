import { useQueryClient } from '@tanstack/react-query'
import { useManagerQuery } from '@/client/react'
import { confirm } from '@/components/confirm'
import { ManagerPage, PageHeader } from '@/components/manager-page'
import { Button } from '@/components/ui/button'
import { PageState } from '@/components/page-state'
import { useTranslations } from '@/i18n'
import { useManagerSpace } from '@/spaces/context'
import { SpaceQueryState, useSpaceMutation } from '@/spaces/ui'
import { GlobalTenants } from './global'
import { LocalTenant } from './local'

const Invitations = () => {
  const t = useTranslations()
  const invitations = useManagerQuery({
    name: 'manager.invitations.list',
    input: undefined,
    refetchInterval: 10_000,
  })
  const accept = useSpaceMutation('manager.invitations.accept')
  return (
    <section className="space-y-4">
      <h2 className="manager-section-title">{t('spaces.invitations')}</h2>
      <SpaceQueryState query={invitations} empty={invitations.data?.length === 0} />
      {invitations.data?.map((invitation) => (
        <div
          key={invitation.id}
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4"
        >
          <div className="min-w-0 break-words text-sm">
            <strong>{invitation.tenantName || invitation.tenantId}</strong>
            <p>
              {invitation.roleName} · {new Date(invitation.expiresAt).toLocaleString()}
            </p>
          </div>
          <Button
            disabled={accept.isPending}
            onClick={() =>
              void confirm({
                title: t('spaces.acceptInvitation'),
                description: t('spaces.acceptWarning'),
                confirmLabel: t('spaces.accept'),
                onConfirm: async () => {
                  await accept.mutateAsync({ id: invitation.id })
                },
              })
            }
          >
            {t('spaces.accept')}
          </Button>
        </div>
      ))}
    </section>
  )
}

export const ManagerSpacesScreen = () => {
  const queryClient = useQueryClient()
  const t = useTranslations()
  const space = useManagerSpace()
  if (!space?.data.enabled)
    return (
      <ManagerPage>
        <PageState variant="empty">{t('spaces.disabled')}</PageState>
      </ManagerPage>
    )
  const tenant = space.data.spaces.find((item) => item.id === space.tenantId)
  const global = space.data.globalPermissions.some((permission) =>
    ['tenants.create', 'tenants.ceiling.configure', 'tenants.delete'].includes(permission)
  )
  return (
    <ManagerPage className="space-y-8">
      <PageHeader
        title={tenant?.name || t('spaces.title')}
        description={tenant ? t('spaces.localDescription') : t('spaces.description')}
        actions={
          <Button
            variant="outline"
            onClick={() => void Promise.all([space.refresh(), queryClient.invalidateQueries()])}
          >
            {t('spaces.refresh')}
          </Button>
        }
      />
      {space.tenantId ? (
        <LocalTenant />
      ) : (
        <>
          <Invitations />
          {global && <GlobalTenants />}
        </>
      )}
    </ManagerPage>
  )
}
