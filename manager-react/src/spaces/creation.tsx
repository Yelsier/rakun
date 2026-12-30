import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { EncodedContentType, Permission } from '@rakun-kit/core/client'
import { confirm } from '@/components/confirm'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useTranslations } from '@/i18n'
import { hasManagerPermissions, getEncodedContentPermissions } from '@/state/permissions'
import { CreationDestinationProvider, useManagerSpace } from './context'
import { SpaceSession } from './provider'

export const CreateIn = ({
  contentType,
  children,
}: {
  contentType: EncodedContentType
  children: ReactNode
}) => {
  const space = useManagerSpace()
  const t = useTranslations()
  const [destination, setDestination] = useState(space?.tenantId)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  // The destination boundary is replaced before any field, picker or preview can
  // reuse data from the previous form. The manager switches only after creation.
  if (!space?.data.enabled) return <>{children}</>
  const needed = getEncodedContentPermissions(contentType, ['own'])
  const canCreate = (permissions: string[]) => {
    const user = { ...space.user, role: { ...space.user.role, name: 'space', permissions } }
    return (
      needed.length > 0 && hasManagerPermissions(user, needed as Permission[], space.contentTypes)
    )
  }
  const destinations = [
    ...(canCreate(space.data.globalPermissions)
      ? [{ id: 'personal', name: t('spaces.personal') }]
      : []),
    ...space.data.spaces.filter((item) => canCreate(item.permissions)),
  ]
  const selected = destination ?? 'personal'
  const available = destinations.some((item) => item.id === selected)
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-3 px-[var(--manager-page-inline)] py-2">
        <Label htmlFor="create-in">{t('spaces.createIn')}</Label>
        <Select
          value={available ? selected : undefined}
          onValueChange={(id) =>
            void confirm({
              title: t('spaces.destinationTitle'),
              description: t('spaces.switchDescription'),
              confirmLabel: t('spaces.switch'),
              onConfirm: () => setDestination(id === 'personal' ? undefined : id),
            })
          }
        >
          <SelectTrigger id="create-in" className="w-56">
            <SelectValue placeholder={t('spaces.chooseDestination')} />
          </SelectTrigger>
          <SelectContent>
            {destinations.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {available ? (
        <div className="min-h-0 flex-1">
          <SpaceSession
            key={JSON.stringify([
              selected,
              space.data.spaces.find((item) => item.id === destination),
            ])}
            value={{ ...space, tenantId: destination }}
          >
            <CreationDestinationProvider
              onCreated={(id) => {
                if (mounted.current)
                  space.switchSpace(
                    destination,
                    `/${encodeURIComponent(contentType.name)}/${encodeURIComponent(id)}`
                  )
              }}
            >
              {children}
            </CreationDestinationProvider>
          </SpaceSession>
        </div>
      ) : (
        <p className="px-[var(--manager-page-inline)] py-4 text-sm text-muted-foreground">
          {t('spaces.noDestinations')}
        </p>
      )}
    </div>
  )
}
