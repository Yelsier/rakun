'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import type { PropsWithChildren } from 'react'
import { createPortal } from 'react-dom'

import { useEditPageContext } from './EditPageContext'
import {
  createVisualEditorStore,
  getVisualPreviewItems,
  resolveVisualModule,
} from './visual-editor-store'
import type { VisualEditorStore, VisualModuleSource } from './visual-editor-store'
import type { PreviewModuleSelectMessage } from '../_hooks/useContentPreview'
import { useEditErrorStore } from '@/hooks/app-store'
import { resolvePreviewFieldSelection, revealPreviewField } from './preview-field-selection'

export const VISUAL_PREVIEW_SELECT_EVENT = 'rakun-manager:visual-preview-select'

const RegistryContext = createContext<VisualEditorStore | null>(null)
const ScopeContext = createContext<{ source: VisualModuleSource; parentId?: string }>({
  source: 'content',
})
type InspectorBack = {
  tab: string
  label: string
  onBack: () => void
}

const SurfaceContext = createContext<{
  host: HTMLDivElement | null
  setHost: (element: HTMLDivElement | null) => void
  iconHost: HTMLDivElement | null
  setIconHost: (element: HTMLDivElement | null) => void
  actionsHost: HTMLDivElement | null
  setActionsHost: (element: HTMLDivElement | null) => void
  mobileView: 'structure' | 'preview' | 'edit'
  setMobileView: (view: 'structure' | 'preview' | 'edit') => void
  select: (id: string) => void
  canUpdateTemplate: boolean
  inspectorBack: InspectorBack | null
  setInspectorBack: (back: InspectorBack | null) => void
} | null>(null)

export const useVisualRegistry = () => useContext(RegistryContext)
export const useVisualScope = () => useContext(ScopeContext)
export const useVisualSurface = () => useContext(SurfaceContext)
export const VisualModuleScope = ScopeContext.Provider
export const VisualEditorDisabled = ({ children }: PropsWithChildren) => (
  <RegistryContext.Provider value={null}>{children}</RegistryContext.Provider>
)
export const useVisualSnapshot = (optional = false) => {
  const registry = useVisualRegistry()
  if (!registry && !optional) throw new Error('Visual editor registry is unavailable')
  return useSyncExternalStore(
    registry?.subscribe ?? emptySubscribe,
    registry?.getSnapshot ?? emptySnapshot,
    registry?.getSnapshot ?? emptySnapshot
  )
}

