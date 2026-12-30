import { useManagerQuery } from '@/client/react'
import { SpaceQueryState, useSpaceMutation } from '@/spaces/ui'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import { confirm } from '@/components/confirm'
import { useTranslations, useManagerI18n } from '@/i18n'
import { TransferOwner, TransferStatus, TransferSpaces, useTransferLabels } from './shared'
import { ContentPreview } from './ContentPreview'
import { proposalQueryOptions } from './proposal-query'

export function ProposalDetails({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useTranslations()
  const { locale } = useManagerI18n()
  const { typeLabel, spaceLabel } = useTransferLabels()
  const query = useManagerQuery({
    name: 'manager.transfers.get',
    input: { id },
    ...proposalQueryOptions,
  })
  const accept = useSpaceMutation('manager.transfers.accept')
  const cancel = useSpaceMutation('manager.transfers.cancel')
  const decline = useSpaceMutation('manager.transfers.decline')
  const details = query.isError ? undefined : query.data
  const proposal = details?.proposal
  const busy = accept.isPending || cancel.isPending || decline.isPending
  const disabled = busy || query.isFetching
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent size="wide" className="flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>{t('transfers.preview')}</DialogTitle>
          <DialogDescription>{t('transfers.reviewHint')}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 space-y-4 overflow-y-auto">
          <SpaceQueryState query={query} />
          {details && proposal && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="manager-section-title">{typeLabel(proposal.contentType)}</h2>
                  <TransferSpaces proposal={proposal} />
                </div>
                <TransferStatus status={proposal.status} />
              </div>
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">{t('transfers.sourceOwner')}</dt>
                  <dd>
                    <TransferOwner owner={proposal.sourceOwner} />
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t('transfers.recipient')}</dt>
                  <dd>
                    <TransferOwner owner={proposal.recipient} />
                  </dd>
                </div>
                {proposal.destinationTenantId !== undefined && (
                  <>
                    <div>
                      <dt className="text-muted-foreground">{t('transfers.sourceSpace')}</dt>
                      <dd>{spaceLabel(proposal.tenantId)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{t('transfers.destination')}</dt>
                      <dd>{spaceLabel(proposal.destinationTenantId)}</dd>
                    </div>
                  </>
                )}
                <div>
                  <dt className="text-muted-foreground">{t('transfers.createdAt')}</dt>
                  <dd>
                    <time dateTime={proposal.createdAt}>
                      {new Date(proposal.createdAt).toLocaleString(locale)}
                    </time>
                  </dd>
                </div>
              </dl>
              <p role="status" className="text-sm text-muted-foreground">
                {t(
                  proposal.status === 'invalidated'
                    ? 'transfers.invalidatedHint'
                    : proposal.status !== 'pending'
                      ? 'transfers.closedHint'
                      : details.canDecline
                        ? 'transfers.previewWarning'
                        : 'transfers.waitingHint'
                )}
              </p>
              {proposal.status === 'pending' && details.canDecline && !details.canAccept && (
                <p
                  role="status"
                  className="manager-status manager-status-warning rounded-md border p-3 text-sm"
                >
                  {t('transfers.acceptanceUnavailable')}
                </p>
              )}
              {proposal.manifest && (
                <section className="min-w-0 space-y-3">
                  <h3 className="text-sm font-medium">{t('transfers.package')}</h3>
                  {proposal.status === 'pending' && (
                    <p className="text-sm text-muted-foreground">{t('transfers.moveHint')}</p>
                  )}
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('transfers.contentType')}</TableHead>
                        <TableHead>{t('transfers.operation')}</TableHead>
                        <TableHead>{t('transfers.documentId')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {proposal.manifest.map((entry) => (
                        <TableRow key={`${entry.contentType}:${entry.sourceId}`}>
                          <TableCell>{typeLabel(entry.contentType)}</TableCell>
                          <TableCell>
                            {t(entry.action === 'move' ? 'transfers.move' : 'transfers.copy')}
                          </TableCell>
                          <TableCell className="font-mono text-xs">{entry.sourceId}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </section>
              )}
              {details.documents.length > 0 && (
                <section className="min-w-0">
                  <h3 className="mb-2 text-sm font-medium">
                    {t('transfers.includedContent', { count: details.documents.length })}
                  </h3>
                  {details.documents.map((document) => (
                    <ContentPreview
                      key={String(document._id)}
                      document={document}
                      typeLabel={typeLabel(String(document._type ?? proposal.contentType))}
                    />
                  ))}
                </section>
              )}
              <details className="min-w-0 text-xs text-muted-foreground">
                <summary className="w-fit cursor-pointer rounded-sm focus-visible:outline-ring">
                  {t('transfers.technicalDetails')}
                </summary>
                <dl className="mt-2 space-y-2 break-all">
                  <div>
                    <dt>{t('transfers.recordId')}</dt>
                    <dd className="font-mono">{proposal.id}</dd>
                  </div>
                  <div>
                    <dt>{t('transfers.documentId')}</dt>
                    <dd className="font-mono">{proposal.familyId}</dd>
                  </div>
                  <div>
                    <dt>{t('transfers.version')}</dt>
                    <dd className="font-mono">{proposal.version}</dd>
                  </div>
                </dl>
                {proposal.manifest && (
                  <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-all">
                    {JSON.stringify(proposal.manifest, null, 2)}
                  </pre>
                )}
              </details>
            </>
          )}
        </div>
        <DialogFooter className="shrink-0">
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {t('common.close')}
          </Button>
          {details?.canCancel && (
            <Button
              variant="outline"
              disabled={disabled}
              onClick={() =>
                void confirm({
                  title: t('transfers.cancel'),
                  description: t('transfers.cancelWarning'),
                  confirmLabel: t('transfers.cancel'),
                  onConfirm: async () => {
                    await cancel.mutateAsync({ id })
                  },
                })
              }
            >
              {t('transfers.cancel')}
            </Button>
          )}
          {details?.canDecline && (
            <Button
              variant="outline"
              disabled={disabled}
              onClick={() =>
                void confirm({
                  title: t('transfers.decline'),
                  description: t('transfers.declineWarning'),
                  confirmLabel: t('transfers.decline'),
                  onConfirm: async () => {
                    await decline.mutateAsync({ id })
                  },
                })
              }
            >
              {t('transfers.decline')}
            </Button>
          )}
          {details?.canAccept && (
            <Button
              disabled={disabled}
              onClick={() =>
                void confirm({
                  title: t('transfers.accept'),
                  description: t(
                    proposal?.manifest ? 'transfers.acceptMoveWarning' : 'transfers.acceptWarning'
                  ),
                  confirmLabel: t('transfers.accept'),
                  variant: proposal?.manifest ? 'destructive' : 'default',
                  onConfirm: async () => {
                    await accept.mutateAsync({ id, version: details.proposal.version })
                  },
                })
              }
            >
              {t('transfers.accept')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
