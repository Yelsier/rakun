import { describe, expect, test } from 'bun:test'

import { hasRequiredTranslation, isPrimitiveData } from '.'

describe('field default data', () => {
  test('does not treat null as a primitive field value', () => {
    expect(isPrimitiveData(null as never)).toBe(false)
    expect(isPrimitiveData(undefined)).toBe(false)
    expect(isPrimitiveData('')).toBe(true)
    expect(isPrimitiveData(0)).toBe(true)
    expect(isPrimitiveData(false)).toBe(true)
  })
})

describe('required translated fields', () => {
  test('does not count the translation tag or blank values as content', () => {
    expect(hasRequiredTranslation({ _tag: 'Translatable' }, '')).toBe(false)
    expect(hasRequiredTranslation({ _tag: 'Translatable', en: '', es: '  ' }, '')).toBe(false)
  })

  test('accepts a value in another locale without requiring every locale', () => {
    expect(hasRequiredTranslation({ _tag: 'Translatable', en: '', es: 'Inicio' }, '')).toBe(true)
  })

  test('preserves valid zero and false values', () => {
    expect(hasRequiredTranslation({ _tag: 'Translatable', en: 0 }, undefined)).toBe(true)
    expect(hasRequiredTranslation({ _tag: 'Translatable', en: false }, undefined)).toBe(true)
  })
})
