import { describe, expect, test } from 'bun:test'

import ContentType from './ContentType'
import { Fields } from './fields'
import { encodeContentTypeForManager } from './Registry'

describe('manager preview metadata', () => {
  test('reports output hooks without exposing their implementation', () => {
    const plain = new ContentType({
      name: 'PreviewMetadataPlain',
      fields: { title: Fields.string() },
    })
    const hooked = new ContentType({
      name: 'PreviewMetadataHooked',
      fields: { title: Fields.string() },
      hooks: { onGet: ({ data }) => data },
    })
    expect(encodeContentTypeForManager(plain).hasGetHook).toBe(false)
    expect(encodeContentTypeForManager(hooked).hasGetHook).toBe(true)
    expect(encodeContentTypeForManager(hooked)).not.toHaveProperty('hooks')
  })
})
