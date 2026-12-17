import { useState } from 'react'
import type { ManagerOperationInput } from '@rakun-kit/core/manager'
import { useManagerQuery } from '@/client/react'
import { PageState } from '@/components/page-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { actionKey, formatInstant, stateKeys } from '../../schedules/shared'
import { ExecutorStatus } from '../../schedules/ExecutorStatus'

export function Executions({
  input,
  showHealth = false,
}: {
  input: ManagerOperationInput<'manager.jobs.list'>
  showHealth?: boolean
}) {
  const t = useTranslations()
  const [cursor, setCursor] = useState<ManagerOperationInput<'manager.jobs.list'>['cursor']>()
  const query = useManagerQuery({
    name: 'manager.jobs.list',
    input: { ...input, cursor },
    refetchInterval: 10_000,
  })
  return (
    <div className="space-y-4">
      {query.isLoading && <PageState variant="loading">{t('common.loading')}</PageState>}
      {query.isError && (
        <PageState
          variant="error"
          actions={
            <Button variant="outline" onClick={() => void query.refetch()}>
              {t('schedules.refresh')}
            </Button>
          }
        >
          {t('events.loadError')}
        </PageState>
      )}
      {!query.isLoading && !query.isError && !query.data?.items.length && (
        <PageState variant="empty">{t('events.noExecutions')}</PageState>
      )}
      {query.data?.items.map((job) => (
        <details key={job.id} className="rounded-lg border p-3 text-sm">
          <summary className="cursor-pointer space-x-2 break-words">
            <time dateTime={job.scheduledAt}>{formatInstant(job.scheduledAt)}</time>{' '}
            <span>{actionKey(job.type) ? t(actionKey(job.type)!) : job.type}</span>{' '}
            <Badge variant={job.state === 'failed' ? 'destructive' : 'outline'}>
              {t(stateKeys[job.state])}
            </Badge>
          </summary>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            <dt>{t('schedules.job')}</dt>
            <dd className="min-w-0 break-all">{job.id}</dd>
            <dt>{t('schedules.resource')}</dt>
            <dd className="min-w-0 break-all">
              {job.resource ? `${job.resource.type}: ${job.resource.id ?? ''}` : '—'}
            </dd>
            <dt>{t('schedules.startedAt')}</dt>
            <dd>{formatInstant(job.startedAt)}</dd>
            <dt>{t('schedules.finishedAt')}</dt>
            <dd>{formatInstant(job.finishedAt)}</dd>
            <dt>{t('schedules.delay')}</dt>
            <dd>{t('schedules.seconds', { count: Math.round(job.delayMs / 1000) })}</dd>
            <dt>{t('schedules.result')}</dt>
            <dd className="min-w-0 break-words">{job.errorCode ?? t(stateKeys[job.state])}</dd>
            <dt>{t('schedules.attempts')}</dt>
            <dd>{job.attempts.length}</dd>
          </dl>
          {job.attempts.map((attempt) => (
            <p key={attempt.number} className="mt-2 text-xs">
              {attempt.number} · {formatInstant(attempt.startedAt)} ·{' '}
              {formatInstant(attempt.finishedAt)} ·{' '}
              {attempt.outcome
                ? t(stateKeys[attempt.outcome === 'expired' ? 'failed' : attempt.outcome])
                : t('schedules.running')}{' '}
              {attempt.code}
            </p>
          ))}
          {job.result !== undefined && (
            <pre className="mt-3 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-3 text-xs">
              {JSON.stringify(job.result, null, 2)}
            </pre>
          )}
        </details>
      ))}
      {(cursor || query.data?.nextCursor) && (
        <div className="flex flex-wrap justify-end gap-2">
          {cursor && (
            <Button variant="outline" onClick={() => setCursor(undefined)}>
              {t('schedules.firstJobs')}
            </Button>
          )}
          {query.data?.nextCursor && (
            <Button variant="outline" onClick={() => setCursor(query.data!.nextCursor)}>
              {t('schedules.moreJobs')}
            </Button>
          )}
        </div>
      )}
      {showHealth && query.data?.health && <ExecutorStatus health={query.data.health} />}
    </div>
  )
}
