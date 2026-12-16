import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { cn } from '@/lib/utils'
import { dayKey, monthDays, actionKey, stateKeys, type Job, type Schedule } from './shared'

export type CalendarEntry = {
  id: string
  at: string
  type: string
  state: Job['state'] | Schedule['state'] | 'forecast'
  schedule?: Schedule
  job?: Job
}
export function ScheduleCalendar({
  month,
  entries,
  onSelect,
}: {
  month: string
  entries: CalendarEntry[]
  onSelect: (entry: CalendarEntry) => void
}) {
  const t = useTranslations()
  const days = useMemo(() => monthDays(month), [month])
  const today = dayKey(new Date())
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[42rem] table-fixed border-collapse">
        <caption className="sr-only">{t('schedules.calendar')}</caption>
        <thead>
          <tr>
            {days.slice(0, 7).map((day) => (
              <th
                key={dayKey(day)}
                scope="col"
                className="border-b bg-muted/20 px-3 py-2 text-start text-[11px] font-medium uppercase tracking-wide text-muted-foreground"
              >
                {new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(day)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: 6 }, (_, week) => (
            <tr key={week} className="last:[&>td]:border-b-0">
              {days.slice(week * 7, week * 7 + 7).map((day) => {
                const key = dayKey(day)
                const items = entries.filter((entry) => dayKey(entry.at) === key)
                return (
                  <td
                    key={key}
                    className={cn(
                      'h-24 border-b border-r p-1.5 align-top last:border-r-0 lg:h-28',
                      !key.startsWith(month) && 'bg-muted/20 text-muted-foreground'
                    )}
                  >
                    <time
                      dateTime={key}
                      className={cn(
                        'mb-1 inline-flex size-6 items-center justify-center rounded-full text-xs font-medium tabular-nums',
                        key === today && 'bg-primary text-primary-foreground'
                      )}
                      aria-current={key === today ? 'date' : undefined}
                    >
                      {day.getDate()}
                    </time>
                    <div className="flex max-h-40 flex-col gap-1 overflow-y-auto">
                      {items.map((entry) => (
                        <Button
                          key={entry.id}
                          size="sm"
                          variant="ghost"
                          className={cn(
                            'h-auto min-h-8 w-full justify-start whitespace-normal rounded-sm border bg-muted/30 px-1.5 py-1 text-start text-xs',
                            entry.state === 'forecast' && 'border-dashed',
                            entry.state === 'failed' && 'manager-status manager-status-error'
                          )}
                          onClick={() => onSelect(entry)}
                        >
                          <span className="min-w-0 break-words">
                            <time dateTime={entry.at} className="tabular-nums">
                              {new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(
                                new Date(entry.at)
                              )}
                            </time>{' '}
                            {actionKey(entry.type) ? t(actionKey(entry.type)!) : entry.type}
                            <span
                              className={cn(
                                'block text-[11px] font-normal text-muted-foreground',
                                entry.state === 'failed' && 'text-[var(--status-error-foreground)]'
                              )}
                            >
                              {t(stateKeys[entry.state])}
                            </span>
                          </span>
                        </Button>
                      ))}
                    </div>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
