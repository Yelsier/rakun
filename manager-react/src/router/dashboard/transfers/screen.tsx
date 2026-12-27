import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { useManagerQuery } from '@/client/react'
import { useSpaceMutation, SpaceQueryState } from '@/spaces/ui'
import { useManagerSpace } from '@/spaces/context'
import { ManagerPage, PageHeader } from '@/components/manager-page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { DetailsButton } from '@/components/details-button'
import { confirm } from '@/components/confirm'
import { useTranslations, type ManagerMessageKey } from '@/i18n'
import type { ManagerOperationOutput } from '@/client/operations'

type Proposal = ManagerOperationOutput<'manager.transfers.request'>
const statusKeys: Record<Proposal['status'], ManagerMessageKey> = {
  pending: 'transfers.pending',
  accepted: 'transfers.accepted',
  invalidated: 'transfers.invalidated',
  cancelled: 'transfers.cancelled',
  declined: 'transfers.declined',
}
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')

const ProposalDetails = ({ id }: { id: string }) => {
  const t = useTranslations()
  const query = useManagerQuery({
    name: 'manager.transfers.get',
    input: { id },
    refetchInterval: 10_000,
  })
  const accept = useSpaceMutation('manager.transfers.accept')
  const cancel = useSpaceMutation('manager.transfers.cancel')
  const decline = useSpaceMutation('manager.transfers.decline')
  const details = query.data
  const busy = accept.isPending || cancel.isPending || decline.isPending
  return (
    <section className="min-w-0 space-y-4 rounded-lg border p-4">
      <h2 className="manager-section-title">{t('transfers.preview')}</h2>
      <SpaceQueryState query={query} />
      {details && (
        <>
          <p className="break-words text-sm">
            {details.proposal.contentType} · {t(statusKeys[details.proposal.status])}
          </p>
          <p className="text-sm text-muted-foreground">{t('transfers.previewWarning')}</p>
          {details.proposal.manifest && (
            <div className="space-y-2 text-sm">
              <p>{t('transfers.moveWarning')}</p>
              <h3 className="font-medium">{t('transfers.package')}</h3>
              {details.proposal.manifest.map((entry) => (
                <p className="break-all text-xs" key={`${entry.contentType}:${entry.sourceId}`}>
                  {t(entry.action === 'move' ? 'transfers.move' : 'transfers.copy')} ·{' '}
                  {entry.contentType}: {entry.sourceId}{' '}
                  <ArrowRight className="inline size-3" aria-hidden /> {entry.destinationId}
                </p>
              ))}
            </div>
          )}
          <p className="break-all text-xs text-muted-foreground">
            {t('transfers.version')}: {details.proposal.version}
          </p>
          {details.documents.map((document) => (
            <div key={String(document._id)} className="min-w-0 space-y-2">
              {document._type === 'Media' && typeof document.url === 'string' && (
                <a
                  className="text-sm underline"
                  href={document.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t('transfers.openFile')}
                </a>
              )}
              <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-3 text-xs">
                {JSON.stringify(document, null, 2)}
              </pre>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            {details.canAccept && (
              <Button
                disabled={busy}
                onClick={() =>
                  void confirm({
                    title: t('transfers.accept'),
                    description: t(
                      details.proposal.manifest
                        ? 'transfers.acceptMoveWarning'
                        : 'transfers.acceptWarning'
                    ),
                    confirmLabel: t('transfers.accept'),
                    onConfirm: async () => {
                      await accept.mutateAsync({ id, version: details.proposal.version })
                    },
                  })
                }
              >
                {t('transfers.accept')}
              </Button>
            )}
            {details.canDecline && (
              <Button
                variant="outline"
                disabled={busy}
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
            {details.canCancel && (
              <Button
                variant="outline"
                disabled={busy}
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
          </div>
        </>
      )}
    </section>
  )
}

const RequestForm = ({
  contentType: initialType,
  documentId: initialDocument,
  onRequested,
  types,
}: {
  contentType?: string
  documentId?: string
  onRequested: (id: string) => void
  types: string[]
}) => {
  const t = useTranslations()
  const space = useManagerSpace()
  const request = useSpaceMutation('manager.transfers.request')
  const [contentType, setType] = useState(initialType ?? '')
  const [documentId, setDocument] = useState(initialDocument ?? '')
  const [recipientId, setRecipient] = useState('')
  const [recipientType, setRecipientType] = useState<'user' | 'tenant'>('user')
  const [destination, setDestination] = useState<'same' | 'personal' | 'tenant'>('same')
  const [destinationTenant, setDestinationTenant] = useState('')
  // Retain the identity across network failures; a successful request gets a new identity.
  const [identity, setIdentity] = useState(newId)
  const available = types
  if (!available.length) return null
  const resetIdentity = () => setIdentity(newId())
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        void request
          .mutateAsync({
            id: identity,
            contentType,
            documentId: documentId.trim(),
            ...(destination === 'same'
              ? {}
              : {
                  destinationTenantId: destination === 'tenant' ? destinationTenant.trim() : null,
                }),
            recipient: {
              type:
                destination === 'same'
                  ? recipientType
                  : destination === 'tenant'
                    ? 'tenant'
                    : 'user',
              id:
                destination === 'tenant'
                  ? destinationTenant.trim()
                  : destination === 'same' && recipientType === 'tenant'
                    ? space!.tenantId!
                    : recipientId.trim(),
            },
          })
          .then((proposal) => {
            setIdentity(newId())
            onRequested(proposal.id)
          })
          .catch(() => undefined)
      }}
    >
      <h2 className="manager-section-title">{t('transfers.request')}</h2>
      <p className="text-sm text-muted-foreground">{t('transfers.requestWarning')}</p>
      {destination !== 'same' && (
        <p className="text-sm text-muted-foreground">{t('transfers.moveWarning')}</p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="transfer-destination">{t('transfers.destination')}</Label>
          <select
            id="transfer-destination"
            className="h-9 w-full rounded-md border bg-background px-3 text-sm"
            value={destination}
            onChange={(e) => {
              setDestination(e.target.value as typeof destination)
              setDestinationTenant('')
              setRecipient('')
              resetIdentity()
            }}
          >
            <option value="same">{t('transfers.sameSpace')}</option>
            <option value="personal">{t('transfers.personalDestination')}</option>
            {space?.data.enabled && (
              <option value="tenant">{t('transfers.tenantDestination')}</option>
            )}
          </select>
        </div>
        {destination === 'tenant' && (
          <div className="space-y-2">
            <Label htmlFor="transfer-destination-tenant">
              {t('transfers.destinationTenantId')}
            </Label>
            <Input
              id="transfer-destination-tenant"
              value={destinationTenant}
              pattern="[a-fA-F0-9]{24}"
              required
              onChange={(e) => {
                setDestinationTenant(e.target.value)
                resetIdentity()
              }}
            />
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="transfer-type">{t('transfers.contentType')}</Label>
          <select
            id="transfer-type"
            className="h-9 w-full rounded-md border bg-background px-3 text-sm"
            value={contentType}
            required
            onChange={(e) => {
              setType(e.target.value)
              setDocument('')
              resetIdentity()
            }}
          >
            <option value="">{t('transfers.chooseType')}</option>
            {available.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="transfer-document">{t('transfers.documentId')}</Label>
          <Input
            id="transfer-document"
            value={documentId}
            pattern="[a-fA-F0-9]{24}"
            required
            onChange={(e) => {
              setDocument(e.target.value)
              resetIdentity()
            }}
          />
        </div>
        {destination === 'same' && (
          <div className="space-y-2">
            <Label htmlFor="transfer-recipient-type">{t('transfers.recipient')}</Label>
            <select
              id="transfer-recipient-type"
              className="h-9 w-full rounded-md border bg-background px-3 text-sm"
              value={recipientType}
              onChange={(e) => {
                setRecipientType(e.target.value as 'user' | 'tenant')
                resetIdentity()
              }}
            >
              <option value="user">{t('transfers.user')}</option>
              {space?.tenantId && <option value="tenant">{t('transfers.currentTenant')}</option>}
            </select>
          </div>
        )}
        {(destination === 'personal' || (destination === 'same' && recipientType === 'user')) && (
          <div className="space-y-2">
            <Label htmlFor="transfer-recipient">{t('transfers.recipientId')}</Label>
            <Input
              id="transfer-recipient"
              value={recipientId}
              pattern="[a-fA-F0-9]{24}"
              required
              onChange={(e) => {
                setRecipient(e.target.value)
                resetIdentity()
              }}
            />
          </div>
        )}
      </div>
      <Button disabled={request.isPending || !available.includes(contentType)} type="submit">
        {t('transfers.request')}
      </Button>
    </form>
  )
}

export const ManagerTransfersScreen = ({
  contentType,
  documentId,
}: {
  contentType?: string
  documentId?: string
}) => {
  const t = useTranslations()
  const [selected, setSelected] = useState<string>()
  const [before, setBefore] = useState<string>()
  const capabilities = useManagerQuery({ name: 'manager.transfers.capabilities', input: undefined })
  const query = useManagerQuery({
    name: 'manager.transfers.list',
    input: { before, limit: 30 },
    refetchInterval: 10_000,
  })
  return (
    <ManagerPage className="min-w-0 space-y-8">
      <PageHeader title={t('transfers.title')} description={t('transfers.description')} />
      <SpaceQueryState query={capabilities} />
      {capabilities.data?.acceptance === false && (
        <p role="status" className="rounded-md border p-3 text-sm">
          {t('transfers.transactionsRequired')}
        </p>
      )}
      <RequestForm
        types={capabilities.data?.types ?? []}
        contentType={contentType}
        documentId={documentId}
        onRequested={(id) => {
          setSelected(id)
          setBefore(undefined)
        }}
      />
      <section className="space-y-3">
        <h2 className="manager-section-title">{t('transfers.tracking')}</h2>
        <SpaceQueryState query={query} empty={query.data?.items.length === 0} />
        {query.data?.items.map((proposal) => (
          <div
            key={proposal.id}
            className="flex items-center justify-between gap-3 rounded-lg border p-3"
          >
            <div className="min-w-0 text-sm">
              <strong>{proposal.contentType}</strong> · {t(statusKeys[proposal.status])}
              <p className="break-all text-xs text-muted-foreground">{proposal.familyId}</p>
              <p className="break-all text-xs">
                {t('transfers.recipient')}: {proposal.recipient.id}
              </p>
            </div>
            <DetailsButton
              label={t('transfers.preview')}
              onClick={() => setSelected(proposal.id)}
            />
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          {before && (
            <Button variant="outline" onClick={() => setBefore(undefined)}>
              {t('transfers.firstPage')}
            </Button>
          )}
          {query.data?.nextCursor && (
            <Button variant="outline" onClick={() => setBefore(query.data?.nextCursor)}>
              {t('transfers.nextPage')}
            </Button>
          )}
        </div>
      </section>
      {selected && <ProposalDetails key={selected} id={selected} />}
    </ManagerPage>
  )
}
