import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'

type WorkspaceHeader = {
  target: HTMLDivElement | null
  metadata: ReactNode
  setOccupied: (occupied: boolean) => void
}

// Optional internal slot: custom dashboard layouts keep the local toolbar.
export const WorkspaceHeaderContext = createContext<WorkspaceHeader | null>(null)
export const useWorkspaceHeader = () => useContext(WorkspaceHeaderContext)
