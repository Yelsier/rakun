import { useManagerQuery } from '@/client/react'
import { UserAvatar } from '@/components/user-avatar'
import { ManagerLink } from '@/link'
import { useManagerNavigation } from '@/state/navigation'
import { useTranslations } from '@/i18n'
import { useManagerUsers } from '@/state/users'
import { useManagerSpace } from './context'

export const OwnershipLabel = ({
  document,
  withAvatar = false,
}: {
  document: { owner?: unknown }
  withAvatar?: boolean
}) => {
  const t = useTranslations()
  const space = useManagerSpace()
  const { usersById } = useManagerUsers()
  const owner = document.owner as { type?: string; id?: string } | undefined
  const user = owner?.type !== 'tenant' && owner?.id ? usersById.get(owner.id) : undefined
  const name =
    owner?.type === 'tenant'
      ? space?.data.spaces.find((item) => item.id === owner.id)?.name || t('spaces.organization')
      : user?.name?.trim() || user?.user || t('common.unknownUser')

  if (!withAvatar) return <span className="break-words">{name}</span>

  return (
    <span className="ml-2 flex items-center gap-2">
      <UserAvatar
        name={name}
        avatar={user?.avatar}
        className="size-6"
        fallbackClassName="text-xs"
      />
      <span>{name}</span>
    </span>
  )
}

const TransferLink = ({ document }: { document: Record<string, unknown> }) => {
  const t = useTranslations()
  const navigation = useManagerNavigation()
  const capabilities = useManagerQuery({ name: 'manager.transfers.capabilities', input: undefined })
  if (!capabilities.data?.types.includes(String(document._type))) return null
  const path = `/transfers?${new URLSearchParams({ contentType: String(document._type), documentId: String(document._id) })}`
  return (
    <ManagerLink className="underline" href={navigation.hrefPath?.(path) ?? path}>
      {t('transfers.title')}
    </ManagerLink>
  )
}

export const OwnershipDetails = ({ document }: { document?: Record<string, unknown> }) => {
  const t = useTranslations()
  const { usersById } = useManagerUsers()
  if (!document?.owner) return null
  const author = usersById.get(String(document.createdBy))
  return (
    <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
      <span>
        {t('spaces.owner')}: <OwnershipLabel document={document} />
      </span>
      <span>
        {t('spaces.author')}: {author?.name || author?.user || t('common.unknownUser')}
      </span>
      {document._id && document._type ? <TransferLink document={document} /> : null}
    </div>
  )
}
