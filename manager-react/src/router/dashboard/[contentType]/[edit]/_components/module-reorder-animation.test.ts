import { afterEach, describe, expect, test } from 'bun:test'

import { capturePositions, playFlip } from './module-reorder-animation'

const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
let reducedMotion = false

const setMotionPreference = (reduced: boolean) => {
  reducedMotion = reduced
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      matchMedia: () => ({ matches: reducedMotion }),
    },
  })
}

afterEach(() => {
  if (windowDescriptor) {
    Object.defineProperty(globalThis, 'window', windowDescriptor)
  } else {
    Reflect.deleteProperty(globalThis, 'window')
  }
})

const createElement = (key: string, log: string[] = []) => {
  let top = 0
  let offset = 0
  const animations: { cancelled: boolean; keyframes: Keyframe[] }[] = []
  const element = {
    dataset: { key },
    getBoundingClientRect: () => {
      log.push(`read:${key}`)
      return { top: top + offset, left: 0 } as DOMRect
    },
    animate: (keyframes: Keyframe[]) => {
      log.push(`animate:${key}`)
      const state = { cancelled: false, keyframes }
      animations.push(state)
      const listeners: Record<string, () => void> = {}
      return {
        cancel: () => {
          log.push(`cancel:${key}`)
          state.cancelled = true
          offset = 0
          listeners.cancel?.()
        },
        addEventListener: (event: string, listener: () => void) => {
          listeners[event] = listener
        },
      } as unknown as Animation
    },
  } as unknown as HTMLElement
  return {
    element,
    animations,
    moveTo: (value: number) => {
      top = value
    },
    setVisualOffset: (value: number) => {
      offset = value
    },
  }
}

const getKey = (element: HTMLElement) => element.dataset.key

describe('module reorder motion', () => {
  test('retargets from the interrupted visual position to the untransformed layout', () => {
    setMotionPreference(false)
    const item = createElement('a')
    const elements = [item.element]
    const first = capturePositions(elements, getKey)
    item.moveTo(100)
    playFlip(first, elements, getKey)
    expect(item.animations[0].keyframes[0].transform).toBe('translate(0px, -100px)')

    item.setVisualOffset(-50)
    const interrupted = capturePositions(elements, getKey)
    item.moveTo(200)
    playFlip(interrupted, elements, getKey)

    expect(item.animations[0].cancelled).toBe(true)
    expect(item.animations[1].keyframes[0].transform).toBe('translate(0px, -150px)')
    expect(item.animations[1].keyframes[1].transform).toBe('translate(0, 0)')
  })

  test('cancels previous effects and batches destination reads before replacement writes', () => {
    setMotionPreference(false)
    const log: string[] = []
    const a = createElement('a', log)
    const b = createElement('b', log)
    const elements = [a.element, b.element]
    const first = capturePositions(elements, getKey)
    a.moveTo(100)
    b.moveTo(200)
    playFlip(first, elements, getKey)
    log.length = 0
    playFlip(first, elements, getKey)
    expect(log).toEqual([
      'cancel:a',
      'cancel:b',
      'read:a',
      'read:b',
      'animate:a',
      'animate:b',
    ])
  })

  test('checks reduced motion on every action and clears an interrupted effect', () => {
    setMotionPreference(false)
    const item = createElement('a')
    const elements = [item.element]
    const first = capturePositions(elements, getKey)
    item.moveTo(100)
    playFlip(first, elements, getKey)

    setMotionPreference(true)
    item.moveTo(200)
    playFlip(first, elements, getKey)
    expect(item.animations[0].cancelled).toBe(true)
    expect(item.animations).toHaveLength(1)
    expect(item.element.getBoundingClientRect().top).toBe(200)

    setMotionPreference(false)
    playFlip(first, elements, getKey)
    expect(item.animations).toHaveLength(2)
  })
})
