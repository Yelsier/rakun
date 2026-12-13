'use client'

import { ManagerPage, PageHeader } from '@/components/manager-page'
import { useTranslations } from '@/i18n'

import UnauthorizedMessage from '@/components/unauthorized'
import { useSession } from '@/state/session'

import ApiTest from './ApiTest'

export function ManagerApiRoutesScreen() {
  const t = useTranslations()
  const { hasPermissions } = useSession()

  if (!hasPermissions(['content.ApiOperation.readAny'])) {
    return <UnauthorizedMessage neededPermission={['content.ApiOperation.readAny']} />
  }

  return (
    <ManagerPage variant="workspace" className="lg:h-full lg:min-h-0">
      <PageHeader title={t('sidebar.apiRoutes')} />
      <ApiTest />
    </ManagerPage>
  )
}