export const VisualEditorProvider = ({ children }: PropsWithChildren) => {
  const {
    canPreview,
    activeTab,
    handleTabChange,
    previewState,
    sections,
    contentTypeName,
    template,
  } = useEditPageContext()
  const [registry] = useState(createVisualEditorStore)
  const snapshot = useSyncExternalStore(
    registry.subscribe,
    registry.getSnapshot,
    registry.getSnapshot
  )
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const [iconHost, setIconHost] = useState<HTMLDivElement | null>(null)
  const [actionsHost, setActionsHost] = useState<HTMLDivElement | null>(null)
  const [mobileView, setMobileView] = useState<'structure' | 'preview' | 'edit'>('preview')
  const [inspectorBack, setInspectorBack] = useState<InspectorBack | null>(null)
  const previousSelection = useRef<string | null>(null)
  const previousTab = useRef(activeTab)
  const changeTab = useRef(handleTabChange)
  changeTab.current = handleTabChange
  const select = useCallback(
    (id: string) => {
      const resolved = resolveVisualModule(registry.getSnapshot().groups, id)
      if (!resolved) return
      registry.select(id)
      changeTab.current(resolved.group.source)
      setMobileView('edit')
    },
    [registry]
  )

  useEffect(() => {
    if (!canPreview) return
    const onSelect = (event: Event) => {
      const message = (event as CustomEvent<PreviewModuleSelectMessage>).detail
      const groups = registry.getSnapshot().groups
      if (message.entryType === 'layout') {
        // Layout slots retain their own selection and save scope.
        setMobileView('edit')
        return
      }
      const root =
        groups.find((group) => !group.parentId && group.source === 'content') ??
        groups.find((group) => !group.parentId && group.source === 'template')
      const visible = root ? getVisualPreviewItems(root, message.entryType) : []
      const positional =
        message.moduleIndex === undefined ? undefined : visible[message.moduleIndex]
      const item = positional ?? visible.find((item) => item.moduleId === message.moduleId)
      if (item) {
        event.preventDefault()
        const resolved = resolveVisualModule(groups, item.id)
        const field =
          message.fieldPath && resolved
            ? resolvePreviewFieldSelection(
                groups,
                resolved.item,
                message.fieldPath,
                resolved.item.shared
                  ? `layout:${message.moduleType}:${message.moduleId}`
                  : undefined
              )
            : undefined
        select(field?.moduleId ?? item.id)
        if (field && message.fieldPath) {
          revealPreviewField(
            [field.fieldId],
            `[data-rakun-visual-module="${CSS.escape(field.moduleId)}"]`
          )
        }
      }
    }
    window.addEventListener(VISUAL_PREVIEW_SELECT_EVENT, onSelect)
    return () => window.removeEventListener(VISUAL_PREVIEW_SELECT_EVENT, onSelect)
  }, [canPreview, registry, select])

  useEffect(() => {
    const tabChanged = previousTab.current !== activeTab
    previousTab.current = activeTab
    if (!canPreview || (activeTab !== 'content' && activeTab !== 'template')) return
    const resolved = resolveVisualModule(snapshot.groups, snapshot.selectedId)
    if (resolved?.group.source === activeTab) return
    if (resolved && !tabChanged) {
      changeTab.current(resolved.group.source)
      return
    }
    const group = snapshot.groups.find((group) => group.source === activeTab && !group.parentId)
    const item = group?.items.find((item) => !item.templateAlias) ?? group?.items[0]
    if (item) registry.select(item.id)
    else if (!snapshot.groups.length && sections.hasNonIterables) return
  }, [activeTab, canPreview, registry, snapshot, sections.hasNonIterables])

  useEffect(() => {
    if (!canPreview) return
    let frame = 0
    const revealError = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const errors = useEditErrorStore
          .getState()
          .errors.filter(
            (error) =>
              error.id.startsWith(`${contentTypeName}.`) ||
              error.id.startsWith(`${contentTypeName}Template.`)
          )
        const error = errors[0]
        if (!error) return
        const groups = registry.getSnapshot().groups
        const target = groups
          .flatMap((group) => group.items)
          .filter((item) => error.id === item.id || error.id.startsWith(`${item.id}.`))
          .sort((a, b) => b.id.length - a.id.length)[0]
        if (target) select(target.id)
        else if (error.id.includes('._seo')) changeTab.current('seo')
        else if (sections.hasNonIterables) changeTab.current('info')
        setMobileView('edit')
        frame = requestAnimationFrame(() => {
          const field = document.querySelector(
            `[data-rakun-collaboration-field-id="${CSS.escape(error.id)}"]`
          )
          field
            ?.querySelector<HTMLElement>(
              'input:not([type=hidden]), textarea, [contenteditable=true], [role=combobox]'
            )
            ?.focus()
        })
      })
    }
    window.addEventListener('rakun-manager:validation-failed', revealError)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('rakun-manager:validation-failed', revealError)
    }
  }, [canPreview, contentTypeName, registry, select, sections.hasNonIterables])

  useEffect(() => {
    if (!canPreview) return
    let resolved = resolveVisualModule(snapshot.groups, snapshot.selectedId)
    while (resolved?.group.parentId)
      resolved = resolveVisualModule(snapshot.groups, resolved.group.parentId)
    if (!resolved) return
    const content = snapshot.groups.find((group) => group.source === 'content' && !group.parentId)
    const root = content ?? resolved.group
    const source = resolved.group.source
    const visible = getVisualPreviewItems(root, source)
    const index = visible.findIndex(
      (item) =>
        item.id === resolved?.item.id ||
        (item.templateAlias && item.templateKey === resolved?.item.templateKey)
    )
    const signature = JSON.stringify([resolved.item.id, source, index, resolved.item.moduleId])
    if (signature === previousSelection.current) return
    previousSelection.current = signature
    if (index >= 0)
      previewState.focusModule({
        entryType: source,
        moduleIndex: index,
        moduleId: resolved.item.moduleId,
      })
  }, [canPreview, snapshot, previewState.focusModule])

  const surface = useMemo(
    () => ({
      host,
      setHost,
      iconHost,
      setIconHost,
      actionsHost,
      setActionsHost,
      mobileView,
      setMobileView,
      select,
      canUpdateTemplate: Boolean(template.state?.canUpdate),
      inspectorBack,
      setInspectorBack,
    }),
    [host, iconHost, actionsHost, mobileView, select, template.state?.canUpdate, inspectorBack]
  )
  return (
    <RegistryContext.Provider value={canPreview ? registry : null}>
      <SurfaceContext.Provider value={canPreview ? surface : null}>
        {children}
      </SurfaceContext.Provider>
    </RegistryContext.Provider>
  )
}

