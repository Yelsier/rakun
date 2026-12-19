import type { ManagerOperationInput } from '@rakun-kit/core/manager'

export type BackupFrequency = 'once' | 'daily' | 'weekly' | 'custom'

/** Local wall-clock presets run in the browser's IANA zone, including after DST. */
export function backupScheduleTrigger(
  localAt: string,
  frequency: BackupFrequency,
  cron: string
): ManagerOperationInput<'manager.schedules.save'>['trigger'] {
  const at = new Date(localAt)
  if (frequency === 'once') return { at: at.toISOString() }
  return {
    cron:
      frequency === 'custom'
        ? cron
        : `${at.getMinutes()} ${at.getHours()} * * ${frequency === 'weekly' ? at.getDay() : '*'}`,
    startAt: at.toISOString(),
  }
}
