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

export function ScheduleDetails({
  entry,
  onClose,
  onJobAction,
}: {
  entry: CalendarEntry | null
  onClose: () => void
  onJobAction: (id: string, action: 'cancel' | 'retry') => void
}) {
  const t = useTranslations()
  const { hasPermissions } = useSession()
  const navigation = useManagerNavigation()
  if (!entry) return null
  const { schedule, job } = entry
  const resource = job?.resource ?? schedule?.resource
  const correlationId = job?.correlationId ?? schedule?.correlationId
  const timezone = job?.timezone ?? schedule?.timezone ?? 'UTC'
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
          {job && (
            <>
              <dt>{t('schedules.startedAt')}</dt>
              <dd>{formatInstant(job.startedAt, timezone)}</dd>
              <dt>{t('schedules.finishedAt')}</dt>
              <dd>{formatInstant(job.finishedAt, timezone)}</dd>
              <dt>{t('schedules.delay')}</dt>
              <dd>{t('schedules.seconds', { count: Math.round(job.delayMs / 1000) })}</dd>
              <dt>{t('schedules.result')}</dt>
              <dd className="min-w-0 break-words">{job.errorCode ?? t(stateKeys[job.state])}</dd>
            </>
          )}
        </dl>
        {job?.persistent && (
          <p className="text-sm text-muted-foreground">{t('schedules.persistentHint')}</p>
        )}
        {job?.result !== undefined && (
          <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-3 text-xs">
            {JSON.stringify(job.result, null, 2)}
          </pre>
        )}
        {job && (
          <section className="space-y-2">
            <h2 className="text-sm font-semibold">{t('schedules.attempts')}</h2>
            <ol className="space-y-2 text-xs">
              {job.attempts.map((attempt) => (
                <li key={attempt.number}>
                  {attempt.number} · {formatInstant(attempt.startedAt)} →{' '}
                  {formatInstant(attempt.finishedAt)} ·{' '}
                  {attempt.outcome
                    ? t(stateKeys[attempt.outcome === 'expired' ? 'failed' : attempt.outcome])
                    : t('schedules.running')}{' '}
                  {attempt.code}
                </li>
              ))}
            </ol>
          </section>
        )}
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
          {job && (
            <Button asChild size="sm" variant="outline">
              <ManagerLink href={`/schedules?jobId=${encodeURIComponent(job.id)}`}>
                {t('schedules.job')}
              </ManagerLink>
            </Button>
          )}
          {correlationId && hasPermissions(['system.eventLog.read']) && (
            <Button asChild size="sm" variant="outline">
              <ManagerLink
                href={`/debugging/logs?correlationId=${encodeURIComponent(correlationId)}`}
              >
                {t('schedules.audit')}
              </ManagerLink>
            </Button>
          )}
          {job?.manageable && hasPermissions(['system.jobs.manage']) && (
            <>
              {job.state === 'pending' && (
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => onJobAction(job.id, 'cancel')}
                >
                  {t('schedules.cancelJob')}
                </Button>
              )}
              {job.state === 'failed' && (
                <Button size="sm" onClick={() => onJobAction(job.id, 'retry')}>
                  {t('schedules.retry')}
                </Button>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
