import type { LinkfieldValue } from '@rakun-kit/core/client'

import { isTranslatableData, type DefaultDataTypes, type FieldValue } from '../shared'

const normalizeLegacyLink = (value: unknown): LinkfieldValue | undefined => {
  if (typeof value === 'string') return { href: value, title: '' }
  if (typeof value === 'object' && value !== null) {
    return value as LinkfieldValue
  }

  return undefined
}

export const transformLinkDefaultData = (
  value: DefaultDataTypes<FieldValue>
): DefaultDataTypes<LinkfieldValue> => {
  if (isTranslatableData(value)) {
    return Object.fromEntries(
      Object.entries(value).flatMap(([key, entry]) => {
        if (key === '_tag') return [[key, entry]]

        const normalized = normalizeLegacyLink(entry)
        return normalized ? [[key, normalized]] : []
      })
    ) as DefaultDataTypes<LinkfieldValue>
  }

  return normalizeLegacyLink(value)
}

const isEmptyLink = (value: unknown) =>
  typeof value === 'object' &&
  value !== null &&
  'href' in value &&
  value.href === '' &&
  (!('title' in value) || value.title === '' || value.title == null)

/** Match optional link submission semantics without validating an editing form. */
export const normalizeOptionalLinkState = (value: unknown): unknown => {
  if (
    typeof value === 'object' &&
    value !== null &&
    '_tag' in value &&
    value._tag === 'Translatable'
  ) {
    const entries = Object.entries(value).filter(
      ([key, entry]) => key !== '_tag' && !isEmptyLink(entry)
    )
    return entries.length ? { _tag: 'Translatable', ...Object.fromEntries(entries) } : null
  }
  return isEmptyLink(value) ? null : value
}
