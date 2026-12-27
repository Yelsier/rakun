import { useTranslations } from '@/i18n'
import { useManagerUsers } from '@/state/users'
import { useManagerSpace } from './context'

export const OwnershipLabel = ({ document }: { document: { owner?: unknown } }) => {
  const t = useTranslations()
  const space = useManagerSpace()
  const { usersById } = useManagerUsers()
  const owner = document.owner as { type?: string; id?: string } | undefined
  if (owner?.type === 'tenant') {
    return (
      <span className="break-words">
        {space?.data.spaces.find((item) => item.id === owner.id)?.name || t('spaces.organization')}
      </span>
    )
  }
  const user = owner?.id ? usersById.get(owner.id) : undefined
  return <span className="break-words">{user?.name || user?.user || t('common.unknownUser')}</span>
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
    </div>
  )
}
