/** Project a mixed editor order onto page-owned entries while keeping shared values read-only. */
export const getContentModuleOrder = <T extends { uid: string }>(
  items: T[],
  templateUids: string[]
): Array<T & { templateBefore?: string }> | undefined => {
  const locked = new Set(templateUids)
  const orderedTemplate = items.filter((item) => locked.has(item.uid))
  if (
    orderedTemplate.length !== templateUids.length ||
    new Set(orderedTemplate.map((item) => item.uid)).size !== templateUids.length
  )
    return undefined

  let templateBefore: string | undefined
  const content: Array<T & { templateBefore?: string }> = []
  for (const item of [...items].reverse()) {
    if (locked.has(item.uid)) templateBefore = item.uid.slice('template:'.length)
    else {
      const entry: T & { templateBefore?: string } = { ...item }
      delete entry.templateBefore
      if (templateBefore !== undefined) entry.templateBefore = templateBefore
      content.push(entry)
    }
  }
  return content.reverse()
}

/** Replace a page module with a template anchor without moving its page siblings. */
export const getTemplatePromotionOrder = <T extends { uid: string }>(
  items: T[],
  uid: string,
  templateUids: string[],
  newTemplateUid: string
) => {
  const index = items.findIndex((item) => item.uid === uid)
  if (
    index < 0 ||
    templateUids.includes(uid) ||
    templateUids.includes(`template:${newTemplateUid}`)
  )
    return undefined
  const beforeKey = items
    .slice(index + 1)
    .find((item) => templateUids.includes(item.uid))
    ?.uid.slice('template:'.length)
  const mixed = items.map((item) =>
    item.uid === uid ? { ...item, uid: `template:${newTemplateUid}` } : item
  )
  const keys = mixed
    .filter((item) => templateUids.includes(item.uid) || item.uid === `template:${newTemplateUid}`)
    .map((item) => item.uid)
  const content = getContentModuleOrder(mixed, keys)
  if (!content) return undefined
  return { content, order: keys.map((key) => key.slice('template:'.length)), beforeKey }
}
