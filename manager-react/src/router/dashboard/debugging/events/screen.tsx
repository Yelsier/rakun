'use client'

import { useState, type FormEvent } from 'react'
import { ManagerPage, PageHeader } from '@/components/manager-page'
import { FilterActions } from '@/components/filter-actions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import UnauthorizedMessage from '@/components/unauthorized'
import { useTranslations } from '@/i18n'
import { useSession } from '@/state/session'
import { EventList } from './EventList'
import { Executions } from './Executions'

const empty = { type: '', correlationId: '', resourceType: '', resourceId: '', from: '', to: '' }
export function ManagerEventsScreen({
  correlationId = '',
  jobId,
}: {
  correlationId?: string
  jobId?: string
}) {
  const t = useTranslations()
  const { hasPermissions } = useSession()
  const canReadEvents = hasPermissions(['system.eventLog.read'])
  const canReadJobs = hasPermissions(['system.jobs.read'])
  const [view, setView] = useState(jobId || !canReadEvents ? 'jobs' : 'events')
  const [filters, setFilters] = useState({ ...empty, correlationId })
  const [selectedJobId, setSelectedJobId] = useState(jobId)
  const [error, setError] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const value = (name: string) => String(data.get(name) ?? '').trim()
    const next = Object.fromEntries(
      Object.keys(empty).map((key) => [key, value(key)])
    ) as typeof empty
    if (next.from && next.to && next.from > next.to) {
      setError(true)
      return
    }
    setError(false)
    setFilters(next)
  }
  if (!canReadEvents && !canReadJobs)
    return (
      <UnauthorizedMessage
        anyPermission
        neededPermission={['system.eventLog.read', 'system.jobs.read']}
      />
    )
  const input = {
    type: filters.type || undefined,
    correlationId: filters.correlationId || undefined,
    resource: filters.resourceType
      ? { type: filters.resourceType, id: filters.resourceId || undefined }
      : undefined,
    from: filters.from ? new Date(filters.from).toISOString() : undefined,
    to: filters.to ? new Date(filters.to).toISOString() : undefined,
  }
  return (
    <ManagerPage>
      <PageHeader
        title={t('events.title')}
        description={t('events.description')}
        actions={
          <Button variant="outline" onClick={() => setRefresh((value) => value + 1)}>
            {t('schedules.refresh')}
          </Button>
        }
      />
      <ToggleGroup
        type="single"
        variant="outline"
        value={view}
        onValueChange={(value) => {
          if (value) setView(value)
        }}
        aria-label={t('events.view')}
      >
        {canReadEvents && (
          <ToggleGroupItem value="events" className="px-2 sm:px-3">
            {t('events.domain')}
          </ToggleGroupItem>
        )}
        {canReadJobs && (
          <ToggleGroupItem value="jobs" className="px-2 sm:px-3">
            {t('events.executions')}
          </ToggleGroupItem>
        )}
      </ToggleGroup>
      <form
        onSubmit={apply}
        onReset={() => {
          setFilters(empty)
          setSelectedJobId(undefined)
          setError(false)
        }}
        className="space-y-4 rounded-lg border p-4"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(
            [
              ['type', t('events.type')],
              ['correlationId', t('events.correlationId')],
              ['resourceType', t('schedules.contentType')],
              ['resourceId', t('schedules.documentId')],
              ['from', t('schedules.rangeFrom')],
              ['to', t('schedules.rangeTo')],
            ] as const
          ).map(([name, label]) => (
            <div key={name} className="space-y-2">
              <Label htmlFor={`events-${name}`}>{label}</Label>
              <Input
                key={filters[name]}
                id={`events-${name}`}
                name={name}
                defaultValue={filters[name]}
                type={name === 'from' || name === 'to' ? 'datetime-local' : 'text'}
              />
            </div>
          ))}
        </div>
        {selectedJobId && (
          <p className="break-all text-sm">
            {t('schedules.job')}: {selectedJobId}
          </p>
        )}
        <FilterActions error={error ? t('events.rangeError') : undefined} />
      </form>
      {view === 'events' && canReadEvents ? (
        <EventList key={`${JSON.stringify(input)}:${refresh}`} input={input} />
      ) : (
        canReadJobs && (
          <Executions
            key={`${JSON.stringify(input)}:${selectedJobId}:${refresh}`}
            input={{ ...input, id: selectedJobId }}
            showHealth
          />
        )
      )}
    </ManagerPage>
  )
}
