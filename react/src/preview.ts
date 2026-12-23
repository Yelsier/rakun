import type {
  RakunPreviewPatch,
  RakunPreviewPatchMessage,
  RakunPreviewValue,
} from './preview-types'

export type {
  RakunPreviewPatch,
  RakunPreviewPatchMessage,
  RakunPreviewTextPatch,
  RakunPreviewModuleTarget,
  RakunPreviewValue,
} from './preview-types'
export { registerRakunPreviewModule } from './preview-module'

/** Self-contained so server adapters can also embed it in an inline bridge. */
export function createRakunPreviewPatcher(root: ParentNode = document) {
  type Binding = { patch: RakunPreviewPatch; original: RakunPreviewValue }
  const bindings = new Map<string, Binding>()
  const moduleSelector = '[data-rakun-module]'
  const keyOf = (patch: RakunPreviewPatch) =>
    JSON.stringify([patch.entryType, patch.moduleIndex, patch.moduleType])
  const matchesModule = (element: Element | null, patch: RakunPreviewPatch) =>
    element?.getAttribute('data-rakun-entry-type') === patch.entryType &&
    element.getAttribute('data-rakun-module-index') === String(patch.moduleIndex) &&
    element.getAttribute('data-rakun-module-type') === patch.moduleType
  const getTargets = (patch: RakunPreviewPatch) =>
    Array.from(root.querySelectorAll('[data-rakun-preview]')).filter((element) => {
      const field =
        element.getAttribute('data-rakun-preview-field') ?? element.getAttribute('data-rakun-field')
      return (
        matchesModule(element.closest(moduleSelector), patch) &&
        (field === patch.field ||
          (element.getAttribute('data-rakun-preview') === 'link' &&
            (patch.field === `${field}.title` || patch.field === `${field}.href`)))
      )
    })
  const isJson = (value: unknown, depth = 0): value is RakunPreviewValue => {
    if (depth > 40) return false
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
    if (typeof value === 'number') return Number.isFinite(value)
    if (Array.isArray(value)) return value.every((item) => isJson(item, depth + 1))
    return (
      !!value &&
      typeof value === 'object' &&
      Object.entries(value).every(
        ([key, item]) =>
          !['__proto__', 'prototype', 'constructor'].includes(key) && isJson(item, depth + 1)
      )
    )
  }
  const safeHref = (value: string) => {
    try {
      return ['http:', 'https:', 'mailto:', 'tel:'].includes(new URL(value, location.href).protocol)
    } catch {
      return false
    }
  }
  const text = (value: RakunPreviewValue, element: Element): string | null => {
    if (Array.isArray(value)) {
      const separator = element.getAttribute('data-rakun-preview-separator')
      return separator !== null &&
        value.every((item) => typeof item === 'string' || typeof item === 'number')
        ? value.join(separator)
        : null
    }
    if (value !== null && typeof value === 'object') return null
    return value === null ? '' : String(value)
  }
  const prepareDom = (element: Element, patch: RakunPreviewPatch): (() => void) | null => {
    const kind = element.getAttribute('data-rakun-preview')
    const field =
      element.getAttribute('data-rakun-preview-field') ?? element.getAttribute('data-rakun-field')
    let before: RakunPreviewValue = patch.previous
    let after: RakunPreviewValue = patch.value
    let attribute = element.getAttribute('data-rakun-preview-attribute')
    if (kind === 'link') {
      if (patch.field === `${field}.href`) attribute = 'href'
      else if (patch.field !== `${field}.title`) return null
    } else if (field !== patch.field) return null
    let map: Record<string, unknown> | undefined
    const mapJson = element.getAttribute('data-rakun-preview-map')
    if (mapJson !== null) {
      try {
        map = JSON.parse(mapJson)
      } catch {
        return null
      }
      if (
        !map ||
        Array.isArray(map) ||
        typeof map !== 'object' ||
        !Object.prototype.hasOwnProperty.call(map, String(before)) ||
        !Object.prototype.hasOwnProperty.call(map, String(after))
      )
        return null
      before = map[String(before)] as RakunPreviewValue
      after = map[String(after)] as RakunPreviewValue
    }
    if (kind === 'class') {
      if (
        !map ||
        typeof before !== 'string' ||
        typeof after !== 'string' ||
        !Object.values(map).every((item) => typeof item === 'string')
      )
        return null
      const tokens = (value: string) => value.split(/\s+/).filter(Boolean)
      const universe = new Set(Object.values(map).flatMap((item) => tokens(item as string)))
      const previous = new Set(tokens(before))
      if ([...universe].some((token) => element.classList.contains(token) !== previous.has(token)))
        return null
      const next = tokens(after)
      return () => {
        for (const token of universe) element.classList.remove(token)
        for (const token of next) element.classList.add(token)
      }
    }
    if (kind === 'visible') {
      if (
        typeof before !== 'boolean' ||
        typeof after !== 'boolean' ||
        !element.hasAttribute('hidden') !== before
      )
        return null
      return () => {
        element.toggleAttribute('hidden', !after)
      }
    }
    if (kind === 'style') {
      const property = element.getAttribute('data-rakun-preview-property') ?? ''
      const unit = element.getAttribute('data-rakun-preview-unit') ?? ''
      if (
        ![
          'color',
          'background-color',
          'width',
          'height',
          'max-width',
          'min-width',
          'font-size',
          'gap',
          'opacity',
          'margin',
          'padding',
        ].includes(property) ||
        !('style' in element)
      )
        return null
      const normalize = (raw: RakunPreviewValue) => {
        if (typeof raw !== 'string' && typeof raw !== 'number') return null
        const css = `${raw}${unit}`
        if (/url\s*\(/i.test(css) || !CSS.supports(property, css)) return null
        const style = document.createElement('span').style
        style.setProperty(property, css)
        return style.getPropertyValue(property)
      }
      const left = normalize(before)
      const right = normalize(after)
      const style = (element as HTMLElement).style
      if (left === null || right === null || style.getPropertyValue(property) !== left) return null
      return () => style.setProperty(property, right)
    }
    if (attribute) {
      if (!['attribute', 'text', 'title', 'link'].includes(kind ?? '')) return null
      if (
        ![
          'aria-label',
          'alt',
          'title',
          'href',
          'target',
          'rel',
          'role',
          'lang',
          'dir',
          'datetime',
          'width',
          'height',
          'hidden',
          'disabled',
          'open',
        ].includes(attribute) &&
        !/^aria-[a-z-]+$/.test(attribute) &&
        !/^data-(?!rakun-)[a-z][\w-]*$/.test(attribute)
      )
        return null
      if (['hidden', 'disabled', 'open'].includes(attribute)) {
        if (
          typeof before !== 'boolean' ||
          typeof after !== 'boolean' ||
          element.hasAttribute(attribute) !== before
        )
          return null
        return () => {
          element.toggleAttribute(attribute!, after as boolean)
        }
      }
      const left = text(before, element)
      const right = text(after, element)
      if (
        left === null ||
        right === null ||
        (element.getAttribute(attribute) ?? '') !== left ||
        (attribute === 'href' && (element.tagName !== 'A' || !safeHref(left) || !safeHref(right)))
      )
        return null
      return () => element.setAttribute(attribute!, right)
    }
    if (
      !['text', 'title', 'link'].includes(kind ?? '') ||
      element.closest('script, style, textarea, [contenteditable]') ||
      (kind === 'title' && !/^H[1-6]$/.test(element.tagName))
    )
      return null
    const left = text(before, element)
    const right = text(after, element)
    if (left === null || right === null) return null
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    const nodes: Node[] = []
    let node = walker.nextNode()
    while (node) {
      if (
        node.nodeValue === left &&
        node.parentElement?.closest(moduleSelector) === element.closest(moduleSelector)
      )
        nodes.push(node)
      node = walker.nextNode()
    }
    if (nodes.length !== 1 || (kind !== 'link' && element.childNodes.length !== 1)) return null
    return () => {
      nodes[0].nodeValue = right
    }
  }
  const observer = new MutationObserver(() => {
    for (const { patch, original } of bindings.values()) {
      for (const element of getTargets(patch)) {
        if (prepareDom(element, { ...patch, previous: patch.value } as RakunPreviewPatch)) continue
        const commit =
          prepareDom(element, { ...patch, previous: original } as RakunPreviewPatch) ??
          prepareDom(element, patch)
        commit?.()
      }
    }
  })
  observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true })
  return {
    apply(input: unknown): boolean {
      if (!input || typeof input !== 'object') return false
      const message = input as RakunPreviewPatchMessage
      if (
        message.type !== 'rakun:preview:patch' ||
        !Number.isSafeInteger(message.requestId) ||
        message.href !== window.location.href ||
        !Array.isArray(message.patches) ||
        !message.patches.length ||
        message.patches.length > 200
      )
        return false
      const groups = new Map<string, RakunPreviewPatch[]>()
      for (const patch of message.patches) {
        if (
          !patch ||
          (patch.entryType !== 'content' && patch.entryType !== 'template') ||
          !Number.isSafeInteger(patch.moduleIndex) ||
          patch.moduleIndex < 0 ||
          typeof patch.moduleType !== 'string' ||
          typeof patch.field !== 'string' ||
          !/^[a-zA-Z_][\w-]*(\.(?:[a-zA-Z_][\w-]*|0|[1-9]\d*))*$/.test(patch.field) ||
          patch.field
            .split('.')
            .some((key) => ['__proto__', 'constructor', 'prototype'].includes(key)) ||
          !['text', 'title', 'value'].includes(patch.kind) ||
          !isJson(patch.previous) ||
          !isJson(patch.value) ||
          (patch.kind !== 'value' &&
            (typeof patch.previous !== 'string' || typeof patch.value !== 'string'))
        )
          return false
        const key = keyOf(patch)
        groups.set(key, [...(groups.get(key) ?? []), patch])
      }
      const commits: Array<() => void> = []
      for (const [key, patches] of groups) {
        const blocked = Array.from(root.querySelectorAll('[data-rakun-preview="server"]')).some(
          (element) => {
            if (!matchesModule(element.closest(moduleSelector), patches[0])) return false
            const field =
              element.getAttribute('data-rakun-preview-field') ??
              element.getAttribute('data-rakun-field')
            return (
              !field ||
              patches.some(
                (patch) =>
                  patch.field === field ||
                  patch.field.startsWith(`${field}.`) ||
                  field.startsWith(`${patch.field}.`)
              )
            )
          }
        )
        if (blocked) return false
        const roots = Array.from(root.querySelectorAll(moduleSelector)).filter((element) =>
          matchesModule(element, patches[0])
        )
        const renderers = [...(window.__RAKUN_PREVIEW_RENDERERS__?.get(key) ?? [])]
        if (
          renderers.length &&
          roots.every((element) =>
            renderers.some(
              (renderer) => String(renderer.index) === element.getAttribute('data-rakun-index')
            )
          )
        ) {
          const prepared = renderers.map((renderer) => renderer.prepare(patches))
          if (prepared.every((commit) => commit !== null)) {
            commits.push(() => {
              for (const bindingKey of bindings.keys())
                if (bindingKey.startsWith(`${key}:`)) bindings.delete(bindingKey)
              prepared.forEach((commit) => commit!())
            })
            continue
          }
        }
        if (roots.some((element) => element.closest('[data-rakun-client]'))) return false
        for (const patch of patches) {
          const targets = getTargets(patch)
          if (!targets.length) return false
          for (const element of targets) {
            const commit = prepareDom(element, patch)
            if (!commit) return false
            commits.push(() => {
              commit()
              const bindingKey = `${key}:${patch.field}`
              bindings.set(bindingKey, {
                patch,
                original: bindings.get(bindingKey)?.original ?? patch.previous,
              })
            })
          }
        }
      }
      commits.forEach((commit) => commit())
      return true
    },
    dispose() {
      observer.disconnect()
      bindings.clear()
    },
  }
}
