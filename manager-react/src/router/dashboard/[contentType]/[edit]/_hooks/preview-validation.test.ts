import { describe, expect, test } from 'bun:test'

import { shouldDeferPreviewError } from './preview-validation'

const validation = { key: 'VALIDATION', cause: { errors: [] } }

describe('preview validation feedback', () => {
  test('waits for valid working content during automatic updates', () => {
    expect(shouldDeferPreviewError(validation, true)).toBe(true)
    expect(shouldDeferPreviewError({ appError: validation }, true)).toBe(true)
  })

  test('keeps explicit preview validation visible', () => {
    expect(shouldDeferPreviewError(validation, false)).toBe(false)
    expect(shouldDeferPreviewError({ appError: validation }, false)).toBe(false)
  })

  test('keeps infrastructure, permissions and configuration failures visible', () => {
    for (const key of [
      'INTERNAL',
      'AUTH_REQUIRED',
      'FORBIDDEN',
      'NOT_FOUND',
      'FEATURE_UNSUPPORTED',
    ]) {
      expect(shouldDeferPreviewError({ key, cause: {} }, true)).toBe(false)
    }
    expect(shouldDeferPreviewError(new TypeError('Failed to fetch'), true)).toBe(false)
    expect(shouldDeferPreviewError({ status: 400 }, true)).toBe(false)
    expect(shouldDeferPreviewError(null, true)).toBe(false)
  })
})
