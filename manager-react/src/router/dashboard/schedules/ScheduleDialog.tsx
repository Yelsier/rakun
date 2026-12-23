'use client'

import { useId, useState, type FormEvent, type ReactNode } from 'react'
import type { ManagerOperationInput } from '@rakun-kit/core/manager'
import { toast } from 'sonner'
import { useManagerMutation } from '@/client/react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useTranslations } from '@/i18n'
import { getActionErrorMessage } from '@/helpers/get-action-error-message'
import { localDateTime } from './shared'
import { backupScheduleTrigger, type BackupFrequency } from './backupScheduleTrigger'

type SaveInput = ManagerOperationInput<'manager.schedules.save'>
type Props = {
  trigger: ReactNode
  onSaved?: () => void
} & ({ kind: 'content'; target: NonNullable<SaveInput['target']> } | { kind: 'backup' })

// The caller owns the resource. The form only asks when to act on it.
export function ScheduleDialog(props: Props) {
  const t = useTranslations()
  const prefix = useId()
  const [open, setOpen] = useState(false)
  const [action, setAction] = useState<'publish' | 'withdraw'>('publish')
  const [frequency, setFrequency] = useState<BackupFrequency>('once')
  const [error, setError] = useState('')
  const mutation = useManagerMutation('manager.schedules.save')
  const backup = props.kind === 'backup'
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (mutation.isPending) return
    setError('')
    const data = new FormData(event.currentTarget)
    const at = String(data.get('at') ?? '')
    const withdrawAt = String(data.get('withdrawAt') ?? '')
    try {
      if (
        !Number.isFinite(Date.parse(at)) ||
        Date.parse(at) <= Date.now() ||
        (withdrawAt &&
          (!Number.isFinite(Date.parse(withdrawAt)) || Date.parse(withdrawAt) <= Date.parse(at)))
      ) {
        setError(t('schedules.dateError'))
        return
      }
      await mutation.mutateAsync({
        action: backup ? 'backup' : action,
        target: props.kind === 'content' ? props.target : undefined,
        trigger: backup
          ? backupScheduleTrigger(at, frequency, String(data.get('cron') ?? '').trim())
          : { at: new Date(at).toISOString() },
        timezone,
        withdrawAt:
          !backup && action === 'publish' && withdrawAt
            ? new Date(withdrawAt).toISOString()
            : undefined,
      })
      toast.success(t('schedules.saved'))
      setOpen(false)
      props.onSaved?.()
    } catch (cause) {
      setError(getActionErrorMessage(cause, t('schedules.saveError')))
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (mutation.isPending) return
        setOpen(value)
        setError('')
        if (value) {
          setAction('publish')
          setFrequency('once')
        }
      }}
    >
      <DialogTrigger asChild>{props.trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {backup ? t('schedules.scheduleBackup') : t('schedules.scheduleContent')}
          </DialogTitle>
          <DialogDescription>
            {backup ? t('schedules.backupHint') : t('schedules.contentHint')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {!backup && (
            <div className="space-y-2">
              <Label htmlFor={`${prefix}-action`}>{t('schedules.action')}</Label>
              <Select value={action} onValueChange={(value) => setAction(value as typeof action)}>
                <SelectTrigger id={`${prefix}-action`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="publish">{t('schedules.publish')}</SelectItem>
                  <SelectItem value="withdraw">{t('schedules.withdraw')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor={`${prefix}-at`}>
              {backup && frequency !== 'once'
                ? t('schedules.firstRun')
                : t('schedules.scheduledAt')}
            </Label>
            <Input
              id={`${prefix}-at`}
              name="at"
              type="datetime-local"
              min={localDateTime(new Date().toISOString())}
              required
              aria-describedby={`${prefix}-timezone`}
            />
            <p id={`${prefix}-timezone`} className="text-sm text-muted-foreground">
              {t('schedules.localTimezone', { timezone })}
            </p>
          </div>
          {backup ? (
            <div className="space-y-2">
              <Label htmlFor={`${prefix}-frequency`}>{t('schedules.repeat')}</Label>
              <Select
                value={frequency}
                onValueChange={(value) => setFrequency(value as BackupFrequency)}
              >
                <SelectTrigger id={`${prefix}-frequency`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="once">{t('schedules.once')}</SelectItem>
                  <SelectItem value="daily">{t('schedules.daily')}</SelectItem>
                  <SelectItem value="weekly">{t('schedules.weekly')}</SelectItem>
                  <SelectItem value="custom">{t('schedules.customRecurrence')}</SelectItem>
                </SelectContent>
              </Select>
              {frequency === 'custom' && (
                <div className="space-y-2 pt-2">
                  <Label htmlFor={`${prefix}-cron`}>{t('schedules.cron')}</Label>
                  <Input id={`${prefix}-cron`} name="cron" required />
                </div>
              )}
            </div>
          ) : action === 'publish' ? (
            <div className="space-y-2">
              <Label htmlFor={`${prefix}-withdrawAt`}>{t('schedules.optionalWithdrawal')}</Label>
              <Input id={`${prefix}-withdrawAt`} name="withdrawAt" type="datetime-local" />
            </div>
          ) : null}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => setOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={mutation.isPending} disabled={mutation.isPending}>
              {t('schedules.schedule')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
