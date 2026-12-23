import type { RealtimeMetadata, RealtimeProvider } from './types'

const normalizeInterval = (value: number | undefined): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 250 ? Math.round(value) : 3_000

export const DEFAULT_SSE_ENDPOINT = '/realtime'

const eventRealtime = (metadata: RealtimeMetadata): RealtimeProvider => {
  const listeners = new Map<string, Set<() => void>>()

  return {
    diagnostics: () => ({
      subscribers: Array.from(listeners.values()).reduce(
        (total, topicListeners) => total + topicListeners.size,
        0
      ),
      topics: listeners.size,
    }),
    metadata,
    subscribe(topic, onChange) {
      const topicListeners = listeners.get(topic) ?? new Set<() => void>()
      topicListeners.add(onChange)
      listeners.set(topic, topicListeners)

      return () => {
        topicListeners.delete(onChange)
        if (topicListeners.size === 0) listeners.delete(topic)
      }
    },
    publish(topic) {
      for (const listener of listeners.get(topic) ?? []) {
        try {
          listener()
        } catch {
          // A stale connection must not block other subscribers or the mutation.
        }
      }
    },
  }
}

export const pollingRealtime = (options: { intervalMs?: number } = {}): RealtimeProvider => {
  const intervalMs = normalizeInterval(options.intervalMs)
  let subscribers = 0
  return {
    diagnostics: () => ({ subscribers }),
    metadata: { transport: 'polling', intervalMs },
    subscribe(_topic, onChange, subscriptionOptions) {
      subscribers += 1
      const timer = setInterval(
        onChange,
        normalizeInterval(subscriptionOptions?.intervalMs ?? intervalMs)
      )
      let active = true
      return () => {
        if (!active) return
        active = false
        subscribers -= 1
        clearInterval(timer)
      }
    },
    publish() {
      // Polling consumers discover changes on their next scheduled refresh.
    },
  }
}

export const sseRealtime = (options: { endpoint?: string } = {}): RealtimeProvider =>
  eventRealtime({ transport: 'sse', endpoint: options.endpoint ?? DEFAULT_SSE_ENDPOINT })

export const realtimeFromMetadata = (metadata: RealtimeMetadata): RealtimeProvider => {
  if (metadata.transport === 'sse') {
    return sseRealtime({ endpoint: metadata.endpoint })
  }
  return pollingRealtime({ intervalMs: metadata.intervalMs })
}
