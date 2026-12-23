import { describe, expect, test } from 'bun:test'

import { buildPreviewPatches, type PreviewWorkingSnapshot } from './preview-patches'

const title = (text: string) => ({ text, headingLevel: 'h1' })
const module = (data: Record<string, unknown>, uid = 'hero') => ({
  uid,
  name: 'Hero',
  value: { type: 'new', data: { _type: 'Hero', ...data } },
})
const snapshot = (data: Record<string, unknown>): PreviewWorkingSnapshot => ({
  identity: 'Page:1:en',
  languageCode: 'en',
  data,
})
const change = (before: Record<string, unknown>, after: Record<string, unknown>) =>
  buildPreviewPatches(
    snapshot({ _iterator: [module(before)] }),
    snapshot({ _iterator: [module(after)] })
  )

describe('local preview patches', () => {
  test('updates heading text without resolving a new snapshot', () => {
    expect(change({ title: title('Before') }, { title: title('After') })).toEqual([
      {
        entryType: 'content',
        moduleIndex: 0,
        moduleType: 'Hero',
        field: 'title',
        kind: 'title',
        previous: 'Before',
        value: 'After',
      },
    ])
  })

  test('supports repeated edits and plain nested text fields', () => {
    expect(
      change({ items: [{ text: 'Before' }] }, { items: [{ text: 'After' }] })?.[0]
    ).toMatchObject({
      field: 'items.0.text',
      kind: 'text',
      value: 'After',
    })
  })

  test('unwraps inline relations without exposing storage paths to field bindings', () => {
    const slide = (title: string, extra = {}) => ({
      type: 'new',
      data: { _type: 'Slide', title, ...extra },
    })
    expect(change({ slides: [slide('Before')] }, { slides: [slide('After')] })?.[0]).toMatchObject({
      field: 'slides.0.title',
      previous: 'Before',
      value: 'After',
    })
    const _bindings = { fields: { body: { contentType: 'Slide', path: 'title' } } }
    expect(
      change(
        { slides: [slide('Before', { _bindings })] },
        { slides: [slide('After', { _bindings })] }
      )
    ).toBeNull()
  })

  test('uses the exact editing locale and leaves missing translations to core', () => {
    const before = { title: { _tag: 'Translatable', en: title('Before'), es: title('Antes') } }
    const after = { title: { _tag: 'Translatable', en: title('After'), es: title('Antes') } }
    expect(change(before, after)?.[0].value).toBe('After')
    expect(change({ title: { _tag: 'Translatable', es: title('Antes') } }, after)).toBeNull()
  })

  test('proposes heading and plain-array changes for capable client renderers', () => {
    expect(
      change({ title: title('Before') }, { title: { ...title('After'), headingLevel: 'h2' } })?.[0]
    ).toMatchObject({ kind: 'value', field: 'title', value: { text: 'After', headingLevel: 'h2' } })
    expect(
      change({ link: { type: 'existing', _id: '1' } }, { link: { type: 'existing', _id: '2' } })
    ).toBeNull()
    expect(change({ items: ['Before'] }, { items: ['After', 'Another'] })?.[0]).toMatchObject({
      kind: 'value',
      field: 'items',
      value: ['After', 'Another'],
    })
    expect(change({ title: title('Before') }, { title: null })).toBeNull()
  })

  test('covers numbers, booleans, selects, multiselects, dates and nullable scalar values', () => {
    for (const [before, after] of [
      [3, 5],
      [true, false],
      ['blue', 'green'],
      [['a'], ['a', 'b']],
      ['2026-01-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z'],
      [null, 'filled'],
    ]) {
      expect(change({ value: before }, { value: after })?.[0]).toMatchObject({
        field: 'value',
        previous: before,
        value: after,
      })
    }
  })

  test('updates internal link labels without resolving their unchanged destination', () => {
    const link = { routeId: 'route', contentTypeId: 'document', title: 'Before' }
    expect(change({ link }, { link: { ...link, title: 'After' } })?.[0]).toMatchObject({
      field: 'link.title',
      previous: 'Before',
      value: 'After',
    })
    expect(change({ link }, { link: { ...link, contentTypeId: 'other' } })).toBeNull()
  })

  test('updates direct link URLs locally but does not patch executable URL schemes', () => {
    expect(
      change(
        { link: { href: '/before', title: 'Label' } },
        { link: { href: '/after', title: 'Label' } }
      )?.[0]
    ).toMatchObject({ field: 'link.href', value: '/after' })
    expect(
      change(
        { link: { href: '/before', title: 'Label' } },
        { link: { href: 'javascript:alert(1)', title: 'Label' } }
      )
    ).toBeNull()
  })

  test('permits rich-text structure changes when the client already has its renderer', () => {
    const body = { root: { type: 'root', children: [{ type: 'paragraph', children: [] }] } }
    const next = {
      root: {
        type: 'root',
        children: [
          { type: 'paragraph', children: [] },
          { type: 'paragraph', children: [] },
        ],
      },
    }
    expect(change({ body }, { body: next })?.[0]).toMatchObject({
      field: 'body.root.children',
      kind: 'value',
      value: next.root.children,
    })
  })

  test('resolves binding edits and bound fields through core', () => {
    const _bindings = { fields: { title: { contentType: 'Other', id: '1', path: 'title' } } }
    expect(change({ title: 'Before', _bindings }, { title: 'After', _bindings })).toBeNull()
    expect(change({ title: 'Before' }, { title: 'Before', _bindings })).toBeNull()
  })

  test('allows unrelated external bindings but resolves local dependencies on the changed field', () => {
    const _bindings = { fields: { body: { contentType: 'Other', id: '1', path: 'body' } } }
    expect(change({ title: 'Before', _bindings }, { title: 'After', _bindings })?.[0].value).toBe(
      'After'
    )
    const local = { fields: { body: { contentType: 'Hero', path: 'title' } } }
    expect(
      change({ title: 'Before', _bindings: local }, { title: 'After', _bindings: local })
    ).toBeNull()
  })

  test('rejects reordering, changed document identity and info/SEO edits', () => {
    const before = snapshot({
      _iterator: [module({ title: 'First' }), module({ title: 'Second' }, 'second')],
    })
    expect(
      buildPreviewPatches(before, {
        ...before,
        data: { _iterator: [...(before.data._iterator as unknown[])].reverse() },
      })
    ).toBeNull()
    expect(buildPreviewPatches(before, { ...before, identity: 'Page:2:en' })).toBeNull()
    expect(
      buildPreviewPatches(before, { ...before, data: { ...before.data, _seo: {} } })
    ).toBeNull()
  })

  test('falls back when conditional visibility can change module positions', () => {
    const before = snapshot({
      _iterator: [
        { ...module({ title: 'Before' }), visibleWhen: { field: 'title', operator: 'notEmpty' } },
      ],
    })
    const after = snapshot({
      _iterator: [
        { ...module({ title: 'After' }), visibleWhen: { field: 'title', operator: 'notEmpty' } },
      ],
    })
    expect(buildPreviewPatches(before, after)).toBeNull()
  })

  test('resolves lists in other modules that depend on the document iterator', () => {
    const dependent = module(
      {
        _bindings: {
          lists: {
            cards: {
              source: { kind: 'currentDocument', contentType: 'Page', path: '_iterator' },
            },
          },
        },
      },
      'dependent'
    )
    const before = snapshot({ _iterator: [module({ title: 'Before' }), dependent] })
    const after = snapshot({ _iterator: [module({ title: 'After' }), dependent] })
    expect(buildPreviewPatches(before, after)).toBeNull()
  })

  test('addresses templates in their page-specific rendered order', () => {
    const before = {
      ...snapshot({ _templateOrder: ['second', 'hero'] }),
      templateModules: [module({ title: 'Before' }), module({ title: 'Second' }, 'second')],
    }
    const after = {
      ...before,
      templateModules: [module({ title: 'After' }), module({ title: 'Second' }, 'second')],
    }
    expect(buildPreviewPatches(before, after)?.[0]).toMatchObject({
      entryType: 'template',
      moduleIndex: 1,
      value: 'After',
    })
  })
})
