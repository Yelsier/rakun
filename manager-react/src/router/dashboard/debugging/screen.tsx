import { Network, ScrollText, ShieldCheck } from 'lucide-react'
import type { Permission } from '@rakun-kit/core/client'
import type { ReactNode } from 'react'

import { ManagerPage, PageHeader, SettingsLink } from '@/components/manager-page'
import { useTranslations, type ManagerMessageKey } from '@/i18n'
import { useSession } from '@/state/session'

const cards: Array<{
  titleKey: ManagerMessageKey
  icon: ReactNode
  link: string
  tour: string
  permission?: Permission
}> = [
  {
    titleKey: 'sidebar.apiRoutes',
    icon: <Network className="size-5" />,
    link: '/debugging/api-routes',
    tour: 'debugging-link-api-routes',
    permission: 'content.ApiOperation.readAny',
  },
  {
    titleKey: 'settings.logs',
    icon: <ScrollText className="size-5" />,
    link: '/debugging/logs',
    tour: 'debugging-link-logs',
    permission: 'system.eventLog.read',
  },
  {
    titleKey: 'settings.security',
    icon: <ShieldCheck className="size-5" />,
    link: '/debugging/security',
    tour: 'debugging-link-security',
    permission: 'auth.ipBlocks.manage',
  },
]

export const ManagerDebuggingHomeScreen = () => {
  const t = useTranslations()
  const { hasPermissions } = useSession()
  const visibleCards = cards.filter((card) => !card.permission || hasPermissions([card.permission]))
  return (
    <ManagerPage>
      <PageHeader title={t('sidebar.debugging')} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {visibleCards.map((card) => (
          <SettingsLink key={card.titleKey} href={card.link} icon={card.icon} data-tour={card.tour}>
            {t(card.titleKey)}
          </SettingsLink>
        ))}
      </div>
    </ManagerPage>
  )
}
