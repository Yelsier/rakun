import type { ManagerOperationOutput } from '@/client/operations'
import { Badge } from '@/components/ui/badge'
import { useTranslations, type ManagerMessageKey } from '@/i18n'
import { useManagerSpace } from '@/spaces/context'
import { useSession } from '@/state/session'
import { useManagerUsers } from '@/state/users'
import { OwnershipLabel } from '@/spaces/ownership'

export type Proposal = ManagerOperationOutput<'manager.transfers.request'>
const statusKeys: Record<Proposal['status'], ManagerMessageKey> = {
  pending: 'transfers.pending',
  accepted: 'transfers.accepted',
  invalidated: 'transfers.invalidated',
  cancelled: 'transfers.cancelled',
  declined: 'transfers.declined',
}
export function TransferStatus({ status }: { status: Proposal['status'] }) {
  const t = useTranslations()
  return (
    <Badge variant="outline" className="whitespace-normal">
      {t(statusKeys[status])}
    </Badge>
  )
}

export function TransferOwner({ owner }: { owner: Proposal['recipient'] }) {
  const t = useTranslations()
  const space = useManagerSpace()
  const { usersById } = useManagerUsers()
  const known =
    owner.type === 'user'
      ? usersById.has(owner.id)
      : space?.data.spaces.some((item) => item.id === owner.id)
  return known ? (
    <OwnershipLabel document={{ owner }} />
  ) : (
    <span className="inline-flex flex-col gap-1">
      <span>{t(owner.type === 'tenant' ? 'spaces.organization' : 'transfers.user')}</span>
      <span className="font-mono text-xs text-muted-foreground">{owner.id}</span>
    </span>
  )
}

export function TransferDirection({ proposal }: { proposal: Proposal }) {
  const t = useTranslations()
  const { user, tenantId } = useSession()
  const sent = proposal.requestedBy === user._id && proposal.tenantId === tenantId
  return (
    <span className="text-xs text-muted-foreground">
      {t(sent ? 'transfers.sent' : 'transfers.incoming')}
    </span>
  )
}
export function useTransferLabels() {
  const t = useTranslations()
  const space = useManagerSpace()
  return {
    typeLabel: (name: string) => {
      const type = space?.contentTypes.find((type) => type.name === name)
      return type?.menu ? t(type.menu.title) : name
    },
    spaceLabel: (id?: string | null) =>
      id
        ? (space?.data.spaces.find((item) => item.id === id)?.name ?? t('spaces.organization'))
        : t('spaces.personal'),
  }
}
export function TransferSpaces({ proposal }: { proposal: Proposal }) {
  const t = useTranslations()
  const { spaceLabel } = useTransferLabels()
  return (
    <p className="text-xs text-muted-foreground">
      {proposal.manifest !== undefined
        ? t('transfers.spaceChange', {
            source: spaceLabel(proposal.tenantId),
            destination: spaceLabel(proposal.destinationTenantId),
          })
        : t('transfers.ownerChange')}
    </p>
  )
}
