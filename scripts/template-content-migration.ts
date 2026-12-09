import { getTemplateModuleKey } from '../core/src/lib/templateComposition'
import { isRecord } from '../core/src/lib/utils/isRecord'

const isSlot = (value: unknown) => isRecord(value) && value.name === 'TemplateContent'

const countSlots = (value: unknown): number => {
  if (Array.isArray(value))
    return value.reduce((count, item) => count + (isSlot(item) ? 1 : countSlots(item)), 0)
  return isRecord(value)
    ? Object.values(value).reduce<number>((count, item) => count + countSlots(item), 0)
    : 0
}

const expandSlot = (value: unknown, content: unknown[]): unknown => {
  if (Array.isArray(value))
    return value.flatMap((item) => (isSlot(item) ? content : [expandSlot(item, content)]))
  return isRecord(value)
    ? Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, expandSlot(item, content)])
      )
    : value
}

export const planTemplateContentMigration = (modules: unknown) => {
  if (!Array.isArray(modules)) throw new Error('Invalid template payload')
  const slots = countSlots(modules)
  if (!slots) return undefined
  if (slots !== 1) throw new Error('Expected exactly one legacy Content slot')
  if (!modules.every(isRecord)) throw new Error('Invalid template module')
  const index = modules.findIndex((module) => isSlot(module) || countSlots(module) > 0)
  const nested = !isSlot(modules[index])
  const template = modules.flatMap((module, i) =>
    i === index ? [] : [{ ...module, uid: getTemplateModuleKey(module, i) }]
  )
  const templateBefore =
    index + 1 < modules.length ? getTemplateModuleKey(modules[index + 1], index + 1) : undefined

  return {
    template,
    nested,
    migrateContent: (content: unknown) => {
      if (content !== undefined && !Array.isArray(content))
        throw new Error('Invalid document iterator')
      const entries = nested ? [expandSlot(modules[index], content ?? [])] : (content ?? [])
      return entries.map((entry) => {
        if (!isRecord(entry)) throw new Error('Invalid content module')
        const migrated = { ...entry }
        delete migrated.templateBefore
        if (templateBefore !== undefined) migrated.templateBefore = templateBefore
        return migrated
      })
    },
  }
}
