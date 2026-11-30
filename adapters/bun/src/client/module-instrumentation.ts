import type { RakunBunDevtoolsModule } from '../types'

const START_PREFIX = 'rakun-module-start:'
const END_MARKER = 'rakun-module-end'

export type RakunModuleMarker = Omit<RakunBunDevtoolsModule, 'module'> & {
  module: Pick<RakunBunDevtoolsModule['module'], '_id' | '_type'>
}

const setOptionalAttribute = (
  element: Element,
  name: string,
  value: string | number | undefined
): void => {
  if (value === undefined) element.removeAttribute(name)
  else element.setAttribute(name, String(value))
}

const applyModuleAttributes = (element: Element, entry: RakunModuleMarker): void => {
  element.setAttribute('data-rakun-module', '')
  element.setAttribute('data-rakun-entry-type', entry.entryType)
  element.setAttribute('data-rakun-index', String(entry.index))
  element.setAttribute('data-rakun-layout-index', String(entry.layoutIndex))
  element.setAttribute('data-rakun-module-id', entry.module._id)
  element.setAttribute('data-rakun-module-type', entry.module._type)
  setOptionalAttribute(element, 'data-rakun-layout-key', entry.layoutKey)
  setOptionalAttribute(element, 'data-rakun-module-index', entry.moduleIndex)
}

export const instrumentRakunBunModuleRoots = (
  modules: RakunModuleMarker[],
  parent: ParentNode
): void => {
  const modulesByIndex = new Map(modules.map((entry) => [entry.index, entry]))
  const walker = document.createTreeWalker(parent, NodeFilter.SHOW_COMMENT)
  let comment = walker.nextNode()

  while (comment) {
    if (comment.nodeValue?.startsWith(START_PREFIX)) {
      const index = Number(comment.nodeValue.slice(START_PREFIX.length))
      const entry = modulesByIndex.get(index)
      let sibling = comment.nextSibling

      while (entry && sibling && sibling.nodeValue !== END_MARKER) {
        if (sibling instanceof Element) applyModuleAttributes(sibling, entry)
        sibling = sibling.nextSibling
      }
    }
    comment = walker.nextNode()
  }
}
