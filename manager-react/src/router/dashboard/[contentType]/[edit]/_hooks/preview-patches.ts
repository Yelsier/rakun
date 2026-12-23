import type { RakunPreviewPatch, RakunPreviewValue } from '@rakun-kit/react/preview'
import type { EncodedContentType } from '@rakun-kit/core/client'
import { canPatchPreviewField } from './preview-field-policy'

import { deepEqual } from '@/helpers/deepEqual'

export type PreviewWorkingSnapshot = {
  identity: string
  data: Record<string, unknown>
  templateModules?: unknown[]
  languageCode: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

const safeHref = (value: string) => {
  try {
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(
      new URL(value, 'https://preview.invalid').protocol
    )
  } catch {
    return false
  }
}

const toLocalValue = (value: unknown, locale: string): RakunPreviewValue | undefined => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (Array.isArray(value)) {
    const items = value.map((item) => toLocalValue(item, locale))
    return items.some((item) => item === undefined) ? undefined : (items as RakunPreviewValue[])
  }
  if (!isRecord(value)) return undefined
  if (value._tag === 'Translatable')
    return value[locale] ? toLocalValue(value[locale], locale) : undefined
  if (
    ['new', 'existing', 'self'].includes(String(value.type)) ||
    'routeId' in value ||
    'contentTypeId' in value
  )
    return undefined
  if (typeof value.href === 'string' && !safeHref(value.href)) return undefined
  const result: Record<string, RakunPreviewValue> = {}
  for (const [key, item] of Object.entries(value)) {
    if (key.startsWith('_') || ['constructor', 'prototype'].includes(key)) return undefined
    const converted = toLocalValue(item, locale)
    if (converted === undefined) return undefined
    result[key] = converted
  }
  return result
}

const containsServerDependency = (value: unknown, fields: string[], prefix = ''): boolean => {
  if (Array.isArray(value))
    return value.some((item, index) => containsServerDependency(item, fields, `${prefix}.${index}`))
  if (!isRecord(value)) return false
  if (value.type === 'new') return containsServerDependency(value.data, fields, prefix)
  const overlaps = (path: string) =>
    fields.some(
      (field) => field === path || field.startsWith(`${path}.`) || path.startsWith(`${field}.`)
    )
  const bindings = value._bindings
  if (isRecord(bindings)) {
    for (const map of [bindings.fields, bindings.lists]) {
      if (!isRecord(map)) continue
      if (Object.keys(map).some((path) => overlaps(prefix ? `${prefix}.${path}` : path)))
        return true
    }
    const usesChangedSource = (source: unknown): boolean => {
      if (Array.isArray(source)) return source.some(usesChangedSource)
      if (!isRecord(source)) return false
      if ('$current' in source || '$document' in source) return true
      if (
        !source.id &&
        typeof source.path === 'string' &&
        (overlaps(source.path) || overlaps(prefix ? `${prefix}.${source.path}` : source.path))
      )
        return true
      return Object.values(source).some(usesChangedSource)
    }
    if (usesChangedSource(bindings)) return true
  }
  return Object.entries(value).some(
    ([key, item]) =>
      (key === 'visibleWhen' && !!item) ||
      (key !== '_bindings' &&
        containsServerDependency(item, fields, prefix ? `${prefix}.${key}` : key))
  )
}

const usesIteratorSource = (value: unknown, inBindings = false): boolean => {
  if (Array.isArray(value)) return value.some((item) => usesIteratorSource(item, inBindings))
  if (!isRecord(value)) return false
  if (inBindings && !value.id) {
    const path = value.path ?? value.$document ?? value.$current
    if (typeof path === 'string' && (path === '_iterator' || path.startsWith('_iterator.'))) {
      return true
    }
  }
  return Object.entries(value).some(([key, item]) =>
    usesIteratorSource(item, inBindings || key === '_bindings')
  )
}

