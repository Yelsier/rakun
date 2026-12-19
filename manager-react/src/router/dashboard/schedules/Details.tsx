import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ManagerLink } from '@/link'
import { useTranslations } from '@/i18n'
import { useSession } from '@/state/session'
import { useManagerNavigation } from '@/state/navigation'
import { type CalendarEntry } from './Calendar'
import { actionKey, formatInstant, stateKeys } from './shared'
import { ReactivateScheduleDialog } from './ReactivateScheduleDialog'

export function ScheduleDetails({
  entry,
  onClose,
  onCancelSchedule,
  onDeleteSchedule,
  onReactivateSchedule,
  pending,
}: {
  entry: CalendarEntry | null
  onClose: () => void
  onCancelSchedule: (id: string, revision: number) => void
  onDeleteSchedule?: (id: string, revision: number) => void
  onReactivateSchedule?: (id: string, revision: number, at?: string) => Promise<boolean>
  pending: boolean
}) {
  const t = useTranslations()
  const { hasPermissions } = useSession()
  const navigation = useManagerNavigation()
  if (!entry) return null
  const { schedule } = entry
  const resource = schedule.resource
  const correlationId = schedule.correlationId
  const timezone = schedule.timezone
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {actionKey(entry.type) ? t(actionKey(entry.type)!) : entry.type}
          </DialogTitle>
          <DialogDescription className="break-all">{entry.id}</DialogDescription>
        </DialogHeader>
        <Badge variant="outline">{t(stateKeys[entry.state])}</Badge>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt>{t('schedules.scheduledAt')}</dt>
          <dd>{formatInstant(entry.at, timezone)}</dd>
          <dt>{t('schedules.timezone')}</dt>
          <dd>{timezone}</dd>
        </dl>
        <div className="flex flex-wrap gap-2">
          {resource?.id && (
            <Button asChild size="sm" variant="outline">
              <ManagerLink
                href={navigation.href({
                  name: 'content.edit',
                  contentType: resource.type,
                  id: resource.id,
                })}
              >
                {t('schedules.content')}
              </ManagerLink>
            </Button>
          )}
          {correlationId && hasPermissions(['system.eventLog.read']) && (
            <Button asChild size="sm" variant="outline">
              <ManagerLink
                href={`/debugging/events?correlationId=${encodeURIComponent(correlationId)}`}
              >
                {t('events.title')}
              </ManagerLink>
            </Button>
          )}
          {schedule?.manageable &&
            schedule.state !== 'cancelled' &&
            hasPermissions(['system.schedules.manage']) && (
              <Button
                size="sm"
                variant="destructive"
                disabled={pending}
                onClick={() => onCancelSchedule(schedule.id, schedule.revision)}
              >
                {t('schedules.cancelSchedule')}
              </Button>
            )}
          {schedule.manageable &&
            schedule.state === 'cancelled' &&
            hasPermissions(['system.schedules.manage']) && (
              <>
                {schedule.reactivatable && onReactivateSchedule ? (
                  <ReactivateScheduleDialog
                    schedule={schedule}
                    pending={pending}
                    onReactivate={(at) => onReactivateSchedule(schedule.id, schedule.revision, at)}
                  />
                ) : !schedule.reactivatable ? (
                  <p className="text-sm text-muted-foreground">
                    {t('schedules.reactivateLinkedHint')}
                  </p>
                ) : null}
                {onDeleteSchedule ? (
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={pending}
                    onClick={() => onDeleteSchedule(schedule.id, schedule.revision)}
                  >
                    {t('schedules.delete')}
                  </Button>
                ) : null}
              </>
            )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
