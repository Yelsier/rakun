import { describe, expect, it } from 'bun:test'
import { resolvePreviewFieldSelection } from './preview-field-selection'
import type { VisualModuleGroup, VisualModuleItem } from './visual-editor-store'

const root: VisualModuleItem = {
  id: 'Page._iterator.hero',
  uid: 'hero',
  title: 'Hero',
  fieldName: 'Hero',
}
const slide = (uid: string): VisualModuleItem => ({
  id: `Page._iterator.hero.Hero.slides.${uid}`,
  uid,
  title: uid,
})
const slides = (items: VisualModuleItem[]): VisualModuleGroup => ({
  id: 'Page._iterator.hero.Hero.slides',
  source: 'content',
  parentId: root.id,
  items,
  add: () => {},
  reorder: () => {},
})

describe('preview field selection', () => {
  it('scopes a field to its exact module instance', () => {
    expect(resolvePreviewFieldSelection([], root, 'title')).toEqual({
      moduleId: root.id,
      fieldId: 'Page._iterator.hero.Hero.title',
    })
    expect(resolvePreviewFieldSelection([], { ...root, id: 'other' }, 'title').fieldId).toBe(
      'other.Hero.title'
    )
  })

  it('resolves array positions to stable inspector identities after reorder', () => {
    const first = slide('first')
    const second = slide('second')
    expect(resolvePreviewFieldSelection([slides([first, second])], root, 'slides.1.title')).toEqual(
      { moduleId: second.id, fieldId: `${second.id}.title` }
    )
    expect(resolvePreviewFieldSelection([slides([second, first])], root, 'slides.1.title')).toEqual(
      { moduleId: first.id, fieldId: `${first.id}.title` }
    )
  })

  it('keeps selection on the editable list when rendered data has no item editor', () => {
    expect(resolvePreviewFieldSelection([], root, 'services.3.title')).toEqual({
      moduleId: root.id,
      fieldId: 'Page._iterator.hero.Hero.services',
    })
  })

  it('uses the independent field scope of saved shared modules', () => {
    expect(resolvePreviewFieldSelection([], root, 'title', 'layout:Hero:shared')).toEqual({
      moduleId: root.id,
      fieldId: 'layout:Hero:shared.title',
    })
  })
})
