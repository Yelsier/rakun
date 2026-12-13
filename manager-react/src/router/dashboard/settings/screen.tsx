import {
  Bot,
  BotMessageSquare,
  Database,
  Languages,
  Route,
  Search,
  UserRoundKey,
  GitPullRequestArrow,
  WholeWord,
  Waypoints,
} from 'lucide-react'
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
    titleKey: 'settings.reviewPolicies',
    icon: <GitPullRequestArrow className="size-5" />,
    link: '/settings/review-policies',
    tour: 'settings-link-review-policies',
    permission: 'review.policy.configure',
  },
  {
    titleKey: 'settings.languages',
    icon: <Languages className="size-5" />,
    link: '/settings/languages',
    tour: 'settings-link-languages',
  },
  {
    titleKey: 'settings.routes',
    icon: <Route className="size-5" />,
    link: '/settings/routes',
    tour: 'settings-link-routes',
  },
  {
    titleKey: 'settings.system',
    icon: <Database className="size-5" />,
    link: '/settings/system',
    tour: 'settings-link-system',
  },
  {
    titleKey: 'settings.userRoles',
    icon: <UserRoundKey className="size-5" />,
    link: '/settings/user-roles',
    tour: 'settings-link-user-roles',
  },
  {
    titleKey: 'settings.literals',
    icon: <WholeWord className="size-5" />,
    link: '/settings/literals',
    tour: 'settings-link-literals',
  },
  {
    titleKey: 'settings.redirects',
    icon: <Waypoints className="size-5" />,
    link: '/settings/redirects',
    tour: 'settings-link-redirects',
  },
  {
    titleKey: 'settings.robots',
    icon: <Bot className="size-5" />,
    link: '/settings/robots',
    tour: 'settings-link-robots',
  },
  {
    titleKey: 'settings.seo',
    icon: <Search className="size-5" />,
    link: '/settings/seo',
    tour: 'settings-link-seo',
  },
  {
    titleKey: 'settings.llms',
    icon: <BotMessageSquare className="size-5" />,
    link: '/settings/llms',
    tour: 'settings-link-llms',
    permission: 'content.LlmsSettings.readAny',
  },
]

export const ManagerSettingsHomeScreen = () => {
  const t = useTranslations()
  const { hasPermissions } = useSession()
  const visibleCards = cards.filter((card) => !card.permission || hasPermissions([card.permission]))
  return (
    <ManagerPage>
      <PageHeader title={t('sidebar.settings')} />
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
