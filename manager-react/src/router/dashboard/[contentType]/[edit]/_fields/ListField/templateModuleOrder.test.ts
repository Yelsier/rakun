import { describe, expect, it } from 'bun:test'

import { getContentModuleOrder } from './templateModuleOrder'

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
