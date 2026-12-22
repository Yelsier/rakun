import type { EncodedContentType } from '@rakun-kit/core/client'

const record = (value: unknown): value is Record<string, any> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

const scalarTypes = [
  'String',
  'Number',
  'Boolean',
  'Date',
  'Select',
  'Title',
  'Link',
  'Menu',
  'ContentReference',
]
const supported = (field: unknown): field is Record<string, any> =>
  record(field) &&
  record(field.config) &&
  field.visibility !== 'manager' &&
  !field.config.editor &&
  !['Slug', 'Password', 'Id'].includes(field.config.ui)

const whole = (field: unknown): boolean => {
  if (!supported(field)) return false
  if (scalarTypes.includes(field.config.type)) return true
  if (field.config.ui === 'SimpleList') return whole(field.field)
  return (
    Array.isArray(field.fields) &&
    field.fields.every((entry: unknown) => record(entry) && whole(entry.field))
  )
}

const inContentType = (
  schema: unknown,
  data: unknown,
  path: string[],
  value: unknown,
  locale: string
): boolean => {
  if (!record(schema) || schema.hasGetHook !== false || !record(schema.fields) || !record(data))
    return false
  const [name, ...rest] = path
  return inField(schema.fields[name], data[name], rest, value, locale)
}

const inField = (
  field: unknown,
  data: unknown,
  path: string[],
  value: unknown,
  locale: string
): boolean => {
  if (!supported(field)) return false
  if (record(data) && data._tag === 'Translatable') data = data[locale]
  if (!path.length && field.isRequired && (value === null || value === '')) return false
  if (field.config.type === 'Relation') {
    return (
      record(data) &&
      data.type === 'new' &&
      inContentType(field.contentType, data.data, path, value, locale)
    )
  }
  if (field.config.type === 'List') {
    if (!path.length) return whole(field)
    const [index, ...rest] = path
    if (!/^(0|[1-9]\d*)$/.test(index) || !Array.isArray(data)) return false
    if (field.config.ui === 'SimpleList')
      return inField(field.field, data[Number(index)], rest, value, locale)
    const item = data[Number(index)]
    if (!record(item) || rest[0] !== 'value' || !Array.isArray(field.fields)) return false
    const entry = field.fields.find((entry: any) => entry.name === item.name)
    return inField(entry?.field, item.value, rest.slice(1), value, locale)
  }
  if (!scalarTypes.includes(field.config.type)) return false
  if (!path.length) return true
  if (field.config.type === 'Title')
    return path.length === 1 && ['text', 'headingLevel'].includes(path[0])
  if (field.config.type === 'Link') return path.length === 1 && ['title', 'href'].includes(path[0])
  return field.config.ui === 'RichText' || field.config.type === 'Menu'
}

export const canPatchPreviewField = (
  schema: EncodedContentType,
  moduleType: string,
  data: unknown,
  path: string,
  value: unknown,
  template: boolean,
  locale: string
): boolean => {
  if (schema.hasGetHook !== false) return false
  const iterator = template ? schema.templateField : schema.fields._iterator
  if (!record(iterator) || !Array.isArray(iterator.fields)) return false
  const entry = iterator.fields.find((entry: any) => entry.name === moduleType)
  if (!record(entry?.field) || !record(entry.field.contentType)) return false
  return inContentType(entry.field.contentType, data, path.split('.'), value, locale)
}
