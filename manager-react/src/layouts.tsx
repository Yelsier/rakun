'use client'

import type { EncodedContentType } from '@rakun-kit/core/client'
import type { ReactNode } from 'react'
import { useMemo, useState } from 'react'
import type { ManagerResolvedRoute } from './router/shared/types'

import { AppSidebar, type ManagerSidebarItem } from './components/app-sidebar'
import BreadcrumbComponent from './components/bread-crumb'
import { ScrollArea } from './components/ui/scroll-area'
import { Separator } from './components/ui/separator'
import { ManagerHelpProvider } from './help/manager-help'
import { WorkspaceHeaderContext } from './state/workspace-header'
import { cn } from './lib/utils'
import {
  SidebarHeader,
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from './components/ui/sidebar'

export type ManagerLayoutContext = {
  pathname?: string
  contentTypes?: EncodedContentType[]
}

export type ManagerLayoutRendererProps = {
  children: ReactNode
  route: { kind: string }
  pathname?: string
  basePath?: string
  siteUrl?: string
  contentTypes?: EncodedContentType[]
  headerEnd?: ReactNode
}

export type ManagerAuthLayoutProps = {
  children: ReactNode
}

export const ManagerAuthLayout = ({ children }: ManagerAuthLayoutProps) => (
  <div className="bg-background flex min-h-svh flex-col items-center justify-center gap-6 p-6 md:p-10">
    <div className="w-full max-w-sm">{children}</div>
  </div>
)

export type ManagerDashboardLayoutProps = {
  children: ReactNode
  route?: ManagerResolvedRoute
  contentTypes: EncodedContentType[]
  pathname?: string
  basePath?: string
  siteUrl?: string
  secondaryItems?: ManagerSidebarItem[]
  sidebar?: ReactNode
  headerStart?: ReactNode
  headerEnd?: ReactNode
}

export const ManagerDashboardLayout = ({
  children,
  route,
  contentTypes,
  pathname,
  basePath = '',
  siteUrl,
  secondaryItems,
  sidebar,
  headerStart,
  headerEnd,
}: ManagerDashboardLayoutProps) => {
  const hasInternalPageScroll = route?.kind === 'content-create' || route?.kind === 'content-edit'
  const [workspaceHeaderTarget, setWorkspaceHeaderTarget] = useState<HTMLDivElement | null>(null)
  const [workspaceHeaderOccupied, setWorkspaceHeaderOccupied] = useState(false)
  const workspaceHeader = useMemo(
    () =>
      hasInternalPageScroll
        ? {
            target: workspaceHeaderTarget,
            metadata: headerEnd,
            setOccupied: setWorkspaceHeaderOccupied,
          }
        : null,
    [hasInternalPageScroll, headerEnd, workspaceHeaderTarget]
  )
  const compactHeader = hasInternalPageScroll && workspaceHeaderOccupied

  return (
    <SidebarProvider className="fixed inset-0 min-h-0 overflow-hidden">
      <ManagerHelpProvider route={route ?? { kind: 'unknown', pathname: pathname ?? '/' }}>
        {sidebar ?? (
          <AppSidebar
            contentTypes={contentTypes}
            pathname={pathname}
            basePath={basePath}
            siteUrl={siteUrl}
            secondaryItems={secondaryItems}
          />
        )}
        <SidebarInset className="min-h-0 overflow-hidden">
          <WorkspaceHeaderContext.Provider value={workspaceHeader}>
            <SidebarHeader
              className={cn(
                'flex shrink-0 flex-row items-center justify-between gap-2 px-[var(--manager-page-inline)]',
                compactHeader
                  ? 'h-14 max-sm:h-auto max-sm:min-h-14 max-sm:py-2.5 max-[360px]:gap-1 max-[360px]:px-2'
                  : 'h-16'
              )}
              data-slot="manager-header"
            >
              <div
                className={cn(
                  'flex min-w-0 flex-1 items-center gap-2',
                  compactHeader && 'max-sm:mt-1 max-sm:flex-none max-sm:self-start'
                )}
              >
                <SidebarTrigger className="-ml-1" />
                <Separator
                  orientation="vertical"
                  className={cn(
                    'mr-2 data-[orientation=vertical]:h-4',
                    compactHeader && 'max-sm:hidden'
                  )}
                />
                <div className={cn('min-w-0', compactHeader && 'max-sm:hidden')}>
                  {headerStart ?? (
                    <BreadcrumbComponent basePath={basePath} pathname={pathname} route={route} />
                  )}
                </div>
              </div>
              <div
                ref={setWorkspaceHeaderTarget}
                className={cn('min-w-0 shrink-0', compactHeader && 'max-sm:flex-1 max-sm:shrink')}
              >
                {!compactHeader ? headerEnd : null}
              </div>
            </SidebarHeader>

            {hasInternalPageScroll ? (
              <div className="min-h-0 flex-1 overflow-hidden" data-slot="manager-page">
                {children}
              </div>
            ) : (
              <ScrollArea className="min-h-0 flex-1" data-slot="manager-page">
                {children}
              </ScrollArea>
            )}
          </WorkspaceHeaderContext.Provider>
        </SidebarInset>
      </ManagerHelpProvider>
    </SidebarProvider>
  )
}