/** Module icons/actions share the inspector heading while retaining their field owner. */
export const VisualModuleHeaderSlot = ({
  id,
  slot,
  children,
}: PropsWithChildren<{
  id: string
  slot: 'icon' | 'actions'
}>) => {
  const registry = useVisualRegistry()
  const surface = useVisualSurface()
  const scope = useVisualScope()
  const { activeTab, template } = useEditPageContext()
  const snapshot = useSyncExternalStore(
    registry?.subscribe ?? emptySubscribe,
    registry?.getSnapshot ?? emptySnapshot,
    registry?.getSnapshot ?? emptySnapshot
  )
  if (!registry) return <>{children}</>
  const selected = resolveVisualModule(snapshot.groups, snapshot.selectedId)
  const host = slot === 'icon' ? surface?.iconHost : surface?.actionsHost
  if (!host || selected?.item.id !== id || activeTab !== selected.group.source) return null
  return createPortal(
    <div inert={scope.source === 'template' && !template.state?.canUpdate}>{children}</div>,
    host
  )
}

/** Each field subtree owns a permanent portal container, independent of selection. */
export const VisualModule = ({
  id,
  children,
  enabled = true,
}: PropsWithChildren<{ id: string; enabled?: boolean }>) => {
  const registry = useVisualRegistry()
  return registry && enabled ? (
    <VisualModulePortal id={id}>{children}</VisualModulePortal>
  ) : (
    <>{children}</>
  )
}

const VisualModulePortal = ({ id, children }: PropsWithChildren<{ id: string }>) => {
  const registry = useVisualRegistry()
  const scope = useVisualScope()
  const surface = useVisualSurface()
  const [container] = useState(() =>
    typeof document === 'undefined' ? null : document.createElement('div')
  )
  const snapshot = useSyncExternalStore(
    registry?.subscribe ?? emptySubscribe,
    registry?.getSnapshot ?? emptySnapshot,
    registry?.getSnapshot ?? emptySnapshot
  )
  const { activeTab, template } = useEditPageContext()
  const selected = resolveVisualModule(snapshot.groups, snapshot.selectedId)
  useEffect(() => {
    if (!container || !surface?.host) return
    surface.host.append(container)
    return () => {
      container.remove()
    }
  }, [container, surface?.host])
  if (!registry || !container) return <>{children}</>
  container.hidden = selected?.item.id !== id || activeTab !== selected.group.source
  container.dataset.rakunVisualModule = id
  return createPortal(
    <VisualModuleScope value={{ source: scope.source, parentId: id }}>
      <div
        inert={scope.source === 'template' && !template.state?.canUpdate}
        className={
          scope.source === 'template' && !template.state?.canUpdate ? 'opacity-70' : undefined
        }
      >
        {children}
      </div>
    </VisualModuleScope>,
    container
  )
}

const emptyState = { groups: [], selectedId: null }
const emptySnapshot = () => emptyState
const emptySubscribe = () => () => {}
