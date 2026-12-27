'use client'

import { OwnershipDetails } from '@/spaces/ownership'

import { ListTree, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { EditSectionNavigation } from './_components/EditSectionNavigation'
import { EditTabPanels } from './_components/EditTabPanels'
import { EditToolbar } from './_components/EditToolbar'
import { VisualEditorWorkspace } from './_components/VisualEditorWorkspace'
import { VisualEditorProvider } from './_context/VisualEditorContext'
import { ModuleNavigation } from './_components/ModuleNavigation'
import { EditPageProvider, useEditPageContext } from './_context/EditPageContext'
import type { EditPageProps } from './edit.types'

import { ManagerPage } from '@/components/manager-page'
import { Button } from '@/components/ui/button'
import { useSidebar } from '@/components/ui/sidebar'
import { Tabs } from '@/components/ui/tabs'
import { useTranslations } from '@/i18n'
import { cn } from '@/lib/utils'
import { useWorkspaceHeader } from '@/state/workspace-header'

const EditorSurface = () => {
  const t = useTranslations()
  const {
    activeTab,
    contentTypeId,
    hasLocaleVariants,
    hasVersioning,
    localeVariantRoute,
    routeLayout,
    sections,
    template,
  } = useEditPageContext()
  const isForm = !localeVariantRoute
  const standaloneInfo =
    isForm &&
    sections.hasNonIterables &&
    !sections.hasIterables &&
    !sections.hasSeo &&
    !template.enabled &&
    !hasLocaleVariants &&
    !(hasVersioning && contentTypeId) &&
    routeLayout.routeLayoutModules.length === 0
  const [moduleNavigationOpen, setModuleNavigationOpen] = useState(false)
  const moduleNavigationTab =
    activeTab === 'content' || activeTab === 'template' ? activeTab : undefined

  useEffect(() => {
    setModuleNavigationOpen(false)
  }, [activeTab])

  return (
    <section
      className={cn(
        'flex h-full min-h-0 min-w-0 flex-col overflow-hidden',
        !isForm && 'rounded-lg border bg-background md:flex-row'
      )}
    >
      <EditSectionNavigation variant={isForm ? 'form' : 'rail'} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden flex flex-col">
          {moduleNavigationTab ? (
            <div className="flex items-center border-b px-3 py-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-expanded={moduleNavigationOpen}
                onClick={() => setModuleNavigationOpen((open) => !open)}
              >
                <ListTree />
                {t('modules.navigation')}
              </Button>
            </div>
          ) : null}
          <div
            className={cn(
              'h-full min-h-0 min-w-0',
              !isForm && activeTab !== 'seo' && 'px-4 pr-2 md:px-5 md:pr-3 py-4'
            )}
          >
            <EditTabPanels
              moduleNavigationInset={Boolean(moduleNavigationTab)}
              standaloneInfo={standaloneInfo}
            />
          </div>
          {moduleNavigationTab ? (
            <>
              <button
                type="button"
                aria-label={t('common.close')}
                className={cn(
                  'absolute inset-0 z-20 bg-background/55 backdrop-blur-[1px] transition-opacity',
                  moduleNavigationOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
                )}
                onClick={() => setModuleNavigationOpen(false)}
              />
              <div
                className={cn(
                  'absolute inset-y-2 left-2 z-30 w-[min(19rem,calc(100%_-_1rem))] transition-[transform,opacity] duration-200 ease-out',
                  moduleNavigationOpen
                    ? 'translate-x-0 opacity-100 shadow-2xl'
                    : 'pointer-events-none -translate-x-[calc(100%_+_1rem)] opacity-0'
                )}
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-2 top-2 z-10 size-8"
                  aria-label={t('common.close')}
                  onClick={() => setModuleNavigationOpen(false)}
                >
                  <X />
                </Button>
                <ModuleNavigation
                  tab={moduleNavigationTab}
                  className="border bg-background"
                  onNavigate={() => setModuleNavigationOpen(false)}
                />
              </div>
            </>
          ) : null}
        </div>
      </div>
    </section>
  )
}

const EditPageContent = () => {
  const workspaceHeader = useWorkspaceHeader()
  const t = useTranslations()
  const {
    activeTab,
    canPreview,
    contentTypeId,
    contentTypeName,
    form,
    handleTabChange,
    languageCode,
    localeVariantRoute,
    previewState,
    template,
  } = useEditPageContext()
  const { isMobile } = useSidebar()
  const autoPreviewRequested = useRef<string | null>(null)
  const autoPreviewKey = `${contentTypeName}:${contentTypeId ?? 'new'}:${languageCode}:${localeVariantRoute?.key ?? ''}`

  useEffect(() => {
    if (!canPreview || form.formRevision === 0 || template.pending) return
    if (autoPreviewRequested.current === autoPreviewKey) return

    autoPreviewRequested.current = autoPreviewKey
    void previewState.handlePreview({ automatic: true }).then((started) => {
      if (!started && autoPreviewRequested.current === autoPreviewKey) {
        autoPreviewRequested.current = null
      }
    })
  }, [
    autoPreviewKey,
    canPreview,
    form.formRevision,
    isMobile,
    previewState.handlePreview,
    template.pending,
  ])

  const content = (
    <>
      <h1 className="sr-only">{contentTypeName}</h1>
      {contentTypeId && <OwnershipDetails document={form.draft.current as Record<string, unknown> | undefined} />}
      <Tabs
        value={activeTab}
        onValueChange={handleTabChange}
        orientation={!localeVariantRoute || isMobile ? 'horizontal' : 'vertical'}
        className="flex h-full min-h-0 w-full flex-col gap-3"
      >
        <EditToolbar
          compactEditorAvailable={false}
          compactEditorOpen={false}
          onCompactEditorOpenChange={() => {}}
        />
        {canPreview ? (
          <VisualEditorWorkspace />
        ) : (
          <div className="min-h-0 flex-1">
            <EditorSurface />
          </div>
        )}
        {!canPreview && previewState.isSeoAnalysisPending && previewState.previewUrl ? (
          <iframe
            key={`seo-analysis:${previewState.previewUrl}`}
            ref={previewState.previewFrameRef}
            aria-hidden
            src={previewState.previewUrl}
            style={{
              border: 0,
              height: 1,
              opacity: 0,
              pointerEvents: 'none',
              position: 'fixed',
              width: 1,
            }}
            tabIndex={-1}
            title={t('contentEdit.seoAnalysisFrameTitle')}
          />
        ) : null}
      </Tabs>
    </>
  )

  return localeVariantRoute ? (
    <div
      className={cn(
        'h-full min-h-0 w-full px-[var(--manager-page-inline)] pb-3',
        workspaceHeader?.target ? 'pt-0' : 'pt-3'
      )}
    >
      {content}
    </div>
  ) : (
    <ManagerPage variant="form" className="h-full min-h-0 overflow-hidden">
      {content}
    </ManagerPage>
  )
}

const EditPage = (props: EditPageProps) => (
  <EditPageProvider {...props}>
    <VisualEditorProvider>
      <EditPageContent />
    </VisualEditorProvider>
  </EditPageProvider>
)

export default EditPage
