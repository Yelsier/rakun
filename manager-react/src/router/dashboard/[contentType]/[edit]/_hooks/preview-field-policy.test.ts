import { describe, expect, test } from 'bun:test'
import type { EncodedContentType } from '@rakun-kit/core/client'

import { canPatchPreviewField } from './preview-field-policy'

const field = (type: string, ui = type, extra = {}) => ({
  config: { type, ui },
  visibility: 'all',
  isRequired: false,
  ...extra,
})
const schema = (fields: Record<string, unknown>, hasGetHook = false) =>
  ({
    name: 'Page',
    hasGetHook: false,
    fields: {
      _iterator: {
        fields: [
          {
            name: 'Example',
            field: {
              contentType: { name: 'Example', hasGetHook, fields },
            },
          },
        ],
      },
    },
  }) as unknown as EncodedContentType
const check = (metadata: EncodedContentType, path: string, data = {}, value: unknown = 'Next') =>
  canPatchPreviewField(metadata, 'Example', data, path, value, false, 'en')

describe('preview field policy', () => {
  test('allows standard fields whose values can be rendered locally', () => {
    for (const [type, ui] of [
      ['String', 'Text'],
      ['String', 'Textarea'],
      ['String', 'Email'],
      ['String', 'Url'],
      ['String', 'RichText'],
      ['Number', 'Number'],
      ['Boolean', 'Boolean'],
      ['Select', 'Select'],
      ['Select', 'MultiSelect'],
      ['Date', 'Date'],
      ['Date', 'DateTime'],
      ['Date', 'Time'],
      ['Title', 'Title'],
      ['Menu', 'Menu'],
      ['ContentReference', 'ContentTypeSelect'],
    ])
      expect(check(schema({ value: field(type, ui) }), 'value')).toBe(true)
  })

  test('rejects transforming, sensitive, manager-only and unknown fields', () => {
    for (const metadata of [
      field('String', 'Slug'),
      field('String', 'Password'),
      field('String', 'Id'),
      field('String', 'Text', { visibility: 'manager' }),
      field('String', 'Text', { config: { type: 'String', ui: 'Text', editor: 'custom' } }),
      field('File', 'File'),
      field('Custom', 'Custom'),
    ])
      expect(check(schema({ value: metadata }), 'value')).toBe(false)
    expect(check(schema({}), 'missing')).toBe(false)
  })

  test('keeps content hooks and legacy metadata on the server', () => {
    expect(check(schema({ title: field('String', 'Text') }, true), 'title')).toBe(false)
    const legacy = schema({ title: field('String', 'Text') })
    delete legacy.hasGetHook
    expect(check(legacy, 'title')).toBe(false)
  })

  test('resolves nested inline fields while preserving locale and field restrictions', () => {
    const child = {
      name: 'Slide',
      hasGetHook: false,
      fields: {
        tone: field('Select'),
        slug: field('String', 'Slug'),
      },
    }
    const metadata = schema({
      slides: field('List', 'SimpleList', {
        field: field('Relation', 'ContentType', { contentType: child }),
      }),
    })
    const data = { slides: { _tag: 'Translatable', en: [{ type: 'new', data: { tone: 'blue' } }] } }
    expect(check(metadata, 'slides.0.tone', data)).toBe(true)
    expect(check(metadata, 'slides.0.slug', data)).toBe(false)
    expect(check(metadata, 'slides', data, [])).toBe(false)
  })

  test('permits link labels and simple arrays without accepting unknown subfields', () => {
    const metadata = schema({
      link: field('Link'),
      list: field('List', 'SimpleList', { field: field('String', 'Text') }),
    })
    expect(check(metadata, 'link.title')).toBe(true)
    expect(check(metadata, 'link.href')).toBe(true)
    expect(check(metadata, 'link.routeId')).toBe(false)
    expect(check(metadata, 'list', {}, ['one', 'two'])).toBe(true)
  })
})
