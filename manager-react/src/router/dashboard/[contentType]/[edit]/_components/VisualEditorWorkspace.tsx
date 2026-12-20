'use client'

import { ArrowLeft, LayoutTemplate, ListTree, Monitor, Pencil } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'

import { EditTabPanels } from './EditTabPanels'
import { PageStructure } from './PageStructure'
import { PreviewPanel } from './PreviewPanel'
import { useEditPageContext } from '../_context/EditPageContext'
import { useVisualSnapshot, useVisualSurface } from '../_context/VisualEditorContext'
import { resolveVisualModule } from '../_context/visual-editor-store'
import { Button } from '@/components/ui/button'
import { useTranslations, translateLayoutModuleLabel } from '@/i18n'
import { cn } from '@/lib/utils'

const MAX_TREE_WIDTH = 320

const ResizeHandle = ({
  value,
  min,
  max,
  onChange,
  edge,
  label,
}: {
  value: number
  min: number
  max: number
  onChange: (value: number) => void
  edge: 'left' | 'right'
  label: string
}) => {
  const start = useRef({ x: 0, value: 0 })
  const update = (value: number) => onChange(Math.min(max, Math.max(min, value)))
  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      className={cn(
        'absolute inset-y-0 z-10 hidden w-1 cursor-col-resize touch-none hover:bg-primary/40 focus-visible:bg-primary focus-visible:outline-none xl:block',
        edge === 'right' ? '-right-0.5' : '-left-0.5'
      )}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = { x: event.clientX, value }
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          update(
            start.current.value + (event.clientX - start.current.x) * (edge === 'right' ? 1 : -1)
          )
      }}
      onPointerUp={(event) => event.currentTarget.releasePointerCapture(event.pointerId)}
      onKeyDown={(event) => {
        if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault()
          update(event.key === 'Home' ? min : max)
        }
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault()
          update(value + (event.key === 'ArrowRight' ? 16 : -16) * (edge === 'right' ? 1 : -1))
        }
      }}
    />
  )
}

