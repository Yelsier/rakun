import { CalendarClock } from 'lucide-react'
import { useManagerQuery } from '@/client/react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { useSession } from '@/state/session'
import { ScheduleDialog } from '../../schedules/ScheduleDialog'

export function BackupScheduling() {
  const t = useTranslations()
  const { hasPermissions } = useSession()
  const enabled = hasPermissions([
    'content.Backup.readAny',
    'content.Backup.updateAny',
    'system.schedules.read',
    'system.schedules.manage',
  ])
  const now = new Date()
  const query = useManagerQuery({
    name: 'manager.schedules.list',
    enabled,
    input: {
      from: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(),
      to: new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString(),
      type: 'rakun.backup.create',
    },
  })
  if (!enabled || !query.data?.enabled) return null
  return (
    <ScheduleDialog
      kind="backup"
      trigger={
        <Button size="sm" variant="outline">
          <CalendarClock />
          {t('schedules.scheduleBackup')}
        </Button>
      }
      onSaved={() => {
        void query.refetch()
      }}
    />
  )
}
