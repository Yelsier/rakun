'use client'

import { useMemo, useState, type FormEvent } from 'react'
import {
  CalendarClock,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  Globe2,
  List,
  Plus,
  RefreshCw,
} from 'lucide-react'
import { toast } from 'sonner'
import type { ManagerOperationInput } from '@rakun-kit/core/manager'
import { useManagerMutation, useManagerQuery } from '@/client/react'
import { ManagerPage, PageHeader } from '@/components/manager-page'
import { PageState } from '@/components/page-state'
import UnauthorizedMessage from '@/components/unauthorized'
import { confirm } from '@/components/confirm'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ScheduleFilters } from './Filters'
import { ExecutorStatus } from './ExecutorStatus'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useSession } from '@/state/session'
import { useTranslations } from '@/i18n'
import { getActionErrorMessage } from '@/helpers/get-action-error-message'
import { ScheduleCalendar, type CalendarEntry } from './Calendar'
import { ScheduleDetails } from './Details'
import { ScheduleDialog } from './ScheduleDialog'
import { actionKey, dayKey, formatInstant, monthDays, stateKeys } from './shared'

type JobCursor = ManagerOperationInput<'manager.jobs.list'>['cursor']
const initialMonth = dayKey(new Date()).slice(0, 7)
const rangeFor = (month: string) => {
  const days = monthDays(month)
  return { from: dayKey(days[0]), to: dayKey(days[41]) }
}
export function ManagerSchedulesScreen({
  jobId,
  resourceType,
  resourceId,
}: {
  jobId?: string
  resourceType?: string
  resourceId?: string
}) {
  const t = useTranslations()
  const { hasPermissions } = useSession()
  const canRead = hasPermissions(['system.schedules.read'])
  const canReadJobs = hasPermissions(['system.jobs.read'])
  const canManage = hasPermissions(['system.schedules.manage'])
  const [month, setMonth] = useState(initialMonth)
  const [view, setView] = useState(jobId ? 'agenda' : 'calendar')
  const [filters, setFilters] = useState({
    resourceType: resourceType ?? '',
    resourceId: resourceId ?? '',
    type: '',
    ...rangeFor(initialMonth),
  })
  const [filtersOpen, setFiltersOpen] = useState(Boolean(resourceType || resourceId))
  const [scheduleState, setScheduleState] = useState('all')
  const [jobState, setJobState] = useState('all')
  const [cursor, setCursor] = useState<string>()
  const [jobCursor, setJobCursor] = useState<JobCursor>()
  const [selected, setSelected] = useState<CalendarEntry | null>(null)
  const [filterError, setFilterError] = useState(false)
  const resource = filters.resourceType
    ? { type: filters.resourceType, id: filters.resourceId || undefined }
    : undefined
  const from = new Date(`${filters.from}T00:00:00`).toISOString()
  const to = new Date(`${filters.to}T23:59:59.999`).toISOString()
  const definitions = useManagerQuery({
    name: 'manager.schedules.list',
    enabled: canRead,
    refetchInterval: 30_000,
    input: {
      from,
      to,
      resource,
      type: filters.type || undefined,
      afterId: cursor,
      states: scheduleState === 'all' ? undefined : [scheduleState as 'active'],
    },
  })
  const jobs = useManagerQuery({
    name: 'manager.jobs.list',
    enabled: canReadJobs,
    refetchInterval: 10_000,
    input: {
      from,
      to,
      resource,
      type: filters.type || undefined,
      cursor: jobCursor,
      id: jobId,
      states: jobState === 'all' ? undefined : [jobState as 'pending'],
    },
  })
  const changeSchedule = useManagerMutation('manager.schedules.change')
  const changeJob = useManagerMutation('manager.jobs.change')
  const reload = () => {
    if (canRead) void definitions.refetch()
    if (canReadJobs) void jobs.refetch()
  }
  const entries = useMemo(() => {
    const schedules = new Map((definitions.data?.items ?? []).map((item) => [item.id, item]))
    const actual: CalendarEntry[] = (jobs.data?.items ?? []).map((job) => ({
      id: job.id,
      at: job.scheduledAt,
      type: job.type,
      state: job.state,
      job,
      schedule: job.scheduleId ? schedules.get(job.scheduleId) : undefined,
    }))
    const ids = new Set(actual.map((entry) => entry.id))
    const forecasts: CalendarEntry[] = (definitions.data?.occurrences ?? [])
      .filter((item) => !ids.has(item.id))
      .map((item) => ({
        id: item.id,
        at: item.scheduledAt,
        type: schedules.get(item.scheduleId)!.type,
        state: 'forecast',
        schedule: schedules.get(item.scheduleId)!,
      }))
    return [...actual, ...forecasts].sort(
      (a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)
    )
  }, [definitions.data, jobs.data])
  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const text = (key: string) => String(data.get(key) ?? '').trim()
    const duration = Date.parse(text('to')) - Date.parse(text('from'))
    if (!Number.isFinite(duration) || duration < 0 || duration > 92 * 86_400_000) {
      setFilterError(true)
      return
    }
    setFilterError(false)
    setFilters({
      from: text('from'),
      to: text('to'),
      resourceType: text('resourceType'),
      resourceId: text('resourceId'),
      type: text('type'),
    })
    setCursor(undefined)
    setJobCursor(undefined)
  }
  const navigateMonth = (delta: number) => {
    const [year, value] = month.split('-').map(Number)
    const next = dayKey(new Date(year, value - 1 + delta, 1)).slice(0, 7)
    setMonth(next)
    setFilters((current) => ({ ...current, ...rangeFor(next) }))
    setCursor(undefined)
    setJobCursor(undefined)
  }
  const jobAction = async (id: string, action: 'cancel' | 'retry') => {
    if (
      !(await confirm.yes({
        title: action === 'cancel' ? t('schedules.cancelJob') : t('schedules.retry'),
        description: t('schedules.jobActionHint'),
        variant: action === 'cancel' ? 'destructive' : 'default',
      }))
    )
      return
    try {
      await changeJob.mutateAsync({ id, action })
      setSelected(null)
      reload()
      toast.success(t('schedules.changed'))
    } catch (error) {
      toast.error(getActionErrorMessage(error, t('schedules.actionError')))
    }
  }
  const scheduleAction = async (
    id: string,
    revision: number,
    action: 'pause' | 'resume' | 'cancel'
  ) => {
    if (
      action === 'cancel' &&
      !(await confirm.yes({
        title: t('schedules.cancelSchedule'),
        description: t('schedules.cancelHint'),
        variant: 'destructive',
      }))
    )
      return
    try {
      await changeSchedule.mutateAsync({ id, revision, action })
      reload()
      toast.success(t('schedules.changed'))
    } catch (error) {
      toast.error(getActionErrorMessage(error, t('schedules.actionError')))
    }
  }
  if (!canRead && !canReadJobs)
    return (
      <UnauthorizedMessage
        anyPermission
        neededPermission={['system.schedules.read', 'system.jobs.read']}
      />
    )
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const monthRange = rangeFor(month)
  const filterCount = [
    filters.resourceType,
    filters.resourceId,
    filters.type,
    scheduleState !== 'all',
    jobState !== 'all',
    filters.from !== monthRange.from || filters.to !== monthRange.to,
  ].filter(Boolean).length
  const schedulingDisabled = canRead && definitions.data?.enabled === false
  const setStateFilter = (set: (value: string) => void, value: string) => {
    set(value)
    setCursor(undefined)
    setJobCursor(undefined)
  }
  return (
    <ManagerPage>
      <PageHeader
        title={t('schedules.title')}
        description={t('schedules.description')}
        actions={
          <>
            <Button variant="outline" aria-label={t('schedules.refresh')} onClick={reload}>
              <RefreshCw />
            </Button>
            {canManage && definitions.data?.enabled && (
              <ScheduleDialog
                timezone={definitions.data.timezone}
                trigger={
                  <Button>
                    <Plus />
                    {t('schedules.create')}
                  </Button>
                }
                onSaved={reload}
              />
            )}
          </>
        }
      />
      <Collapsible open={filtersOpen} onOpenChange={setFiltersOpen} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            <Button
              size="icon"
              variant="ghost"
              aria-label={t('schedules.previousMonth')}
              onClick={() => navigateMonth(-1)}
            >
              <ChevronLeft />
            </Button>
            <h2 className="min-w-36 text-center text-base font-semibold capitalize tabular-nums">
              {new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(
                new Date(`${month}-01T12:00:00`)
              )}
            </h2>
            <Button
              size="icon"
              variant="ghost"
              aria-label={t('schedules.nextMonth')}
              onClick={() => navigateMonth(1)}
            >
              <ChevronRight />
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ToggleGroup
              type="single"
              variant="outline"
              value={view}
              onValueChange={(value) => {
                if (value) setView(value)
              }}
              aria-label={t('schedules.view')}
            >
              <ToggleGroupItem
                value="calendar"
                aria-label={t('schedules.calendar')}
                className="px-3"
              >
                <CalendarDays />
                {t('schedules.calendarView')}
              </ToggleGroupItem>
              <ToggleGroupItem value="agenda" aria-label={t('schedules.agenda')} className="px-3">
                <List />
                {t('schedules.agendaView')}
              </ToggleGroupItem>
            </ToggleGroup>
            <CollapsibleTrigger asChild>
              <Button variant={filtersOpen || filterCount ? 'secondary' : 'outline'}>
                <Filter />
                <span className="sr-only sm:not-sr-only">{t('schedules.filters')}</span>
                {filterCount > 0 && (
                  <Badge variant="outline" className="px-1.5 py-0 text-[11px]">
                    {filterCount}
                  </Badge>
                )}
                <ChevronDown className={filtersOpen ? 'rotate-180' : ''} />
              </Button>
            </CollapsibleTrigger>
          </div>
        </div>
        <CollapsibleContent>
          <ScheduleFilters
            filters={filters}
            scheduleState={scheduleState}
            jobState={jobState}
            canRead={canRead}
            canReadJobs={canReadJobs}
            error={filterError}
            onSubmit={applyFilters}
            onScheduleStateChange={(value) => setStateFilter(setScheduleState, value)}
            onJobStateChange={(value) => setStateFilter(setJobState, value)}
          />
        </CollapsibleContent>
      </Collapsible>
      {jobId && (
        <p className="break-all text-sm">
          {t('schedules.job')}: {jobId}
        </p>
      )}
      {((canRead && definitions.isLoading) || (canReadJobs && jobs.isLoading)) && (
        <PageState variant="loading">{t('common.loading')}</PageState>
      )}
      {((canRead && definitions.isError) || (canReadJobs && jobs.isError)) && (
        <PageState
          variant="error"
          actions={
            <Button variant="outline" onClick={reload}>
              {t('schedules.refresh')}
            </Button>
          }
        >
          {t('schedules.loadError')}
        </PageState>
      )}
      {(definitions.data?.forecastTruncated ||
        definitions.data?.nextCursor ||
        jobs.data?.nextCursor ||
        cursor ||
        jobCursor) && <PageState variant="empty">{t('schedules.partial')}</PageState>}
      {view === 'calendar' && schedulingDisabled ? (
        <PageState
          variant="empty"
          className="flex min-h-64 items-center justify-center bg-muted/10 py-12"
        >
          <div className="flex max-w-md flex-col items-center gap-3 text-center">
            <span className="flex size-11 items-center justify-center rounded-full bg-muted">
              <CalendarClock aria-hidden="true" className="size-5" />
            </span>
            <h2 className="text-sm font-semibold text-foreground">
              {t('schedules.disabledTitle')}
            </h2>
            <p className="text-sm leading-relaxed">{t('schedules.disabled')}</p>
          </div>
        </PageState>
      ) : view === 'calendar' ? (
        <ScheduleCalendar month={month} entries={entries} onSelect={setSelected} />
      ) : (
        <div className="space-y-2">
          {entries.map((entry) => (
            <Button
              key={entry.id}
              variant="outline"
              className="h-auto w-full flex-wrap justify-start gap-3 whitespace-normal py-3 text-start"
              onClick={() => setSelected(entry)}
            >
              <time dateTime={entry.at}>{formatInstant(entry.at)}</time>
              <span>{actionKey(entry.type) ? t(actionKey(entry.type)!) : entry.type}</span>
              <Badge variant="outline">{t(stateKeys[entry.state])}</Badge>
              <span className="break-all text-xs text-muted-foreground">
                {(entry.job?.resource ?? entry.schedule?.resource)?.id}
              </span>
            </Button>
          ))}
        </div>
      )}
      {!(view === 'calendar' && schedulingDisabled) &&
        entries.length === 0 &&
        !definitions.isLoading &&
        !jobs.isLoading &&
        !definitions.isError &&
        !jobs.isError && <PageState variant="empty">{t('schedules.empty')}</PageState>}
      {canReadJobs && (jobCursor || jobs.data?.nextCursor) && (
        <div className="flex flex-wrap justify-end gap-2">
          {jobCursor && (
            <Button variant="outline" onClick={() => setJobCursor(undefined)}>
              {t('schedules.firstJobs')}
            </Button>
          )}
          {jobs.data?.nextCursor && (
            <Button variant="outline" onClick={() => setJobCursor(jobs.data!.nextCursor)}>
              {t('schedules.moreJobs')}
            </Button>
          )}
        </div>
      )}
      {canRead && (definitions.data?.items.length || cursor || definitions.data?.nextCursor) ? (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold">{t('schedules.definitions')}</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('schedules.action')}</TableHead>
                <TableHead>{t('schedules.resource')}</TableHead>
                <TableHead>{t('schedules.trigger')}</TableHead>
                <TableHead>{t('schedules.scheduleState')}</TableHead>
                <TableHead>{t('schedules.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {definitions.data?.items.map((schedule) => (
                <TableRow key={schedule.id}>
                  <TableCell className="max-w-60 break-words">
                    {actionKey(schedule.type) ? t(actionKey(schedule.type)!) : schedule.type}
                  </TableCell>
                  <TableCell className="max-w-60 break-all">
                    {schedule.resource
                      ? `${schedule.resource.type}: ${schedule.resource.id ?? ''}`
                      : '—'}
                  </TableCell>
                  <TableCell>
                    {'at' in schedule.trigger
                      ? formatInstant(schedule.trigger.at, schedule.timezone)
                      : schedule.trigger.cron}
                    <span className="block text-xs text-muted-foreground">{schedule.timezone}</span>
                  </TableCell>
                  <TableCell>{t(stateKeys[schedule.state])}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setSelected({
                            id: schedule.id,
                            at:
                              schedule.nextAt ??
                              ('at' in schedule.trigger ? schedule.trigger.at : schedule.createdAt),
                            type: schedule.type,
                            state: schedule.state,
                            schedule,
                          })
                        }
                      >
                        {t('schedules.details')}
                      </Button>
                      {canManage && schedule.manageable && schedule.state !== 'cancelled' && (
                        <>
                          {schedule.editable && (
                            <ScheduleDialog
                              schedule={schedule}
                              trigger={
                                <Button size="sm" variant="outline">
                                  {t('schedules.edit')}
                                </Button>
                              }
                              onSaved={reload}
                            />
                          )}
                          {'cron' in schedule.trigger && schedule.state === 'active' && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={changeSchedule.isPending}
                              onClick={() =>
                                void scheduleAction(schedule.id, schedule.revision, 'pause')
                              }
                            >
                              {t('schedules.pause')}
                            </Button>
                          )}
                          {schedule.state === 'paused' && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={changeSchedule.isPending}
                              onClick={() =>
                                void scheduleAction(schedule.id, schedule.revision, 'resume')
                              }
                            >
                              {t('schedules.resume')}
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={changeSchedule.isPending}
                            onClick={() =>
                              void scheduleAction(schedule.id, schedule.revision, 'cancel')
                            }
                          >
                            {t('schedules.cancelSchedule')}
                          </Button>
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {(cursor || definitions.data?.nextCursor) && (
            <div className="flex flex-wrap justify-end gap-2">
              {cursor && (
                <Button variant="outline" onClick={() => setCursor(undefined)}>
                  {t('schedules.firstSchedules')}
                </Button>
              )}
              {definitions.data?.nextCursor && (
                <Button variant="outline" onClick={() => setCursor(definitions.data!.nextCursor)}>
                  {t('schedules.moreSchedules')}
                </Button>
              )}
            </div>
          )}
        </section>
      ) : null}
      <div
        className="flex items-center gap-2 text-xs text-muted-foreground"
        title={t('schedules.calendarHint', { timezone })}
      >
        <Globe2 aria-hidden="true" className="size-3.5" />
        <span>{timezone}</span>
        <span className="sr-only">{t('schedules.calendarHint', { timezone })}</span>
      </div>
      {jobs.data?.health && <ExecutorStatus health={jobs.data.health} />}
      <ScheduleDetails
        entry={selected}
        onClose={() => setSelected(null)}
        onJobAction={(id, action) => void jobAction(id, action)}
      />
    </ManagerPage>
  )
}