export const VisualEditorWorkspace = () => {
  const t = useTranslations()
  const page = useEditPageContext()
  const snapshot = useVisualSnapshot()
  const surface = useVisualSurface()!
  const [treeWidth, setTreeWidth] = useState(MAX_TREE_WIDTH)
  const [inspectorWidth, setInspectorWidth] = useState(360)
  const [structureOpen, setStructureOpen] = useState(false)
  const backButtonRef = useRef<HTMLButtonElement>(null)
  const latestPage = useRef(page)
  latestPage.current = page
  const selected = resolveVisualModule(snapshot.groups, snapshot.selectedId)
  const modulePanel = page.activeTab === 'content' || page.activeTab === 'template'
  const layout = page.routeLayout.routeLayoutModules.find(
    (module) => page.activeTab === `layout:${module._id}`
  )
  const inspectorBack = surface.inspectorBack?.tab === page.activeTab ? surface.inspectorBack : null
  const back =
    modulePanel && selected?.group.parentId
      ? {
          label: t('contentEdit.backToModule'),
          onBack: () => surface.select(selected.group.parentId!),
        }
      : (inspectorBack ??
        (!modulePanel && snapshot.selectedId
          ? {
              label: t('contentEdit.backToModule'),
              onBack: () => surface.select(snapshot.selectedId!),
            }
          : null))
  const title = modulePanel
    ? (selected?.item.title ?? t('contentEdit.selectModule'))
    : layout
      ? translateLayoutModuleLabel(t, layout.key, layout.contentType)
      : page.activeTab === 'info'
        ? t('contentEdit.tabInfo')
        : page.activeTab === 'seo'
          ? t('contentEdit.tabSeo')
          : page.activeTab === 'variants'
            ? t('contentEdit.tabVariants')
            : t('contentEdit.tabHistory')

  useEffect(() => {
    setStructureOpen(false)
  }, [snapshot.selectedId, page.activeTab])
  useEffect(() => {
    if (inspectorBack) backButtonRef.current?.focus()
  }, [inspectorBack])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let last = ''
    const changed = (event: Event) => {
      const fieldId = (event as CustomEvent<string>).detail
      if (
        fieldId &&
        !fieldId.startsWith(`${page.contentTypeName}.`) &&
        !fieldId.startsWith(`${page.contentTypeName}Template.`)
      )
        return
      clearTimeout(timer)
      timer = setTimeout(() => {
        const page = latestPage.current
        const state = JSON.stringify([
          page.form.readFormData({ validate: false }),
          page.template.ref.current?.getState(),
        ])
        if (state === last || page.template.pending || page.previewState.isSeoAnalysisPending)
          return
        last = state
        void page.previewState.handlePreview({ automatic: true })
      }, 700)
    }
    window.addEventListener('rakun-manager:field-change', changed)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('rakun-manager:field-change', changed)
    }
  }, [page.contentTypeName])

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-1 md:hidden">
        {(['structure', 'preview', 'edit'] as const).map((view) => (
          <Button
            key={view}
            type="button"
            variant={surface.mobileView === view ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={surface.mobileView === view}
            onClick={() => surface.setMobileView(view)}
          >
            {view === 'structure' ? <ListTree /> : view === 'preview' ? <Monitor /> : <Pencil />}
            {view === 'structure'
              ? t('contentEdit.pageStructure')
              : view === 'preview'
                ? t('common.preview')
                : t('common.edit')}
          </Button>
        ))}
      </div>
      <div
        className="relative grid min-h-0 flex-1 grid-cols-1 overflow-hidden rounded-lg border bg-background md:grid-cols-[minmax(0,1fr)_var(--page-inspector-width)] xl:grid-cols-[var(--page-tree-width)_minmax(0,1fr)_var(--page-inspector-width)]"
        style={
          {
            '--page-tree-width': `${treeWidth}px`,
            '--page-inspector-width': `${inspectorWidth}px`,
          } as CSSProperties
        }
      >
        {structureOpen ? (
          <button
            type="button"
            aria-label={t('common.close')}
            className="absolute inset-0 z-20 hidden bg-background/60 md:block xl:hidden"
            onClick={() => setStructureOpen(false)}
          />
        ) : null}
        <aside
          className={cn(
            'relative min-h-0 min-w-0 border-r bg-background',
            surface.mobileView === 'structure' ? 'block md:hidden' : 'hidden',
            'xl:block',
            structureOpen &&
              'md:absolute md:inset-y-0 md:left-0 md:z-30 md:block md:w-[var(--page-tree-width)] md:shadow-xl xl:relative xl:z-auto xl:w-auto xl:shadow-none'
          )}
        >
          <PageStructure />
          <ResizeHandle
            label={t('contentEdit.pageStructure')}
            value={treeWidth}
            min={224}
            max={MAX_TREE_WIDTH}
            onChange={setTreeWidth}
            edge="right"
          />
        </aside>
        <div
          className={cn(
            'relative min-h-0 min-w-0',
            surface.mobileView !== 'preview' && 'hidden',
            'md:block'
          )}
        >
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="absolute bottom-4 left-4 z-10 hidden shadow-sm md:flex xl:hidden"
            aria-expanded={structureOpen}
            onClick={() => setStructureOpen((open) => !open)}
          >
            <ListTree />
            {t('contentEdit.pageStructure')}
          </Button>
          <PreviewPanel />
        </div>
        <aside
          aria-label={t('contentEdit.inspector')}
          className={cn(
            'relative min-h-0 min-w-0 flex-col overflow-hidden border-l bg-background',
            surface.mobileView === 'edit' ? 'flex' : 'hidden',
            'md:flex'
          )}
        >
          <ResizeHandle
            label={t('contentEdit.inspector')}
            value={inspectorWidth}
            min={320}
            max={560}
            onChange={setInspectorWidth}
            edge="left"
          />
          <div className="flex min-h-12 shrink-0 items-center gap-2 border-b px-3 py-1">
            {back ? (
              <Button
                ref={backButtonRef}
                type="button"
                variant="ghost"
                size="icon"
                className="size-8 shrink-0"
                aria-label={back.label}
                onClick={back.onBack}
              >
                <ArrowLeft />
              </Button>
            ) : null}
            <div
              ref={surface.setIconHost}
              hidden={!modulePanel}
              className="shrink-0 empty:hidden"
              data-rakun-visual-module-icon
            />
            <div className="min-w-0 flex-1 py-1">
              <h2 className="truncate text-sm font-semibold" title={title}>
                {title}
              </h2>
              {modulePanel && selected?.item.typeTitle && selected.item.typeTitle !== title ? (
                <p
                  className="truncate text-xs text-muted-foreground"
                  title={selected.item.typeTitle}
                >
                  {selected.item.typeTitle}
                </p>
              ) : null}
            </div>
            <div
              ref={surface.setActionsHost}
              hidden={!modulePanel}
              className="shrink-0 empty:hidden"
              data-rakun-visual-module-actions
            />
          </div>
          {modulePanel && selected?.group.source === 'template' ? (
            <div className="manager-status manager-status-warning shrink-0 border-b px-3 py-2 text-xs">
              <LayoutTemplate className="mr-1 inline size-3" />
              {t('contentEdit.sharedTemplateWarning', {
                contentType: page.contentType.menu?.title
                  ? t(page.contentType.menu.title)
                  : page.contentTypeName,
              })}
            </div>
          ) : null}
          <div
            hidden={!modulePanel}
            ref={surface.setHost}
            className="min-h-0 flex-1 overflow-y-auto p-3"
            data-rakun-visual-inspector
            data-rakun-manager-edit-scroll-area
          />
          <div
            hidden={modulePanel}
            className={cn('min-h-0 flex-1 overflow-hidden', page.activeTab !== 'seo' && 'p-3')}
            data-rakun-visual-panels
          >
            <EditTabPanels />
          </div>
          {modulePanel && !selected ? (
            <p className="p-3 text-sm text-muted-foreground">{t('contentEdit.selectModule')}</p>
          ) : null}
        </aside>
      </div>
    </div>
  )
}
