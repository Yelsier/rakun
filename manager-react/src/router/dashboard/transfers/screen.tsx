import { useState } from 'react'
import { ArrowRightLeft, ChevronLeft, ChevronRight } from 'lucide-react'
import { useManagerQuery } from '@/client/react'
import { SpaceQueryState } from '@/spaces/ui'
import { ManagerPage, PageHeader } from '@/components/manager-page'
import { PageState } from '@/components/page-state'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { DetailsButton } from '@/components/details-button'
import { useTranslations, useManagerI18n } from '@/i18n'
import { RequestDialog } from './RequestDialog'
import { ProposalDetails } from './ProposalDetails'
import {
  TransferDirection,
  TransferOwner,
  TransferStatus,
  TransferSpaces,
  useTransferLabels,
} from './shared'

export const ManagerTransfersScreen = ({
  contentType,
  documentId,
}: {
  contentType?: string
  documentId?: string
}) => {
  const t = useTranslations()
  const { locale } = useManagerI18n()
  const { typeLabel } = useTransferLabels()
  const [requestOpen, setRequestOpen] = useState(Boolean(contentType && documentId))
  const [selected, setSelected] = useState<string>()
  const [before, setBefore] = useState<string>()
  const capabilities = useManagerQuery({ name: 'manager.transfers.capabilities', input: undefined })
  const query = useManagerQuery({
    name: 'manager.transfers.list',
    input: { before, limit: 30 },
    refetchInterval: 10_000,
  })
  const canRequest = Boolean(capabilities.data?.types.length)
  return (
    <ManagerPage>
      <PageHeader
        title={t('transfers.title')}
        description={t('transfers.description')}
        actions={
          canRequest && (
            <Button onClick={() => setRequestOpen(true)}>
              <ArrowRightLeft />
              {t('transfers.new')}
            </Button>
          )
        }
      />
      <SpaceQueryState query={capabilities} />
      <SpaceQueryState query={query} />
      {!query.isPending && !query.isError && query.data?.items.length === 0 && (
        <PageState variant="empty" title={t('transfers.emptyTitle')}>
          {t(before ? 'transfers.emptyPage' : 'transfers.emptyDescription')}
        </PageState>
      )}
      {query.data && query.data.items.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('transfers.content')}</TableHead>
              <TableHead>{t('transfers.sourceOwner')}</TableHead>
              <TableHead>{t('transfers.recipient')}</TableHead>
              <TableHead>{t('transfers.status')}</TableHead>
              <TableHead>{t('transfers.createdAt')}</TableHead>
              <TableHead className="w-10">
                <span className="sr-only">{t('transfers.preview')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.data.items.map((proposal) => (
              <TableRow key={proposal.id}>
                <TableCell>
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <p className="font-medium">{typeLabel(proposal.contentType)}</p>
                    <TransferDirection proposal={proposal} />
                  </div>
                  <TransferSpaces proposal={proposal} />
                  <p className="mt-1 font-mono text-xs text-muted-foreground">
                    {proposal.familyId}
                  </p>
                </TableCell>
                <TableCell>
                  <TransferOwner owner={proposal.sourceOwner} />
                </TableCell>
                <TableCell>
                  <TransferOwner owner={proposal.recipient} />
                </TableCell>
                <TableCell>
                  <TransferStatus status={proposal.status} />
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  <time dateTime={proposal.createdAt}>
                    {new Date(proposal.createdAt).toLocaleDateString(locale)}
                  </time>
                </TableCell>
                <TableCell>
                  <DetailsButton
                    label={t('transfers.preview')}
                    onClick={() => setSelected(proposal.id)}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {(before || query.data?.nextCursor) && (
        <nav className="flex flex-wrap justify-end gap-2" aria-label={t('transfers.tracking')}>
          {before && (
            <Button
              variant="outline"
              disabled={query.isFetching}
              onClick={() => setBefore(undefined)}
            >
              <ChevronLeft />
              {t('transfers.firstPage')}
            </Button>
          )}
          {query.data?.nextCursor && (
            <Button
              variant="outline"
              disabled={query.isFetching}
              onClick={() => setBefore(query.data?.nextCursor)}
            >
              {t('transfers.nextPage')}
              <ChevronRight />
            </Button>
          )}
        </nav>
      )}
      {requestOpen && (
        <RequestDialog
          contentType={contentType}
          documentId={documentId}
          types={capabilities.data?.types ?? []}
          capabilities={capabilities}
          onClose={() => setRequestOpen(false)}
          onRequested={(id) => {
            setRequestOpen(false)
            setSelected(id)
            setBefore(undefined)
          }}
        />
      )}
      {selected && (
        <ProposalDetails key={selected} id={selected} onClose={() => setSelected(undefined)} />
      )}
    </ManagerPage>
  )
}
