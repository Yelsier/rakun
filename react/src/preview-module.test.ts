import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { registerRakunPreviewModule } from './preview-module'
import type { RakunPreviewPatch } from './preview-types'

const target = { entryType: 'content' as const, moduleIndex: 0, moduleType: 'Example', index: 1 }
const patch = (field: string, previous: any, value: any): RakunPreviewPatch => ({
  ...target,
  field,
  kind: 'value',
  previous,
  value,
})
let previousWindow: PropertyDescriptor | undefined
beforeEach(() => {
  previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { value: {}, writable: true, configurable: true })
})
afterEach(() => {
  if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
  else Reflect.deleteProperty(globalThis, 'window')
})
const renderer = () => [...window.__RAKUN_PREVIEW_RENDERERS__!.values()][0].values().next().value!

describe('client module preview rendering', () => {
  test('stages multiple changed props and commits a single immutable render', () => {
    const initial = {
      tone: 'blue',
      count: 2,
      visible: true,
      link: { href: '/same', title: 'Before' },
    }
    const rendered: Record<string, unknown>[] = []
    registerRakunPreviewModule(target, initial, (value) => rendered.push(value))
    const commit = renderer().prepare([
      patch('tone', 'blue', 'green'),
      patch('count', 2, 4),
      patch('visible', true, false),
      { ...target, field: 'link.title', kind: 'text', previous: 'Before', value: 'After' },
    ])
    expect(rendered).toHaveLength(0)
    commit!()
    expect(rendered).toEqual([
      { tone: 'green', count: 4, visible: false, link: { href: '/same', title: 'After' } },
    ])
    expect(initial.link.title).toBe('Before')
    expect(renderer().prepare([patch('tone', 'blue', 'red')])).toBeNull()
  })

  test('changes heading level, multiple options and structured rich text', () => {
    const title = { text: 'Heading', headingLevel: 'h2' }
    const body = { root: { children: [] } }
    let result: Record<string, unknown> | undefined
    registerRakunPreviewModule(target, { title, options: ['a'], body }, (value) => {
      result = value
    })
    renderer().prepare([
      patch('title', title, { text: 'Heading', headingLevel: 'h3' }),
      patch('options', ['a'], ['b', 'c']),
      patch('body.root.children', [], [{ type: 'paragraph', children: [] }]),
    ])!()
    expect(result).toMatchObject({
      title: { headingLevel: 'h3' },
      options: ['b', 'c'],
      body: { root: { children: [{ type: 'paragraph' }] } },
    })
  })

  test('keeps title text patches compatible with full module props', () => {
    let result: Record<string, unknown> | undefined
    registerRakunPreviewModule(
      target,
      { title: { text: 'Before', headingLevel: 'h1' } },
      (value) => {
        result = value
      }
    )
    renderer().prepare([
      { ...target, field: 'title', kind: 'title', previous: 'Before', value: 'After' },
    ])!()
    expect(result).toEqual({ title: { text: 'After', headingLevel: 'h1' } })
  })

  test('rejects mismatched server output, missing fields, metadata and partial batches', () => {
    let renders = 0
    registerRakunPreviewModule(target, { _id: 'server-id', text: 'Formatted', amount: 2 }, () => {
      renders += 1
    })
    expect(renderer().prepare([patch('text', 'raw', 'Next')])).toBeNull()
    expect(renderer().prepare([patch('amount', 2, 3), patch('missing', null, 'Next')])).toBeNull()
    expect(renderer().prepare([patch('_id', 'server-id', 'other')])).toBeNull()
    expect(renderer().prepare([patch('__proto__.polluted', null, true)])).toBeNull()
    expect(renders).toBe(0)
  })

  test('supports repeated instances and removes registrations on unmount', () => {
    const removeFirst = registerRakunPreviewModule(target, {}, () => {})
    const removeSecond = registerRakunPreviewModule({ ...target, index: 2 }, {}, () => {})
    expect([...window.__RAKUN_PREVIEW_RENDERERS__!.values()][0].size).toBe(2)
    removeFirst()
    expect([...window.__RAKUN_PREVIEW_RENDERERS__!.values()][0].size).toBe(1)
    removeSecond()
    expect(window.__RAKUN_PREVIEW_RENDERERS__!.size).toBe(0)
  })
})