/** A null result requires server resolution; an empty batch has no visible changes. */
export const buildPreviewPatches = (
  previous: PreviewWorkingSnapshot,
  next: PreviewWorkingSnapshot,
  schema?: EncodedContentType
): RakunPreviewPatch[] | null => {
  if (previous.identity !== next.identity || previous.languageCode !== next.languageCode)
    return null
  const { _iterator: beforeModules, ...beforeInfo } = previous.data
  const { _iterator: afterModules, ...afterInfo } = next.data
  if (!deepEqual(beforeInfo, afterInfo)) return null
  if (usesIteratorSource(previous.data) || usesIteratorSource(previous.templateModules)) return null
  // Root bindings may synthesize the entire module list.
  if (
    isRecord(beforeInfo._bindings) &&
    Object.values(beforeInfo._bindings).some((map) => isRecord(map) && Object.keys(map).length > 0)
  )
    return null

  const patches: RakunPreviewPatch[] = []
  const valuePatch = (
    before: unknown,
    after: unknown,
    field: string,
    target: Pick<RakunPreviewPatch, 'entryType' | 'moduleIndex' | 'moduleType'>
  ) => {
    if (!field) return false
    const previous = toLocalValue(before, next.languageCode)
    const value = toLocalValue(after, next.languageCode)
    if (previous === undefined || value === undefined) return false
    patches.push({ ...target, field, kind: 'value', previous, value })
    return true
  }
  const diff = (
    before: unknown,
    after: unknown,
    field: string,
    target: Pick<RakunPreviewPatch, 'entryType' | 'moduleIndex' | 'moduleType'>
  ): boolean => {
    if (deepEqual(before, after)) return true
    if (after === null && before !== null && typeof before === 'object') return false
    if (isRecord(before) && isRecord(after) && before._tag === 'Translatable') {
      // Missing locale values need core's language-inheritance resolution.
      if (
        after._tag !== 'Translatable' ||
        !before[next.languageCode] ||
        !after[next.languageCode]
      ) {
        return false
      }
      return diff(before[next.languageCode], after[next.languageCode], field, target)
    }
    if (typeof before === 'string' && typeof after === 'string' && field) {
      if (field.endsWith('.href') && (!safeHref(before) || !safeHref(after))) return false
      patches.push({ ...target, field, kind: 'text', previous: before, value: after })
      return true
    }
    if (isRecord(before) && isRecord(after)) {
      if (
        'routeId' in before ||
        'contentTypeId' in before ||
        'routeId' in after ||
        'contentTypeId' in after
      ) {
        const { title: beforeTitle, ...beforeRoute } = before
        const { title: afterTitle, ...afterRoute } = after
        return (
          deepEqual(beforeRoute, afterRoute) &&
          diff(beforeTitle ?? '', afterTitle ?? '', `${field}.title`, target)
        )
      }
      if (before.type === 'new' && after.type === 'new') {
        const { data: beforeData, ...beforeMeta } = before
        const { data: afterData, ...afterMeta } = after
        return deepEqual(beforeMeta, afterMeta) && diff(beforeData, afterData, field, target)
      }
      if (
        ['new', 'existing', 'self'].includes(String(before.type)) ||
        ['new', 'existing', 'self'].includes(String(after.type))
      )
        return false
      if ('text' in before && 'headingLevel' in before) {
        if (
          typeof before.text !== 'string' ||
          typeof after.text !== 'string' ||
          !deepEqual({ ...before, text: '' }, { ...after, text: '' }) ||
          !field
        )
          return valuePatch(before, after, field, target)
        patches.push({ ...target, field, kind: 'title', previous: before.text, value: after.text })
        return true
      }
      if (!deepEqual(Object.keys(before).sort(), Object.keys(after).sort()))
        return valuePatch(before, after, field, target)
      return Object.keys(before).every((key) =>
        // Relations, bindings and metadata are never plain text preview changes.
        !deepEqual(before[key], after[key]) && key.startsWith('_')
          ? false
          : diff(before[key], after[key], field ? `${field}.${key}` : key, target)
      )
    }
    if (
      Array.isArray(before) &&
      Array.isArray(after) &&
      before.length === after.length &&
      !(
        before.every((item) => item === null || typeof item !== 'object') &&
        after.every((item) => item === null || typeof item !== 'object')
      )
    ) {
      return before.every((item, index) => diff(item, after[index], `${field}.${index}`, target))
    }
    return valuePatch(before, after, field, target)
  }

  const compareModules = (before: unknown, after: unknown, entryType: 'content' | 'template') => {
    if (deepEqual(before, after)) return true
    if (!Array.isArray(before) || !Array.isArray(after) || before.length !== after.length)
      return false
    // Filtering changes rendered positions; leave those pages to core.
    if (before.some((item) => isRecord(item) && item.visibleWhen)) return false
    const order = Array.isArray(next.data._templateOrder) ? next.data._templateOrder : []
    const indexes = before
      .map((item, index) => ({
        index,
        order: isRecord(item) ? order.indexOf(item.uid ?? `template-${index}`) : -1,
      }))
      .sort(
        (a, b) => (a.order < 0 ? order.length : a.order) - (b.order < 0 ? order.length : b.order)
      )
    return before.every((item, index) => {
      const other = after[index]
      if (deepEqual(item, other)) return true
      if (!isRecord(item) || !isRecord(other)) return false
      const { value, ...meta } = item
      const { value: nextValue, ...nextMeta } = other
      if (!deepEqual(meta, nextMeta)) return false
      if (
        !isRecord(value) ||
        !isRecord(nextValue) ||
        value.type !== 'new' ||
        nextValue.type !== 'new' ||
        !isRecord(value.data) ||
        !isRecord(nextValue.data) ||
        typeof item.name !== 'string'
      )
        return false
      const start = patches.length
      if (
        !diff(value.data, nextValue.data, '', {
          entryType,
          moduleIndex:
            entryType === 'template' ? indexes.findIndex((entry) => entry.index === index) : index,
          moduleType: item.name,
        })
      )
        return false
      const fields = patches.slice(start).map((patch) => patch.field)
      if (
        schema &&
        patches
          .slice(start)
          .some(
            (patch) =>
              !canPatchPreviewField(
                schema,
                item.name as string,
                value.data,
                patch.field,
                patch.value,
                entryType === 'template',
                next.languageCode
              )
          )
      )
        return false
      return (
        !containsServerDependency(value.data, fields) &&
        !containsServerDependency(nextValue.data, fields)
      )
    })
  }

  if (
    !compareModules(beforeModules, afterModules, 'content') ||
    !compareModules(previous.templateModules, next.templateModules, 'template') ||
    patches.length > 200
  )
    return null
  return patches
}
