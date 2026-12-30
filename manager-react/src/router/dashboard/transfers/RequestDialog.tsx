import { useState } from 'react'
import { ArrowRightLeft, LoaderCircle } from 'lucide-react'
import { SpaceQueryState, useSpaceMutation } from '@/spaces/ui'
import { useManagerSpace } from '@/spaces/context'
import { useManagerUsers } from '@/state/users'
import { useContentOptions } from '@/hooks/use-content-options'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useTranslations } from '@/i18n'
import { RecordPicker } from './RecordPicker'
import { useTransferLabels } from './shared'

const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')
const validId = (value: string) => /^[a-f\d]{24}$/i.test(value)

export function RequestDialog({
  contentType: initialType,
  documentId: initialDocument,
  types,
  capabilities,
  onClose,
  onRequested,
}: {
  contentType?: string
  documentId?: string
  types: string[]
  capabilities: { isPending: boolean; isError: boolean; refetch: () => unknown }
  onClose: () => void
  onRequested: (id: string) => void
}) {
  const t = useTranslations()
  const space = useManagerSpace()
  const { typeLabel, spaceLabel } = useTransferLabels()
  const users = useManagerUsers()
  const request = useSpaceMutation('manager.transfers.request')
  const [contentType, setType] = useState(initialType ?? '')
  const [documentId, setDocument] = useState(initialDocument ?? '')
  const [recipientId, setRecipient] = useState('')
  const [recipientType, setRecipientType] = useState<'user' | 'tenant'>('user')
  const [destination, setDestination] = useState<'same' | 'personal' | 'tenant'>('same')
  const [destinationTenant, setDestinationTenant] = useState('')
  // Keep the request identity when retrying the same form after a network failure.
  const [identity, setIdentity] = useState(newId)
  const change = (update: () => void) => {
    update()
    setIdentity(newId())
    request.reset()
  }
  const metadata = space?.contentTypes.find((type) => type.name === contentType)
  const documents = useContentOptions(
    types.includes(contentType)
      ? {
          name: contentType,
          listFields:
            contentType === 'Media' || contentType === 'MediaFolder'
              ? ['name']
              : metadata?.listFields,
          thumbnailField: metadata?.thumbnailField,
        }
      : undefined
  )
  const needsUser =
    destination === 'personal' || (destination === 'same' && recipientType === 'user')
  const canSubmit =
    types.includes(contentType) &&
    validId(documentId) &&
    (destination !== 'tenant' ||
      (validId(destinationTenant) && destinationTenant !== space?.tenantId)) &&
    (!needsUser || validId(recipientId))

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !request.isPending) onClose()
      }}
    >
      <DialogContent size="wide" className="flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>{t('transfers.new')}</DialogTitle>
          <DialogDescription>{t('transfers.requestWarning')}</DialogDescription>
        </DialogHeader>
        <SpaceQueryState query={capabilities} />
        {!capabilities.isPending && !capabilities.isError && types.length === 0 && (
          <p className="text-sm text-muted-foreground">{t('transfers.noRequestPermission')}</p>
        )}
        {types.length > 0 && (
          <form
            className="flex min-h-0 flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              if (!canSubmit || request.isPending) return
              void request
                .mutateAsync({
                  id: identity,
                  contentType,
                  documentId: documentId.trim(),
                  ...(destination === 'same'
                    ? {}
                    : {
                        destinationTenantId:
                          destination === 'tenant' ? destinationTenant.trim() : null,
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
            <div className="min-h-0 space-y-6 overflow-y-auto">
              <fieldset disabled={request.isPending} className="min-w-0 space-y-4">
                <legend className="mb-3 text-sm font-medium">{t('transfers.content')}</legend>
                <p className="text-sm text-muted-foreground">
                  {t('transfers.sourceSpace')}: {spaceLabel(space?.tenantId)}
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="transfer-type">{t('transfers.contentType')}</Label>
                    <Select
                      value={contentType}
                      onValueChange={(value) =>
                        change(() => {
                          setType(value)
                          setDocument('')
                        })
                      }
                    >
                      <SelectTrigger id="transfer-type" className="w-full">
                        <SelectValue placeholder={t('transfers.chooseType')} />
                      </SelectTrigger>
                      <SelectContent>
                        {types.map((name) => (
                          <SelectItem key={name} value={name}>
                            {typeLabel(name)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {contentType && (
                    <RecordPicker
                      id="transfer-document"
                      label={t('transfers.content')}
                      options={documents.options}
                      value={documentId}
                      onChange={(value) => change(() => setDocument(value))}
                      loading={documents.isPending}
                      error={documents.isError}
                      onRetry={() => void documents.refetch()}
                    />
                  )}
                </div>
              </fieldset>
              <fieldset disabled={request.isPending} className="min-w-0 space-y-4 border-t pt-4">
                <legend className="text-sm font-medium">{t('transfers.destination')}</legend>
                <div className="space-y-2">
                  <Label htmlFor="transfer-destination">{t('transfers.operation')}</Label>
                  <Select
                    value={destination}
                    onValueChange={(value) =>
                      change(() => {
                        setDestination(value as typeof destination)
                        setDestinationTenant('')
                        setRecipient('')
                      })
                    }
                  >
                    <SelectTrigger id="transfer-destination" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="same">{t('transfers.sameSpace')}</SelectItem>
                      {space?.tenantId && (
                        <SelectItem value="personal">
                          {t('transfers.personalDestination')}
                        </SelectItem>
                      )}
                      {space?.data.enabled && (
                        <SelectItem value="tenant">{t('transfers.tenantDestination')}</SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                  <p className="text-sm text-muted-foreground">
                    {t(destination === 'same' ? 'transfers.sameSpaceHint' : 'transfers.moveHint')}
                  </p>
                </div>
                {destination === 'tenant' && (
                  <RecordPicker
                    id="transfer-organization"
                    label={t('transfers.destinationOrganization')}
                    options={
                      space?.data.spaces
                        .filter((item) => item.id !== space.tenantId)
                        .map((item) => ({ value: item.id, label: item.name })) ?? []
                    }
                    value={destinationTenant}
                    onChange={(value) => change(() => setDestinationTenant(value))}
                  />
                )}
                {destination === 'tenant' &&
                  destinationTenant &&
                  destinationTenant === space?.tenantId && (
                    <p role="alert" className="text-sm text-destructive">
                      {t('transfers.sameDestination')}
                    </p>
                  )}
                {destination === 'same' && space?.tenantId && (
                  <div className="space-y-2">
                    <Label htmlFor="transfer-recipient-type">{t('transfers.recipient')}</Label>
                    <Select
                      value={recipientType}
                      onValueChange={(value) =>
                        change(() => {
                          setRecipientType(value as typeof recipientType)
                          setRecipient('')
                        })
                      }
                    >
                      <SelectTrigger id="transfer-recipient-type" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="user">{t('transfers.user')}</SelectItem>
                        <SelectItem value="tenant">{t('transfers.currentTenant')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {needsUser && (
                  <RecordPicker
                    id="transfer-recipient"
                    label={t('transfers.recipient')}
                    options={users.users.map((user) => ({
                      value: user._id,
                      label: user.name?.trim() ? `${user.name} (${user.user})` : user.user,
                    }))}
                    value={recipientId}
                    onChange={(value) => change(() => setRecipient(value))}
                    loading={users.isLoading}
                    error={users.isError}
                    onRetry={() => void users.refetch()}
                  />
                )}
                <p className="text-sm text-muted-foreground">{t('transfers.recipientHint')}</p>
              </fieldset>
              {request.isError && (
                <p role="alert" className="text-sm text-destructive">
                  {t('spaces.actionError')}
                </p>
              )}
            </div>
            <DialogFooter className="shrink-0">
              <Button
                type="button"
                variant="outline"
                disabled={request.isPending}
                onClick={onClose}
              >
                {t('common.cancel')}
              </Button>
              <Button disabled={request.isPending || !canSubmit} type="submit">
                {request.isPending ? <LoaderCircle className="animate-spin" /> : <ArrowRightLeft />}
                {t('transfers.request')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
