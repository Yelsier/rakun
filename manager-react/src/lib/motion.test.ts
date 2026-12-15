import { afterEach, expect, test } from 'bun:test'

import { getScrollBehavior } from './motion'

const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')

afterEach(() => {
  if (windowDescriptor) {
    Object.defineProperty(globalThis, 'window', windowDescriptor)
  } else {
    Reflect.deleteProperty(globalThis, 'window')
  }
})

test('scroll responds to a preference changed during the session', () => {
  let reduced = false
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { matchMedia: () => ({ matches: reduced }) },
  })
  expect(getScrollBehavior()).toBe('smooth')
  expect(getScrollBehavior('auto')).toBe('auto')
  reduced = true
  expect(getScrollBehavior()).toBe('auto')
  expect(getScrollBehavior('smooth')).toBe('auto')
  reduced = false
  expect(getScrollBehavior()).toBe('smooth')
})
