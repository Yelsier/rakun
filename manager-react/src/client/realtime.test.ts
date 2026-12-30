import { describe, expect, test } from 'bun:test'

import { realtimeFromMetadata, resolveRealtimeMetadata, sseRealtime } from './realtime'

describe('realtimeFromMetadata', () => {
  test('creates the transport declared by server metadata', () => {
    expect(
      realtimeFromMetadata({
        transport: 'polling',
        intervalMs: 4_000,
      }).metadata
    ).toEqual({ transport: 'polling', intervalMs: 4_000 })

    expect(
      realtimeFromMetadata({
        transport: 'sse',
        endpoint: '/api/realtime/events',
      }).metadata
    ).toEqual({ transport: 'sse', endpoint: '/api/realtime/events' })
  })

  test('resolves transport endpoints against the manager API base URL', () => {
    expect(resolveRealtimeMetadata(sseRealtime().metadata, '/api/rakun')).toEqual({
      transport: 'sse',
      endpoint: '/api/rakun/realtime',
    })

    expect(
      resolveRealtimeMetadata({ transport: 'sse', endpoint: 'realtime/events' }, '/api/rakun')
    ).toEqual({ transport: 'sse', endpoint: '/api/rakun/realtime/events' })

    expect(
      resolveRealtimeMetadata({ transport: 'sse', endpoint: '/realtime?token=test' }, '/api')
    ).toEqual({ transport: 'sse', endpoint: '/api/realtime?token=test' })

    expect(
      resolveRealtimeMetadata(
        { transport: 'sse', endpoint: '/api/rakun/realtime' },
        'https://cms.example.com/api/rakun'
      )
    ).toEqual({
      transport: 'sse',
      endpoint: 'https://cms.example.com/api/rakun/realtime',
    })
  })

  test('multiplexes SSE topics and refreshes once the connection is ready', async () => {
    const originalEventSource = globalThis.EventSource
    let source: FakeEventSource | undefined
    let sourceCount = 0

    class FakeEventSource {
      closed = false
      listeners = new Map<string, Set<(event?: { data?: string }) => void>>()
      url: string

      constructor(url: string) {
        sourceCount += 1
        source = this
        this.url = url
      }

      addEventListener(name: string, listener: (event?: { data?: string }) => void) {
        const listeners = this.listeners.get(name) ?? new Set<(event?: { data?: string }) => void>()
        listeners.add(listener)
        this.listeners.set(name, listeners)
      }

      emit(name: string, event?: { data?: string }) {
        for (const listener of this.listeners.get(name) ?? []) listener(event)
      }

      close() {
        this.closed = true
      }
    }

    Object.defineProperty(globalThis, 'EventSource', {
      configurable: true,
      value: FakeEventSource,
    })

    try {
      let contentRefreshes = 0
      let localeRefreshes = 0
      const realtime = sseRealtime({ endpoint: '/api/realtime' })
      const unsubscribeContent = realtime.subscribe(
        'content:1',
        () => {
          contentRefreshes += 1
        },
        { presenceClientId: 'tab-1' },
      )
      const unsubscribeLocale = realtime.subscribe('locales:1', () => {
        localeRefreshes += 1
      })

      await Promise.resolve()

      source?.emit('open')
      expect(sourceCount).toBe(1)
      expect(source?.url).toContain('topic=content%3A1')
      expect(source?.url).toContain('topic=locales%3A1')
      expect(source?.url).toContain(
        `presence=${encodeURIComponent(JSON.stringify(['content:1', 'tab-1']))}`,
      )
      expect(contentRefreshes).toBe(1)
      expect(localeRefreshes).toBe(1)

      source?.emit('message', {
        data: JSON.stringify({ topic: 'content:1' }),
      })
      expect(contentRefreshes).toBe(2)
      expect(localeRefreshes).toBe(1)

      const previousSource = source
      const unsubscribeSecondTab = realtime.subscribe(
        'content:1',
        () => undefined,
        { presenceClientId: 'tab-2' },
      )
      await Promise.resolve()
      expect(sourceCount).toBe(2)
      expect(previousSource?.closed).toBe(false)
      source?.emit('open')
      expect(previousSource?.closed).toBe(true)

      unsubscribeContent()
      const sourceWithFirstTab = source
      await Promise.resolve()
      expect(sourceCount).toBe(3)
      expect(sourceWithFirstTab?.closed).toBe(false)
      expect(source?.url).toContain(
        `presence=${encodeURIComponent(JSON.stringify(['content:1', 'tab-2']))}`,
      )
      source?.emit('open')
      expect(sourceWithFirstTab?.closed).toBe(true)

      unsubscribeSecondTab()
      unsubscribeLocale()
      await Promise.resolve()
      expect(source?.closed).toBe(true)
    } finally {
      Object.defineProperty(globalThis, 'EventSource', {
        configurable: true,
        value: originalEventSource,
      })
    }
  })

  test('keeps Personal and organization subscriptions on separate authenticated SSE connections', async () => {
    const originalEventSource = globalThis.EventSource
    const sources: FakeEventSource[] = []
    class FakeEventSource {
      closed = false
      listeners = new Map<string, () => void>()
      constructor(readonly url: string) {
        sources.push(this)
      }
      addEventListener(name: string, listener: () => void) {
        this.listeners.set(name, listener)
      }
      close() {
        this.closed = true
      }
    }
    Object.defineProperty(globalThis, 'EventSource', {
      configurable: true,
      value: FakeEventSource,
    })
    const stops: Array<() => void> = []
    try {
      const acme = '111111111111111111111111'
      const beta = '222222222222222222222222'
      const personalTopic = JSON.stringify(['manager-notifications'])
      const acmeTopic = JSON.stringify(['tenant', acme, 'locale-variants', 'Product'])
      const betaTopic = JSON.stringify(['tenant', beta, 'locale-variants', 'Product'])
      const refreshes = [0, 0, 0]
      const realtime = sseRealtime({ endpoint: 'https://cms.example.test/api/realtime?token=fixture' })
      for (const [index, topic] of [personalTopic, acmeTopic, betaTopic].entries()) {
        stops.push(realtime.subscribe(topic, () => { refreshes[index] += 1 }))
      }
      stops.push(realtime.subscribe(acmeTopic, () => undefined, { presenceClientId: 'tab-1' }))
      await Promise.resolve()

      expect(sources).toHaveLength(3)
      for (const [index, tenantId] of [undefined, acme, beta].entries()) {
        const url = new URL(sources[index].url)
        expect(url.origin).toBe('https://cms.example.test')
        expect(url.searchParams.get('token')).toBe('fixture')
        expect(url.searchParams.get('tenantId')).toBe(tenantId ?? null)
        expect(url.searchParams.getAll('topic')).toEqual([personalTopic, acmeTopic, betaTopic].slice(index, index + 1))
      }
      expect(new URL(sources[1].url).searchParams.get('presence')).toBe(JSON.stringify([acmeTopic, 'tab-1']))
      sources[1].listeners.get('open')?.()
      expect(refreshes).toEqual([0, 1, 0])

      stops[0]()
      stops[0]()
      await Promise.resolve()
      expect(sources[0].closed).toBe(true)
      expect(sources[1].closed).toBe(false)
      expect(sources[2].closed).toBe(false)
    } finally {
      for (const stop of stops) stop()
      await Promise.resolve()
      Object.defineProperty(globalThis, 'EventSource', {
        configurable: true,
        value: originalEventSource,
      })
    }
  })
})
