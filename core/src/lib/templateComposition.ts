import { isRecord } from './utils/isRecord'

/** Stable identity of a shared module, including templates saved before IDs existed. */
export const getTemplateModuleKey = (module: unknown, index: number): string =>
  isRecord(module) && typeof module.uid === 'string' ? module.uid : `template-${index}`

/** Content modules are anchored before a shared module; missing anchors go last. */
export const composeTemplateModules = <T, C>(
  template: readonly T[],
  content: readonly C[],
  templateOrder: readonly string[] = []
): Array<
  { module: T; source: 'template'; index: number } | { module: C; source: 'content'; index: number }
> => {
  const positions = new Map(templateOrder.map((key, index) => [key, index]))
  const shared = template
    .map((module, index) => ({ module, source: 'template' as const, index }))
    .sort(
      (a, b) =>
        (positions.get(getTemplateModuleKey(a.module, a.index)) ?? templateOrder.length) -
        (positions.get(getTemplateModuleKey(b.module, b.index)) ?? templateOrder.length)
    )
  const keys = new Set(template.map(getTemplateModuleKey))
  const entries = content.map((module, index) => ({ module, source: 'content' as const, index }))
  const before = (module: unknown) =>
    isRecord(module) && typeof module.templateBefore === 'string'
      ? module.templateBefore
      : undefined

  return [
    ...shared.flatMap((sharedEntry) => [
      ...entries.filter(
        (entry) =>
          before(entry.module) === getTemplateModuleKey(sharedEntry.module, sharedEntry.index)
      ),
      sharedEntry,
    ]),
    ...entries.filter((entry) => !keys.has(before(entry.module) ?? '')),
  ]
}
