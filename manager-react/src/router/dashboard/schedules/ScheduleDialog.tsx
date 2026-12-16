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
import { type Schedule, localDateTime } from './shared'

type SaveInput = ManagerOperationInput<'manager.schedules.save'>
export type ScheduleTarget = NonNullable<SaveInput['target']>
const split = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)

export function ScheduleDialog({
  schedule,
  target,
  timezone = 'UTC',
  trigger,
  onSaved,
}: {
  schedule?: Schedule
  target?: ScheduleTarget
  timezone?: string
  trigger: ReactNode
  onSaved?: () => void
}) {
  const t = useTranslations()
  const prefix = useId()
  const [open, setOpen] = useState(false)
  const mutation = useManagerMutation('manager.schedules.save')
  const initialTarget = schedule?.target ?? target
  const [action, setAction] = useState<SaveInput['action']>(
    schedule?.type === 'rakun.backup.create'
      ? 'backup'
      : schedule?.type === 'rakun.content.withdraw'
        ? 'withdraw'
        : 'publish'
  )
  const [recurring, setRecurring] = useState(Boolean(schedule && 'cron' in schedule.trigger))
  const [error, setError] = useState('')
  const [windowed, setWindowed] = useState(schedule?.timing.mode === 'window')
  const [withdraw, setWithdraw] = useState(false)
  const field = (
    name: string,
    label: string,
    options: {
      value?: string
      type?: string
      required?: boolean
      readOnly?: boolean
      min?: number
      max?: number
    } = {}
  ) => (
    <div className="space-y-2">
      <Label htmlFor={`${prefix}-${name}`}>{label}</Label>
      <Input
        id={`${prefix}-${name}`}
        name={name}
        defaultValue={options.value ?? ''}
        type={options.type ?? 'text'}
        required={options.required}
        readOnly={options.readOnly}
        min={options.min}
        max={options.max}
      />
    </div>
  )
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (mutation.isPending) return
    setError('')
    const data = new FormData(event.currentTarget)
    const text = (name: string) => String(data.get(name) ?? '').trim()
    const instant = (name: string) => (text(name) ? new Date(text(name)).toISOString() : undefined)
    try {
      await mutation.mutateAsync({
        id: schedule?.id,
        revision: schedule?.revision,
        action,
        target:
          action === 'backup'
            ? undefined
            : {
                contentType: text('contentType'),
                documentId: text('documentId'),
                routeKey: text('routeKey') || undefined,
                languageCodes: split(text('languages')).length
                  ? split(text('languages'))
                  : undefined,
              },
        contentTypes:
          action === 'backup' && text('contentTypes') ? split(text('contentTypes')) : undefined,
        trigger: recurring
          ? { cron: text('cron'), startAt: instant('startAt'), endAt: instant('endAt') }
          : { at: instant('at')! },
        timezone: text('timezone'),
        overlap: text('overlap') as 'wait' | 'skip',
        timing: windowed
          ? { mode: 'window', durationMs: Number(text('duration')) * 60_000 }
          : { mode: 'from' },
        withdrawAt:
          withdraw && !recurring && action === 'publish' && !schedule
            ? instant('withdrawAt')
            : undefined,
      })
      toast.success(t('schedules.saved'))
      setOpen(false)
      onSaved?.()
    } catch (cause) {
      setError(getActionErrorMessage(cause, t('schedules.saveError')))
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!mutation.isPending) {
          setOpen(value)
          setError('')
        }
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{schedule ? t('schedules.edit') : t('schedules.create')}</DialogTitle>
          <DialogDescription>{t('schedules.savedContentHint')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor={`${prefix}-action`}>{t('schedules.action')}</Label>
            <Select
              value={action}
              disabled={!!schedule}
              onValueChange={(value) => setAction(value as SaveInput['action'])}
            >
              <SelectTrigger id={`${prefix}-action`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="publish">{t('schedules.publish')}</SelectItem>
                <SelectItem value="withdraw">{t('schedules.withdraw')}</SelectItem>
                {!target && <SelectItem value="backup">{t('schedules.backup')}</SelectItem>}
              </SelectContent>
            </Select>
          </div>
          {action === 'backup' ? (
            <>
              {field('contentTypes', t('schedules.contentTypes'), {
                value: schedule?.contentTypes?.join(', '),
              })}
              <p className="text-sm text-muted-foreground">{t('schedules.persistentHint')}</p>
            </>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {field('contentType', t('schedules.contentType'), {
                value: initialTarget?.contentType,
                required: true,
                readOnly: !!target,
              })}
              {field('documentId', t('schedules.documentId'), {
                value: initialTarget?.documentId,
                required: true,
                readOnly: !!target,
              })}
              {field('routeKey', t('schedules.routeKey'), { value: initialTarget?.routeKey })}
              {field('languages', t('schedules.languages'), {
                value: initialTarget?.languageCodes?.join(', '),
              })}
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor={`${prefix}-recurrence`}>{t('schedules.trigger')}</Label>
            <Select
              value={recurring ? 'cron' : 'once'}
              onValueChange={(value) => setRecurring(value === 'cron')}
            >
              <SelectTrigger id={`${prefix}-recurrence`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="once">{t('schedules.once')}</SelectItem>
                <SelectItem value="cron">{t('schedules.recurring')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {recurring ? (
            <>
              {field('cron', t('schedules.cron'), {
                value: schedule && 'cron' in schedule.trigger ? schedule.trigger.cron : '',
                required: true,
              })}
              <div className="grid gap-4 sm:grid-cols-2">
                {field('startAt', t('schedules.startAt'), {
                  type: 'datetime-local',
                  value:
                    schedule && 'cron' in schedule.trigger && schedule.trigger.startAt
                      ? localDateTime(schedule.trigger.startAt)
                      : '',
                })}
                {field('endAt', t('schedules.endAt'), {
                  type: 'datetime-local',
                  value:
                    schedule && 'cron' in schedule.trigger && schedule.trigger.endAt
                      ? localDateTime(schedule.trigger.endAt)
                      : '',
                })}
              </div>
            </>
          ) : (
            field('at', t('schedules.scheduledAt'), {
              type: 'datetime-local',
              required: true,
              value: schedule && 'at' in schedule.trigger ? localDateTime(schedule.trigger.at) : '',
            })
          )}
          {field('timezone', t('schedules.timezone'), {
            value: schedule?.timezone ?? timezone,
            required: true,
          })}
          <p className="text-sm text-muted-foreground">
            {t('schedules.timezoneHint', {
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            })}
          </p>
          <div className="space-y-2">
            <Label htmlFor={`${prefix}-timing`}>{t('schedules.timing')}</Label>
            <Select
              value={windowed ? 'window' : 'from'}
              onValueChange={(value) => setWindowed(value === 'window')}
            >
              <SelectTrigger id={`${prefix}-timing`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="from">{t('schedules.from')}</SelectItem>
                <SelectItem value="window">{t('schedules.window')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {windowed &&
            field('duration', t('schedules.duration'), {
              type: 'number',
              required: true,
              min: 1,
              max: 525600,
              value: String(
                schedule?.timing.mode === 'window' ? schedule.timing.durationMs / 60_000 : 60
              ),
            })}
          <div className="space-y-2">
            <Label htmlFor={`${prefix}-overlap`}>{t('schedules.overlap')}</Label>
            <Select name="overlap" defaultValue={schedule?.overlap ?? 'wait'}>
              <SelectTrigger id={`${prefix}-overlap`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="wait">{t('schedules.wait')}</SelectItem>
                <SelectItem value="skip">{t('schedules.skip')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {!schedule && action === 'publish' && !recurring && (
            <>
              <Label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={withdraw}
                  onChange={(event) => setWithdraw(event.target.checked)}
                />
                {t('schedules.publicationWindow')}
              </Label>
              {withdraw &&
                field('withdrawAt', t('schedules.withdrawAt'), {
                  type: 'datetime-local',
                  required: true,
                })}
            </>
          )}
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
              {t('common.save')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
