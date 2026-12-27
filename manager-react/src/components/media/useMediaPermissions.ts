import { useCallback } from 'react'
import { useSession } from '@/state/session'

export const useMediaPermissions = () => {
  const { hasPermissions, owns } = useSession()
  const canCreate = hasPermissions(['content.Media.own'])
  const canUpdate = useCallback(
    (item: { owner?: unknown; tenantId?: unknown }) =>
      hasPermissions(['content.Media.updateAny']) || (canCreate && owns(item)),
    [hasPermissions, owns, canCreate]
  )
  const canDelete = useCallback(
    (item: { owner?: unknown; tenantId?: unknown }) =>
      hasPermissions(['content.Media.deleteAny']) || (canCreate && owns(item)),
    [hasPermissions, owns, canCreate]
  )
  return { canCreate, canUpdate, canDelete }
}
