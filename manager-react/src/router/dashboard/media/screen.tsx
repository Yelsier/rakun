'use client'

import { ManagerPage, PageHeader } from '@/components/manager-page'
import { useTranslations } from '@/i18n'

import type { Permission } from '@rakun-kit/core/client'

import MediaLibrary from '@/components/media/MediaLibrary'
import UnauthorizedMessage from '@/components/unauthorized'
import { useSession } from '@/state/session'

const neededPermissions: Permission[] = ['content.Media.readAny', 'content.Media.own']

export function ManagerMediaLibraryScreen() {
  const t = useTranslations()
  const { hasAnyPermission } = useSession()

  if (!hasAnyPermission(neededPermissions)) {
    return <UnauthorizedMessage anyPermission neededPermission={neededPermissions} />
  }

  return (
    <ManagerPage variant="workspace" className="min-h-0 lg:h-full">
      <PageHeader title={t('sidebar.mediaLibrary')} />
      <MediaLibrary className="min-h-0 max-lg:flex-none lg:flex-1" />
    </ManagerPage>
  )
}
