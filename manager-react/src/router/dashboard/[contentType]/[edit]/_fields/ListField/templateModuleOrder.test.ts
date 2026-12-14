import { describe, expect, it } from 'bun:test'

import { getContentModuleOrder, getTemplatePromotionOrder } from './templateModuleOrder'

const hero = { uid: 'template:hero' }
const footer = { uid: 'template:footer' }
const content = {
  uid: 'page',
  value: 'Keep my edits',
  visibleWhen: { field: 'title', operator: 'notEmpty' },
}

describe('content module editor order', () => {
  it('moves page content across locked modules while retaining its data', () => {
    const shared = [hero.uid, footer.uid]
    expect(getContentModuleOrder([content, hero, footer], shared)).toEqual([
      { ...content, templateBefore: 'hero' },
    ])
    expect(getContentModuleOrder([hero, content, footer], shared)).toEqual([
      { ...content, templateBefore: 'footer' },
    ])
    expect(getContentModuleOrder([hero, footer, content], shared)).toEqual([content])
  })

  it('allows shared modules to be moved while retaining every reference', () => {
    expect(getContentModuleOrder([footer, content, hero], [hero.uid, footer.uid])).toEqual([
      { ...content, templateBefore: 'hero' },
    ])
    expect(getContentModuleOrder([footer, hero], [hero.uid, footer.uid])).toEqual([])
    expect(getContentModuleOrder([hero, content], [hero.uid, footer.uid])).toBeUndefined()
  })

  it('preserves multiple page modules in one gap', () => {
    const other = { ...content, uid: 'other' }
    expect(getContentModuleOrder([hero, content, other, footer], [hero.uid, footer.uid])).toEqual([
      { ...content, templateBefore: 'footer' },
      { ...other, templateBefore: 'footer' },
    ])
  })
})

describe('content to template promotion', () => {
  it('keeps unsaved sibling data and the rendered order around the promoted module', () => {
    const before = { ...content, uid: 'before' }
    const after = { ...content, uid: 'after' }
    expect(
      getTemplatePromotionOrder(
        [hero, before, content, after, footer],
        content.uid,
        [hero.uid, footer.uid],
        'promoted'
      )
    ).toEqual({
      beforeKey: 'footer',
      order: ['hero', 'promoted', 'footer'],
      content: [
        { ...before, templateBefore: 'promoted' },
        { ...after, templateBefore: 'footer' },
      ],
    })
  })

  it('supports empty templates and modules at the end without retaining page anchors', () => {
    expect(getTemplatePromotionOrder([content], content.uid, [], 'promoted')).toEqual({
      beforeKey: undefined,
      order: ['promoted'],
      content: [],
    })
    expect(
      getTemplatePromotionOrder([hero, content], content.uid, [hero.uid], 'promoted')?.order
    ).toEqual(['hero', 'promoted'])
  })

  it('rejects missing modules, template aliases and duplicate template identities', () => {
    expect(getTemplatePromotionOrder([hero, content], 'missing', [hero.uid], 'new')).toBeUndefined()
    expect(getTemplatePromotionOrder([hero, content], hero.uid, [hero.uid], 'new')).toBeUndefined()
    expect(
      getTemplatePromotionOrder([hero, content], content.uid, [hero.uid], 'hero')
    ).toBeUndefined()
  })
})
