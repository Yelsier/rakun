import { describe, expect, it } from 'bun:test'
import {
  createVisualEditorStore,
  getVisualPreviewItems,
  resolveVisualModule,
} from './visual-editor-store'
import type { VisualModuleGroup, VisualModuleItem } from './visual-editor-store'

const item = (id: string, extra: Partial<VisualModuleItem> = {}): VisualModuleItem => ({
  id,
  uid: id,
  title: id,
  ...extra,
})
const group = (
  id: string,
  items: VisualModuleItem[],
  extra: Partial<VisualModuleGroup> = {}
): VisualModuleGroup => ({
  id,
  items,
  source: 'content',
  add: () => {},
  reorder: () => {},
  ...extra,
})

describe('visual page editor selection', () => {
  it('maps source indexes independently of interleaved template entries and hidden modules', () => {
    const root = group('root', [
      item('header', { templateAlias: true }),
      item('first'),
      item('hidden', { hidden: true }),
      item('footer', { templateAlias: true }),
      item('second'),
    ])
    expect(getVisualPreviewItems(root, 'content').map((item) => item.id)).toEqual([
      'first',
      'second',
    ])
    expect(getVisualPreviewItems(root, 'template').map((item) => item.id)).toEqual([
      'header',
      'footer',
    ])
    expect(
      getVisualPreviewItems(
        group('template', [item('shared')], { source: 'template' }),
        'template'
      )[0].id
    ).toBe('shared')
  })
  it('distinguishes instances of the same saved module and preserves selection after reorder', () => {
    const store = createVisualEditorStore()
    const a = item('page.modules.a', { moduleId: 'same-document' })
    const b = item('page.modules.b', { moduleId: 'same-document' })
    store.register(group('page.modules', [a, b]))
    store.select(b.id)
    store.register(group('page.modules', [b, a]))
    expect(store.getSnapshot().selectedId).toBe(b.id)
    expect(resolveVisualModule(store.getSnapshot().groups, b.id)?.item).toBe(b)
  })

  it('opens the template editor through its page-position alias', () => {
    const shared = item('template.modules.header', { templateKey: 'header' })
    const alias = item('page.modules.template:header', {
      templateKey: 'header',
      templateAlias: true,
    })
    const groups = [
      group('page.modules', [alias]),
      group('template.modules', [shared], { source: 'template' }),
    ]
    expect(resolveVisualModule(groups, alias.id)?.item).toBe(shared)
    expect(resolveVisualModule(groups, alias.id)?.group.source).toBe('template')
  })

  it('selects next, previous, then parent when the selected module is removed', () => {
    const store = createVisualEditorStore()
    const a = item('a'),
      b = item('b'),
      c = item('c')
    store.register(group('children', [a, b, c], { parentId: 'parent' }))
    store.select(b.id)
    store.register(group('children', [a, c], { parentId: 'parent' }))
    expect(store.getSnapshot().selectedId).toBe(c.id)
    store.register(group('children', [a], { parentId: 'parent' }))
    expect(store.getSnapshot().selectedId).toBe(a.id)
    store.register(group('children', [], { parentId: 'parent' }))
    expect(store.getSnapshot().selectedId).toBe('parent')
  })

  it('selects a surviving sibling when a complete selected subtree is deleted', () => {
    const store = createVisualEditorStore()
    store.register(group('root', [item('parent'), item('next')]))
    store.register(group('children', [item('nested')], { parentId: 'parent' }))
    store.select('nested')
    store.register(group('root', [item('next')]))
    store.unregister('children')
    expect(store.getSnapshot().selectedId).toBe('next')
  })

  it('keeps hidden conditional entries addressable without changing their identity', () => {
    const store = createVisualEditorStore()
    store.register(group('root', [item('conditional', { hidden: true })]))
    store.select('conditional')
    expect(resolveVisualModule(store.getSnapshot().groups, 'conditional')?.item.hidden).toBe(true)
    store.register(group('root', [item('conditional', { hidden: false })]))
    expect(store.getSnapshot().selectedId).toBe('conditional')
  })
})
