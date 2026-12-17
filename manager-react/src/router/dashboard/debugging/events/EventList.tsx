import { useState } from 'react'
import type { ManagerOperationInput, ManagerOperationOutput } from '@rakun-kit/core/manager'
import { useManagerQuery } from '@/client/react'
import { PageState } from '@/components/page-state'
import { DetailsButton } from '@/components/details-button'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ManagerLink } from '@/link'
import { useTranslations } from '@/i18n'
import { useSession } from '@/state/session'
import { formatInstant } from '../../schedules/shared'
import { Executions } from './Executions'

type Event = ManagerOperationOutput<'manager.events.list'>['items'][number]
export function EventList({ input }: { input: ManagerOperationInput<'manager.events.list'> }) {
  const t = useTranslations()
  const { hasPermissions } = useSession()
  const [cursor, setCursor] = useState<ManagerOperationInput<'manager.events.list'>['cursor']>()
  const [selected, setSelected] = useState<Event | null>(null)
  const query = useManagerQuery({
    name: 'manager.events.list',
    input: { ...input, cursor },
    refetchInterval: 10_000,
  })
  return (
    <>
      {query.isLoading && <PageState variant="loading">{t('common.loading')}</PageState>}
      {query.isError && (
        <PageState
          variant="error"
          actions={
            <Button variant="outline" onClick={() => void query.refetch()}>
              {t('schedules.refresh')}
            </Button>
          }
        >
          {t('events.loadError')}
        </PageState>
      )}
      {query.data?.enabled === false && (
        <PageState variant="empty">{t('events.disabled')}</PageState>
      )}
      {query.data?.enabled && !query.data.items.length && (
        <PageState variant="empty">{t('events.empty')}</PageState>
      )}
      {!!query.data?.items.length && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('events.occurredAt')}</TableHead>
              <TableHead>{t('events.type')}</TableHead>
              <TableHead>{t('schedules.resource')}</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">{t('schedules.details')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.data.items.map((event) => (
              <TableRow key={event.id}>
                <TableCell>{formatInstant(event.occurredAt)}</TableCell>
                <TableCell className="max-w-72 break-words">{event.type}</TableCell>
                <TableCell className="max-w-60 break-all">
                  {event.resource ? `${event.resource.type}: ${event.resource.id ?? ''}` : '—'}
                </TableCell>
                <TableCell>
                  <DetailsButton
                    label={t('schedules.details')}
                    onClick={() => setSelected(event)}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {(cursor || query.data?.nextCursor) && (
        <div className="flex flex-wrap justify-end gap-2">
          {cursor && (
            <Button variant="outline" onClick={() => setCursor(undefined)}>
              {t('events.firstPage')}
            </Button>
          )}
          {query.data?.nextCursor && (
            <Button variant="outline" onClick={() => setCursor(query.data!.nextCursor)}>
              {t('events.nextPage')}
            </Button>
          )}
        </div>
      )}
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelected(null)
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{selected?.type}</DialogTitle>
            <DialogDescription className="break-all">{selected?.id}</DialogDescription>
          </DialogHeader>
          {selected && (
            <>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <dt>{t('events.occurredAt')}</dt>
                <dd>{formatInstant(selected.occurredAt)}</dd>
                <dt>{t('events.version')}</dt>
                <dd>{selected.version}</dd>
                <dt>{t('events.actor')}</dt>
                <dd className="min-w-0 break-all">
                  {selected.actor ? `${selected.actor.type}: ${selected.actor.id ?? ''}` : '—'}
                </dd>
                <dt>{t('events.correlationId')}</dt>
                <dd className="min-w-0 break-all">{selected.correlationId ?? '—'}</dd>
                <dt>{t('events.causationId')}</dt>
                <dd className="min-w-0 break-all">{selected.causationId ?? '—'}</dd>
              </dl>
              {selected.correlationId && (
                <Button asChild size="sm" variant="outline">
                  <ManagerLink
                    href={`/debugging/logs?correlationId=${encodeURIComponent(selected.correlationId)}`}
                  >
                    {t('schedules.audit')}
                  </ManagerLink>
                </Button>
              )}
              <h2 className="text-sm font-semibold">{t('events.deliveries')}</h2>
              {hasPermissions(['system.jobs.read']) ? (
                <Executions key={selected.id} input={{ eventId: selected.id }} />
              ) : (
                <p className="text-sm text-muted-foreground">{t('events.jobsPermission')}</p>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
