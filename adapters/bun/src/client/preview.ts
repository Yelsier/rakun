import { instrumentRakunBunModuleRoots, type RakunModuleMarker } from './module-instrumentation'
import { createRakunPreviewPatcher } from '@rakun-kit/react/preview'
import { collectPreviewSeoReport, type PreviewSeoConfig } from '../preview-seo'

const moduleSelector = '[data-rakun-module]'
const inspectAttribute = 'data-rakun-preview-inspecting'

const isVisibleRect = (rect: DOMRect): boolean =>
  rect.width > 0 &&
  rect.height > 0 &&
  rect.bottom > 0 &&
  rect.right > 0 &&
  rect.top < innerHeight &&
  rect.left < innerWidth

const getModuleRects = (root: HTMLElement, index: number): DOMRect[] =>
  Array.from(root.querySelectorAll(`${moduleSelector}[data-rakun-index="${index}"]`)).flatMap(
    (element) => {
      const rects = Array.from(element.getClientRects()).filter(isVisibleRect)
      return rects.length
        ? rects
        : Array.from(element.children).flatMap((child) =>
            Array.from(child.getClientRects()).filter(isVisibleRect)
          )
    }
  )

export const mountRakunPreviewBridge = (navigate: (url: URL) => void): (() => void) | undefined => {
  if (window.parent === window) return undefined

  const root = document.querySelector<HTMLElement>('#rakun-root')
  const payload = root?.querySelector('script[data-rakun-preview]')?.textContent
  if (!root || !payload) return undefined

  const modules = JSON.parse(payload) as RakunModuleMarker[]
  const seoPayload = root.querySelector('script[data-rakun-preview-seo]')?.textContent
  const seoConfig = seoPayload ? (JSON.parse(seoPayload) as PreviewSeoConfig) : undefined
  const modulesByIndex = new Map(modules.map((entry) => [entry.index, entry]))
  instrumentRakunBunModuleRoots(modules, root)

  const parentOrigin = new URL(document.referrer || location.href).origin
  const postToParent = (message: object) => window.parent.postMessage(message, parentOrigin)
  const patcher = createRakunPreviewPatcher(root)
  const announceReady = () =>
    postToParent({
      type: 'rakun:preview:ready',
      href: location.href,
      capabilities: ['text-patches', 'value-patches'],
    })
  const events = new AbortController()
  const { signal } = events

  const style = document.createElement('style')
  style.textContent = `[${inspectAttribute}] ${moduleSelector} { cursor: pointer; }`
  document.head.append(style)

  const outline = document.createElement('div')
  outline.setAttribute('data-rakun-preview-outline', '')
  outline.setAttribute('aria-hidden', 'true')
  outline.hidden = true
  Object.assign(outline.style, {
    position: 'fixed',
    zIndex: '2147483647',
    pointerEvents: 'none',
    boxSizing: 'border-box',
    border: '2px solid #2abb67',
    background: 'rgba(42, 187, 103, 0.08)',
    borderRadius: '6px',
  })
  document.body.append(outline)

  let inspecting = false
  let hoveredModule: RakunModuleMarker | undefined
  let hoveredField: Element | undefined
  let selectedModule: RakunModuleMarker | undefined
  let selectionTimeout = 0
  const updateOutline = () => {
    const active = hoveredModule ?? selectedModule
    const rects = hoveredField
      ? Array.from(hoveredField.getClientRects()).filter(isVisibleRect)
      : active
        ? getModuleRects(root, active.index)
        : []
    outline.hidden = rects.length === 0
    if (!rects.length) return

    const left = Math.max(0, Math.min(...rects.map((rect) => rect.left)))
    const top = Math.max(0, Math.min(...rects.map((rect) => rect.top)))
    const right = Math.min(innerWidth, Math.max(...rects.map((rect) => rect.right)))
    const bottom = Math.min(innerHeight, Math.max(...rects.map((rect) => rect.bottom)))
    outline.style.left = `${left}px`
    outline.style.top = `${top}px`
    outline.style.width = `${right - left}px`
    outline.style.height = `${bottom - top}px`
  }
  const clearOutline = () => {
    hoveredModule = undefined
    hoveredField = undefined
    updateOutline()
  }
  const getModule = (target: EventTarget | null) => {
    const index =
      target instanceof Element
        ? target.closest<HTMLElement>(moduleSelector)?.dataset.rakunIndex
        : undefined
    return index === undefined ? undefined : modulesByIndex.get(Number(index))
  }
  const getField = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return undefined
    const module = target.closest(moduleSelector)
    const field = target.closest('[data-rakun-field]')
    // A field belongs only to its nearest module, including fragment roots.
    return module &&
      field?.closest(moduleSelector) === module &&
      field.getAttribute('data-rakun-field')?.trim()
      ? field
      : undefined
  }

  const preventLinkNavigation = (event: MouseEvent) => {
    const element = event.target instanceof Element ? event.target : null

    if (!element?.closest('a[href], area[href]')) return

    event.preventDefault()
    event.stopImmediatePropagation()
  }

  document.addEventListener(
    'pointermove',
    (event) => {
      if (!inspecting) return
      hoveredModule = getModule(event.target)
      hoveredField = hoveredModule ? getField(event.target) : undefined
      updateOutline()
    },
    { signal, capture: true }
  )
  document.addEventListener('mouseleave', clearOutline, { signal })
  document.addEventListener(
    'click',
    (event) => {
      preventLinkNavigation(event)
      if (!inspecting) return
      const entry = getModule(event.target)
      if (!entry) return

      event.preventDefault()
      event.stopImmediatePropagation()
      const { module, ...position } = entry
      postToParent({
        type: 'rakun:preview:select-module',
        ...position,
        moduleId: module._id,
        moduleType: module._type,
        fieldPath: getField(event.target)?.getAttribute('data-rakun-field')?.trim(),
      })
    },
    { signal, capture: true }
  )
  document.addEventListener('auxclick', preventLinkNavigation, { signal, capture: true })
  window.addEventListener('scroll', updateOutline, { signal, capture: true })
  window.addEventListener('resize', updateOutline, { signal })
  window.addEventListener(
    'message',
    (event) => {
      if (event.source !== window.parent || event.origin !== parentOrigin) return

      const message = event.data as {
        type?: unknown
        enabled?: unknown
        href?: unknown
        moduleId?: unknown
        moduleIndex?: unknown
        layoutKey?: unknown
        entryType?: unknown
        requestId?: unknown
      } | null
      if (
        message?.type === 'rakun:preview:seo-analysis' &&
        typeof message.requestId === 'number' &&
        seoConfig
      ) {
        postToParent({
          type: 'rakun:preview:seo-analysis-result',
          requestId: message.requestId,
          report: collectPreviewSeoReport(document, location.href, seoConfig),
        })
        return
      }
      if (message?.type === 'rakun:preview:focus-module') {
        const hasIndex =
          typeof message.moduleIndex === 'number' &&
          Number.isInteger(message.moduleIndex) &&
          message.moduleIndex >= 0
        const hasLayout = typeof message.layoutKey === 'string'
        const hasId = typeof message.moduleId === 'string' && message.moduleId.length > 0
        if (!hasIndex && !hasLayout && !hasId) return
        const entry = modules.find((entry) =>
          hasLayout
            ? entry.entryType === 'layout' && entry.layoutKey === message.layoutKey
            : entry.entryType === (message.entryType === 'template' ? 'template' : 'content') &&
              (hasIndex
                ? entry.moduleIndex === message.moduleIndex
                : entry.module._id === message.moduleId)
        )
        if (!entry) return
        window.clearTimeout(selectionTimeout)
        selectedModule = entry
        if (!inspecting || hoveredModule?.index !== entry.index) {
          hoveredModule = undefined
          hoveredField = undefined
        }
        selectionTimeout = window.setTimeout(() => {
          selectedModule = undefined
          updateOutline()
        }, 1500)
        const element = root.querySelector(`${moduleSelector}[data-rakun-index="${entry.index}"]`)
        const target = element?.getClientRects().length ? element : element?.firstElementChild
        if (target) {
          const rect = target.getBoundingClientRect()
          const page = document.scrollingElement ?? document.documentElement
          const maxTop = Math.max(0, page.scrollHeight - innerHeight)
          // scrollIntoView also scrolls the manager's clipped iframe container.
          // Keep selection scrolling inside the preview document and its bounds.
          window.scrollTo({
            top: Math.max(
              0,
              Math.min(maxTop, scrollY + rect.top - (innerHeight - rect.height) / 2)
            ),
            behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
          })
        }
        requestAnimationFrame(updateOutline)
      }
      if (message?.type === 'rakun:preview:inspect-mode' && typeof message.enabled === 'boolean') {
        inspecting = message.enabled
        root.toggleAttribute(inspectAttribute, inspecting)
        if (!inspecting) clearOutline()
      }
      if (message?.type === 'rakun:preview:patch') {
        postToParent({
          type: 'rakun:preview:patch-result',
          requestId: message.requestId,
          applied: patcher.apply(message),
        })
      }
      if (message?.type === 'rakun:preview:update' && typeof message.href === 'string') {
        if (!URL.canParse(message.href, location.href)) return
        const url = new URL(message.href, location.href)
        if (url.origin !== location.origin) return
        if (url.href === location.href) announceReady()
        else navigate(url)
      }
    },
    { signal }
  )

  announceReady()
  return () => {
    window.clearTimeout(selectionTimeout)
    events.abort()
    patcher.dispose()
    root.removeAttribute(inspectAttribute)
    style.remove()
    outline.remove()
  }
}
