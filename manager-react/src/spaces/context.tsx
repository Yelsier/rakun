import type { RealtimeProvider } from '@/client/realtime'
import type { ManagerMediaPickerRenderArgs } from '@/media'
import { createContext, useContext, type ReactNode } from 'react'
import type { EncodedContentType, ManagerUserSchema } from '@rakun-kit/core/client'
import type { ManagerOperationOutput } from '@/client/operations'
import type { ManagerClient } from '@/client/request'

export type ManagerSpaces = ManagerOperationOutput<'manager.spaces'>
export type ManagerSpaceValue = {
  tenantId?: string
  data: ManagerSpaces
  user: ManagerUserSchema
  contentTypes: EncodedContentType[]
  client: ManagerClient
  realtime: RealtimeProvider
  renderMediaPicker?: (args: ManagerMediaPickerRenderArgs) => ReactNode
  refresh: () => Promise<void>
  switchSpace: (tenantId?: string, href?: string) => void
}

export const ManagerSpaceContext = createContext<ManagerSpaceValue | null>(null)
export const useManagerSpace = () => useContext(ManagerSpaceContext)

const CreationDestinationContext = createContext<((id: string) => void) | null>(null)
export const CreationDestinationProvider = ({
  onCreated,
  children,
}: {
  onCreated: (id: string) => void
  children: ReactNode
}) => (
  <CreationDestinationContext.Provider value={onCreated}>
    {children}
  </CreationDestinationContext.Provider>
)
export const useCreationDestination = () => useContext(CreationDestinationContext)
