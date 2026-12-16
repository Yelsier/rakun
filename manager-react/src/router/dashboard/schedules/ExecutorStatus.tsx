import type { ManagerOperationOutput } from '@rakun-kit/core/manager'
import { Activity, ChevronRight } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { formatInstant } from './shared'

export function ExecutorStatus({
  health,
}: {
  health: ManagerOperationOutput<'manager.jobs.list'>['health']
}) {
  const t = useTranslations()
  const values = [
    [t('schedules.lastActivation'), formatInstant(health.lastActivatedAt)],
    [
      t('schedules.oldestPending'),
      t('schedules.seconds', { count: Math.round(health.oldestPendingAgeMs / 1000) }),
    ],
    [t('schedules.failed'), health.failed],
    [t('schedules.lastFailure'), formatInstant(health.lastFailureAt)],
  ]
  return (
    <details className="group border-t pt-4">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-2 rounded-sm text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <Activity aria-hidden="true" className="size-3.5" />
        {t('schedules.executorStatus')}
        {health.failed > 0 && (
          <span className="text-[var(--status-error-foreground)]">
            {t('schedules.failureCount', { count: health.failed })}
          </span>
        )}
        <ChevronRight aria-hidden="true" className="size-3.5 group-open:rotate-90" />
      </summary>
      <dl className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {values.map(([label, value]) => (
          <div key={label} className="min-w-0 space-y-1">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-sm tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}
