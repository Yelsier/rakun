import type {
  RakunPreviewModuleRenderer,
  RakunPreviewModuleTarget,
  RakunPreviewValue,
} from './preview-types'

const equal = (before: unknown, after: unknown): boolean => {
  if (Object.is(before, after)) return true
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return false
  if (Array.isArray(before) !== Array.isArray(after)) return false
  const left = Object.entries(before)
  const right = Object.entries(after)
  return (
    left.length === right.length &&
    left.every(
      ([key, value]) =>
        Object.prototype.hasOwnProperty.call(after, key) &&
        equal(value, (after as Record<string, unknown>)[key])
    )
  )
}

const replace = (
  data: unknown,
  path: string[],
  previous: unknown,
  value: RakunPreviewValue
): unknown => {
  if (!path.length) return equal(data, previous) ? value : undefined
  const [key, ...rest] = path
  if (
    !data ||
    typeof data !== 'object' ||
    !Object.prototype.hasOwnProperty.call(data, key) ||
    key.startsWith('_') ||
    ['prototype', 'constructor'].includes(key) ||
    (Array.isArray(data) && !/^(0|[1-9]\d*)$/.test(key))
  )
    return undefined
  const next = replace((data as Record<string, unknown>)[key], rest, previous, value)
  if (next === undefined) return undefined
  const result = Array.isArray(data) ? [...data] : { ...data }
  ;(result as Record<string, unknown>)[key] = next
  return result
}

/** Registers an already-loaded client renderer; no imports or requests are made. */
export const registerRakunPreviewModule = (
  target: RakunPreviewModuleTarget & { index: number },
  initial: Record<string, unknown>,
  render: (value: Record<string, unknown>) => void
): (() => void) => {
  const registry = (window.__RAKUN_PREVIEW_RENDERERS__ ??= new Map())
  const key = JSON.stringify([target.entryType, target.moduleIndex, target.moduleType])
  const renderers = registry.get(key) ?? new Set<RakunPreviewModuleRenderer>()
  let current = initial
  const renderer: RakunPreviewModuleRenderer = {
    index: target.index,
    prepare(patches) {
      let next: unknown = current
      for (const patch of patches) {
        const path = patch.field.split('.')
        if (patch.kind === 'title') path.push('text')
        next = replace(next, path, patch.previous, patch.value)
        if (next === undefined) return null
      }
      const prepared = next as Record<string, unknown>
      return () => {
        current = prepared
        render(prepared)
      }
    },
  }
  renderers.add(renderer)
  registry.set(key, renderers)
  return () => {
    renderers.delete(renderer)
    if (!renderers.size) registry.delete(key)
  }
}
