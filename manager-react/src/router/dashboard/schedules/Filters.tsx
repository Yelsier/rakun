import type { FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useTranslations } from '@/i18n'
import { stateKeys } from './shared'

type Filters = { resourceType: string; resourceId: string; type: string; from: string; to: string }

export function ScheduleFilters({
  filters,
  scheduleState,
  jobState,
  canRead,
  canReadJobs,
  error,
  onSubmit,
  onScheduleStateChange,
  onJobStateChange,
}: {
  filters: Filters
  scheduleState: string
  jobState: string
  canRead: boolean
  canReadJobs: boolean
  error: boolean
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onScheduleStateChange: (value: string) => void
  onJobStateChange: (value: string) => void
}) {
  const t = useTranslations()
  const field = (name: keyof Filters, label: string, type = 'text') => (
    <div className="min-w-0 space-y-2">
      <Label className="text-xs text-muted-foreground" htmlFor={`schedules-${name}`}>
        {label}
      </Label>
      <Input
        key={`${name}-${filters[name]}`}
        id={`schedules-${name}`}
        name={name}
        defaultValue={filters[name]}
        type={type}
        required={type === 'date'}
        list={name === 'type' ? 'schedule-actions' : undefined}
      />
    </div>
  )
  const stateSelect = (
    kind: 'schedule' | 'job',
    value: string,
    states: string[],
    change: (value: string) => void
  ) => (
    <div className="min-w-0 space-y-2">
      <Label className="text-xs text-muted-foreground" htmlFor={`schedules-state-${kind}`}>
        {kind === 'schedule' ? t('schedules.scheduleState') : t('schedules.jobState')}
      </Label>
      <Select value={value} onValueChange={change}>
        <SelectTrigger className="w-full" id={`schedules-state-${kind}`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t('schedules.all')}</SelectItem>
          {states.map((state) => (
            <SelectItem key={state} value={state}>
              {t(stateKeys[state as keyof typeof stateKeys])}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-lg border bg-muted/20 p-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {field('resourceType', t('schedules.contentType'))}
        {field('resourceId', t('schedules.documentId'))}
        <div className="sm:col-span-2">{field('type', t('schedules.action'))}</div>
        <datalist id="schedule-actions">
          <option value="rakun.content.publish" />
          <option value="rakun.content.withdraw" />
          <option value="rakun.backup.create" />
        </datalist>
        {field('from', t('schedules.rangeFrom'), 'date')}
        {field('to', t('schedules.rangeTo'), 'date')}
        {canRead &&
          stateSelect(
            'schedule',
            scheduleState,
            ['active', 'paused', 'completed', 'cancelled'],
            onScheduleStateChange
          )}
        {canReadJobs &&
          stateSelect(
            'job',
            jobState,
            ['pending', 'running', 'completed', 'failed', 'cancelled', 'skipped'],
            onJobStateChange
          )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {error && (
          <p role="alert" className="mr-auto text-sm text-[var(--status-error-foreground)]">
            {t('schedules.rangeError')}
          </p>
        )}
        <Button type="submit" size="sm">
          {t('schedules.apply')}
        </Button>
      </div>
    </form>
  )
}
