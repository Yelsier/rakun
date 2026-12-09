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
