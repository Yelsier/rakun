import type { ManagerOperationOutput } from '@rakun-kit/core/manager'

export type Schedule = ManagerOperationOutput<'manager.schedules.list'>['items'][number]
export type Job = ManagerOperationOutput<'manager.jobs.list'>['items'][number]
export const stateKeys = {
  active: 'schedules.active',
  paused: 'schedules.paused',
  completed: 'schedules.completed',
  cancelled: 'schedules.cancelled',
  pending: 'schedules.pending',
  running: 'schedules.running',
  failed: 'schedules.failed',
  skipped: 'schedules.skipped',
  forecast: 'schedules.forecast',
} as const
export const actionKeys = {
  'rakun.content.publish': 'schedules.publish',
  'rakun.content.withdraw': 'schedules.withdraw',
  'rakun.backup.create': 'schedules.backup',
} as const
export const actionKey = (type: string) => actionKeys[type as keyof typeof actionKeys]
export const localDateTime = (value: string) => {
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
export const formatInstant = (value?: string, timezone?: string) =>
  value
    ? new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: timezone,
      }).format(new Date(value))
    : '—'
export const dayKey = (value: string | Date) => {
  const date = new Date(value)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
export const monthDays = (month: string) => {
  const [year, index] = month.split('-').map(Number)
  const first = new Date(year, index - 1, 1)
  const start = new Date(first)
  start.setDate(1 - ((first.getDay() + 6) % 7))
  return Array.from(
    { length: 42 },
    (_, day) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + day)
  )
}
