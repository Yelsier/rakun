import { CalendarClock } from 'lucide-react'
import { useManagerQuery } from '@/client/react'
import { Button } from '@/components/ui/button'
import { ManagerLink } from '@/link'
import { useTranslations } from '@/i18n'
import { useSession } from '@/state/session'
import { useEditPageContext } from '../[contentType]/[edit]/_context/EditPageContext'
import { ScheduleDialog } from './ScheduleDialog'

export function EditorScheduling() {
  const t = useTranslations()
  const { hasPermissions } = useSession()
  const {
    contentTypeName,
    contentTypeId,
    localeVariantRoute,
    languageCode,
    hasVisibility,
    isTrashed,
  } = useEditPageContext()
  const enabled =
    !!contentTypeId && hasVisibility && !isTrashed && hasPermissions(['system.schedules.read'])
  const range = new Date()
  const query = useManagerQuery({
    name: 'manager.schedules.list',
    enabled,
    input: {
      from: new Date(range.getFullYear(), range.getMonth(), 1).toISOString(),
      to: new Date(range.getFullYear(), range.getMonth() + 1, 1).toISOString(),
      resource: { type: contentTypeName, id: contentTypeId },
    },
    refetchInterval: 30_000,
  })
  if (!enabled || !query.data?.enabled || !contentTypeId) return null
  const pending = query.data.items.some(
    (item) => item.state === 'active' || item.state === 'paused'
  )
  return (
    <div className="flex flex-wrap gap-2">
      {hasPermissions(['system.schedules.manage']) && (
        <ScheduleDialog
          key={`${contentTypeName}:${contentTypeId}:${localeVariantRoute?.key}:${languageCode}`}
          kind="content"
          target={{
            contentType: contentTypeName,
            documentId: contentTypeId,
            routeKey: localeVariantRoute?.key,
            languageCodes: localeVariantRoute ? [languageCode] : undefined,
            withdrawalScope: 'document',
          }}
          trigger={
            <Button size="sm" variant="outline">
              <CalendarClock />
              {t('schedules.scheduleContent')}
            </Button>
          }
          onSaved={() => {
            void query.refetch()
          }}
        />
      )}
      {pending && (
        <Button asChild size="sm" variant="secondary">
          <ManagerLink
            href={`/schedules?resourceType=${encodeURIComponent(contentTypeName)}&resourceId=${encodeURIComponent(contentTypeId)}`}
          >
            {t('schedules.scheduledContent')}
          </ManagerLink>
        </Button>
      )}
    </div>
  )
}
