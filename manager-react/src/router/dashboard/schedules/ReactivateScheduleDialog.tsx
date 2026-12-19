import { useId, useState, type FormEvent } from 'react'
import { RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslations } from '@/i18n'
import { localDateTime, type Schedule } from './shared'

export function ReactivateScheduleDialog({
  schedule,
  pending,
  onReactivate,
}: {
  schedule: Schedule
  pending: boolean
  onReactivate: (at?: string) => Promise<boolean>
}) {
  const t = useTranslations()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState(false)
  const once = 'at' in schedule.trigger
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending) return
    const value = new FormData(event.currentTarget).get('at')
    const at = value ? new Date(String(value)) : undefined
    if (once && (!at || !Number.isFinite(at.getTime()) || at <= new Date())) {
      setError(true)
      return
    }
    setError(false)
    if (await onReactivate(at?.toISOString())) setOpen(false)
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!pending) {
          setOpen(value)
          setError(false)
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" disabled={pending}>
          <RotateCcw />
          {t('schedules.reactivate')}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('schedules.reactivate')}</DialogTitle>
          <DialogDescription>
            {once ? t('schedules.reactivateOnceHint') : t('schedules.reactivateCronHint')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {once && (
            <div className="space-y-2">
              <Label htmlFor={id}>{t('schedules.scheduledAt')}</Label>
              <Input
                id={id}
                name="at"
                type="datetime-local"
                required
                min={localDateTime(new Date().toISOString())}
                defaultValue={
                  'at' in schedule.trigger && new Date(schedule.trigger.at) > new Date()
                    ? localDateTime(schedule.trigger.at)
                    : ''
                }
              />
              <p className="text-sm text-muted-foreground">
                {t('schedules.localTimezone', {
                  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                })}
              </p>
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {t('schedules.dateError')}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={pending} disabled={pending}>
              {t('schedules.reactivate')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
