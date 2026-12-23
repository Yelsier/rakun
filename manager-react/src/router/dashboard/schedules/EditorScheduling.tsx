import { ArrowDownRight, ArrowUpRight, CalendarClock, ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { useManagerMutation, useManagerQuery } from '@/client/react'
import { confirm } from '@/components/confirm'
import { DetailsButton } from '@/components/details-button'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { getActionErrorMessage } from '@/helpers/get-action-error-message'
import { ManagerLink } from '@/link'
import { useTranslations } from '@/i18n'
import { useSession } from '@/state/session'
import { useEditPageContext } from '../[contentType]/[edit]/_context/EditPageContext'
import { ScheduleDetails } from './Details'
import { ScheduleDialog } from './ScheduleDialog'
import { formatInstant, stateKeys, type Schedule } from './shared'

const scheduleDate = (schedule: Schedule) =>
  schedule.nextAt ?? ('at' in schedule.trigger ? schedule.trigger.at : schedule.trigger.startAt)

export function EditorScheduling({ disabled = false }: { disabled?: boolean }) {
  const t = useTranslations()
  const { hasPermissions } = useSession()
  const queryClient = useQueryClient()
  const {
    contentTypeName,
    contentTypeId,
    localeVariantRoute,
    languageCode,
    hasVisibility,
    isTrashed,
  } = useEditPageContext()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [range] = useState(() => {
    const from = new Date()
    return { from: from.toISOString(), to: new Date(from.getTime() + 86_400_000).toISOString() }
  })
  const enabled =
    !!contentTypeId && hasVisibility && !isTrashed && hasPermissions(['system.schedules.read'])
  const query = useManagerQuery({
    name: 'manager.schedules.list',
    enabled,
    input: {
      ...range,
      resource: { type: contentTypeName, id: contentTypeId },
      states: ['active', 'paused'],
    },
    refetchOnMount: 'always',
    refetchInterval: 30_000,
  })
  const changeSchedule = useManagerMutation('manager.schedules.change')
  const refresh = () =>
    queryClient.invalidateQueries({
      predicate: (query) => query.queryKey[1] === 'manager.schedules.list',
    })

  if (!enabled || query.data?.enabled === false || !contentTypeId) return null

  // Definitions are returned independently of the forecast range. Keep future
  // one-off dates and paused definitions, including those outside this month.
  const schedules = (query.data?.items ?? [])
    .filter(
      (item) => item.type === 'rakun.content.publish' || item.type === 'rakun.content.withdraw'
    )
    .sort((a, b) => (scheduleDate(a) ?? a.createdAt).localeCompare(scheduleDate(b) ?? b.createdAt))
  const selected = schedules.find((item) => item.id === selectedId)
  const nextSchedule = schedules.find((item) => item.state === 'active') ?? schedules[0]
  const nextDate = nextSchedule ? scheduleDate(nextSchedule) : undefined
  const summary = query.isError
    ? t('schedules.loadError')
    : query.isPending
      ? t('common.loading')
      : nextSchedule
        ? `${nextSchedule.type === 'rakun.content.publish' ? t('schedules.editorPublish') : t('schedules.editorWithdraw')} · ${formatInstant(nextDate, nextSchedule.timezone)} · ${t(stateKeys[nextSchedule.state])}`
        : t('schedules.editorEmpty')
  const pending = disabled || changeSchedule.isPending
  const cancelSchedule = async (id: string, revision: number) => {
    if (
      !(await confirm.yes({
        title: t('schedules.cancelSchedule'),
        description: t('schedules.cancelHint'),
        variant: 'destructive',
      }))
    )
      return
    try {
      await changeSchedule.mutateAsync({ id, revision, action: 'cancel' })
      setSelectedId(null)
      await refresh()
      toast.success(t('schedules.changed'))
    } catch (error) {
      toast.error(getActionErrorMessage(error, t('schedules.actionError')))
    }
  }

  return (
    <>
      <div className="inline-flex shrink-0 items-center" data-tour="content-edit-scheduling">
        {hasPermissions(['system.schedules.manage']) ? (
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
              <Button
                variant="outline"
                className="rounded-r-none max-sm:w-9 max-sm:px-0! max-[360px]:w-7"
                disabled={pending || query.isPending}
                aria-label={t('schedules.schedule')}
                title={t('schedules.schedule')}
              >
                <CalendarClock />
                <span className="max-sm:sr-only">{t('schedules.schedule')}</span>
              </Button>
            }
            onSaved={() => {
              void refresh()
            }}
          />
        ) : null}
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              className="-ml-px gap-1.5 rounded-l-none px-2! max-[360px]:gap-1 max-[360px]:px-1!"
              aria-label={`${t('schedules.editorTitle')} (${schedules.length}): ${summary}`}
              title={summary}
            >
              {nextSchedule ? (
                nextSchedule.type === 'rakun.content.publish' ? (
                  <ArrowUpRight className="max-xl:hidden" />
                ) : (
                  <ArrowDownRight className="max-xl:hidden" />
                )
              ) : null}
              {nextDate ? (
                <span className="hidden max-w-36 truncate xl:inline">
                  {formatInstant(nextDate, nextSchedule!.timezone)}
                </span>
              ) : null}
              <span aria-live="polite" className="text-xs tabular-nums">
                {query.isPending ? '…' : query.isError ? '!' : schedules.length}
                {query.data?.nextCursor ? '+' : ''}
              </span>
              <ChevronDown className="max-[360px]:hidden" />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="max-h-[70dvh] w-[28rem] max-w-[calc(100vw-2rem)] space-y-3 overflow-y-auto"
            aria-label={t('schedules.editorTitle')}
          >
            <p className="text-sm font-medium">{t('schedules.editorTitle')}</p>
            {!query.isPending &&
            !query.isError &&
            schedules.length === 0 &&
            !query.data?.nextCursor ? (
              <p className="text-sm text-muted-foreground">{t('schedules.editorEmpty')}</p>
            ) : null}
            {query.isPending ? (
              <p role="status" className="text-sm text-muted-foreground">
                {t('common.loading')}
              </p>
            ) : null}
            {query.isError ? (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-2 text-sm text-destructive"
              >
                <span>{t('schedules.loadError')}</span>
                <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
                  {t('common.retry')}
                </Button>
              </div>
            ) : null}
            {schedules.length > 0 ? (
              <ul className="space-y-2" aria-live="polite">
                {schedules.map((schedule) => {
                  const at = scheduleDate(schedule)
                  return (
                    <li key={schedule.id} className="flex min-w-0 items-center gap-3 py-1 text-sm">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">
                            {schedule.type === 'rakun.content.publish'
                              ? t('schedules.editorPublish')
                              : t('schedules.editorWithdraw')}
                          </span>
                          <Badge variant="outline">{t(stateKeys[schedule.state])}</Badge>
                        </div>
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          {at ? (
                            <time
                              dateTime={at}
                              className="whitespace-nowrap text-sm text-foreground"
                            >
                              {formatInstant(at, schedule.timezone)}
                            </time>
                          ) : null}
                          <span className="break-words">{schedule.timezone}</span>
                          {'cron' in schedule.trigger ? (
                            <span className="font-mono">{schedule.trigger.cron}</span>
                          ) : null}
                          {schedule.target?.languageCodes?.length ? (
                            <span className="break-words">
                              {schedule.target.languageCodes.join(', ')}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <DetailsButton
                        label={t('schedules.details')}
                        onClick={() => setSelectedId(schedule.id)}
                      />
                    </li>
                  )
                })}
              </ul>
            ) : null}
            {query.data?.nextCursor ? (
              <p className="text-xs text-muted-foreground">{t('schedules.editorPartial')}</p>
            ) : null}
            <Button asChild size="sm" variant="outline">
              <ManagerLink
                href={`/schedules?resourceType=${encodeURIComponent(contentTypeName)}&resourceId=${encodeURIComponent(contentTypeId)}`}
              >
                {t('schedules.editorViewAll')}
              </ManagerLink>
            </Button>
          </PopoverContent>
        </Popover>
      </div>
      <ScheduleDetails
        entry={
          selected
            ? {
                id: selected.id,
                at: scheduleDate(selected) ?? selected.createdAt,
                type: selected.type,
                state: selected.state,
                schedule: selected,
              }
            : null
        }
        onClose={() => setSelectedId(null)}
        onCancelSchedule={(id, revision) => {
          void cancelSchedule(id, revision)
        }}
        pending={pending}
      />
    </>
  )
}
