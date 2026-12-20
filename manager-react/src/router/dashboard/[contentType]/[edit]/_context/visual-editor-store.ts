import type { EncodedListFieldItem, ListFieldValueItem } from '@rakun-kit/core/client'

export type VisualModuleValue = ListFieldValueItem<unknown> & { uid: string }
export type VisualModuleSource = 'content' | 'template'

export type VisualModuleItem = {
  id: string
  uid: string
  title: string
  typeTitle?: string
  fieldName?: string
  moduleId?: string
  shared?: boolean
  templateKey?: string
  templateAlias?: boolean
  hidden?: boolean
}

export type VisualModuleGroup = {
  id: string
  parentId?: string
  source: VisualModuleSource
  items: VisualModuleItem[]
  add: () => void
  addLabel?: string
  canAdd?: boolean
  reorder: (uids: string[]) => void
  remove?: (uid: string) => void
  getModules?: () => VisualModuleValue[]
  fieldNames?: string[]
  fields?: EncodedListFieldItem[]
  insert?: (module: VisualModuleValue, beforeKey?: string) => boolean
  moveToTemplate?: (uid: string, destination: VisualModuleGroup) => void
}

export type VisualEditorSnapshot = {
  groups: VisualModuleGroup[]
  selectedId: string | null
}

/** Preview moduleIndex is scoped to its origin, not to the interleaved tree. */
export const getVisualPreviewItems = (group: VisualModuleGroup, source: VisualModuleSource) =>
  group.items.filter(
    (item) =>
      !item.hidden &&
      (source === 'template'
        ? item.templateAlias || group.source === 'template'
        : !item.templateAlias && group.source === 'content')
  )

export const resolveVisualModule = (groups: VisualModuleGroup[], id: string | null) => {
  for (const group of groups) {
    const item = group.items.find((item) => item.id === id)
    if (!item) continue
    if (item.templateAlias) {
      const template = groups.find(
        (candidate) => candidate.source === 'template' && !candidate.parentId
      )
      const target = template?.items.find((candidate) => candidate.templateKey === item.templateKey)
      if (template && target) return { group: template, item: target }
    }
    return { group, item }
  }
  return undefined
}

export const createVisualEditorStore = () => {
  let snapshot: VisualEditorSnapshot = { groups: [], selectedId: null }
  const listeners = new Set<() => void>()
  const publish = (next: VisualEditorSnapshot) => {
    snapshot = next
    listeners.forEach((listener) => listener())
  }
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: () => snapshot,
    select: (selectedId: string | null) => {
      if (selectedId !== snapshot.selectedId) publish({ ...snapshot, selectedId })
    },
    register: (group: VisualModuleGroup) => {
      const previous = snapshot.groups.find((candidate) => candidate.id === group.id)
      const groups = previous
        ? snapshot.groups.map((candidate) => (candidate.id === group.id ? group : candidate))
        : [...snapshot.groups, group]
      let selectedId = snapshot.selectedId
      let ownerId = selectedId
      let owner = resolveVisualModule(snapshot.groups, ownerId)
      const visited = new Set<string>()
      while (owner?.group.parentId && !previous?.items.some((item) => item.id === ownerId)) {
        if (visited.has(owner.group.parentId)) break
        visited.add(owner.group.parentId)
        ownerId = owner.group.parentId
        owner = resolveVisualModule(snapshot.groups, ownerId)
      }
      if (
        previous?.items.some((item) => item.id === ownerId) &&
        !group.items.some((item) => item.id === ownerId)
      ) {
        const index = previous.items.findIndex((item) => item.id === ownerId)
        selectedId =
          group.items[Math.min(index, group.items.length - 1)]?.id ?? group.parentId ?? null
      }
      publish({ groups, selectedId })
    },
    unregister: (id: string) => {
      const group = snapshot.groups.find((group) => group.id === id)
      const groups = snapshot.groups.filter((group) => group.id !== id)
      const selectedId = group?.items.some((item) => item.id === snapshot.selectedId)
        ? (group.parentId ?? null)
        : snapshot.selectedId
      publish({ groups, selectedId })
    },
  }
}

export type VisualEditorStore = ReturnType<typeof createVisualEditorStore>
