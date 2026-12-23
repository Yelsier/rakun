import { describe, expect, test } from 'bun:test'

import { normalizeOptionalLinkState, transformLinkDefaultData } from './linkValue'

describe('link field default values', () => {
  test('normalizes persisted legacy URLs to titled direct links', () => {
    expect(transformLinkDefaultData('/docs/')).toEqual({
      href: '/docs/',
      title: '',
    })
  })

  test('normalizes legacy URLs inside translated values', () => {
    expect(
      transformLinkDefaultData({
        _tag: 'Translatable',
        en: '/docs/',
        es: { href: '/documentacion/', title: 'Docs' },
      })
    ).toEqual({
      _tag: 'Translatable',
      en: { href: '/docs/', title: '' },
      es: { href: '/documentacion/', title: 'Docs' },
    })
  })
})

describe('optional link working values', () => {
  test('treats a completely empty link as an unfilled optional field', () => {
    expect(normalizeOptionalLinkState({ href: '', title: '' })).toBeNull()
  })

  test('keeps partially edited links and internal references intact', () => {
    const titleOnly = { href: '', title: 'Contact' }
    const destinationOnly = { href: '/contact', title: '' }
    const internal = { routeId: 'route', contentTypeId: 'page', title: '' }
    expect(normalizeOptionalLinkState(titleOnly)).toEqual(titleOnly)
    expect(normalizeOptionalLinkState(destinationOnly)).toEqual(destinationOnly)
    expect(normalizeOptionalLinkState(internal)).toEqual(internal)
  })

  test('drops empty translations while preserving populated locales', () => {
    expect(
      normalizeOptionalLinkState({
        _tag: 'Translatable',
        en: { href: '', title: '' },
        es: { href: '/contacto', title: 'Contacto' },
      })
    ).toEqual({
      _tag: 'Translatable',
      es: { href: '/contacto', title: 'Contacto' },
    })
    expect(
      normalizeOptionalLinkState({
        _tag: 'Translatable',
        en: { href: '', title: '' },
      })
    ).toBeNull()
  })
})
