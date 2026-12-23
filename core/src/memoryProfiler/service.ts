import { Logger } from '../lib/Logger'

import type {
  MemoryProfilerAdapter,
  MemoryProfilerConfig,
  MemoryProfilerService,
  MemoryProfilerSession,
} from './types'

const DEFAULT_SAMPLE_INTERVAL_MS = 5_000
const DEFAULT_SAMPLE_LIMIT = 1_000
const DEFAULT_SESSION_LIMIT = 100

const getSampleInterval = (value: number | undefined): number => {
  const interval = value ?? DEFAULT_SAMPLE_INTERVAL_MS
  if (!Number.isSafeInteger(interval) || interval < 1_000) {
    throw new Error('memoryProfiler.sampleIntervalMs must be an integer of at least 1000.')
  }
  return interval
}

export const createMemoryProfilerService = (
  config: MemoryProfilerConfig,
  adapter: MemoryProfilerAdapter
): MemoryProfilerService => {
  const sampleIntervalMs = getSampleInterval(config.sampleIntervalMs)
  let activeSessionId: string | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  let recovery: Promise<void> | undefined
  let sampling: Promise<void> = Promise.resolve()

  const ensureRecovered = async () => {
    recovery ??= adapter.interruptRunningSessions({
      runtimeId: config.runtimeId,
      stoppedAt: new Date(),
    })
    await recovery
  }

  const clearTimer = () => {
    if (timer) clearInterval(timer)
    timer = undefined
  }

  const capture = async (sessionId: string) => {
    try {
      const metrics = await config.collect()
      await adapter.appendSample({ sessionId, sample: { capturedAt: new Date(), metrics } })
    } catch (error) {
      Logger?.error?.('Memory profiler sample failed', { error: String(error) })
    }
  }

  const enqueueCapture = (sessionId: string) => {
    sampling = sampling.then(async () => await capture(sessionId))
    return sampling
  }

  return {
    async delete(sessionId) {
      await ensureRecovered()
      if (activeSessionId === sessionId) {
        clearTimer()
        activeSessionId = undefined
      }
      await sampling
      return await adapter.deleteSession(sessionId)
    },

    dispose() {
      clearTimer()
      activeSessionId = undefined
    },

    async get(sessionId, sampleLimit = DEFAULT_SAMPLE_LIMIT) {
      await ensureRecovered()
      return await adapter.getSession(sessionId, sampleLimit)
    },

    async getActiveSession() {
      await ensureRecovered()
      return activeSessionId
        ? await adapter.getSession(activeSessionId, 1).then((session) => session)
        : undefined
    },

    async list(limit = DEFAULT_SESSION_LIMIT) {
      await ensureRecovered()
      return await adapter.listSessions(limit)
    },

    async start() {
      await ensureRecovered()
      if (activeSessionId) {
        return await adapter.getSession(activeSessionId, 1).then((session) => {
          if (!session) throw new Error('Active memory profiler session no longer exists.')
          return session
        })
      }
      const session = await adapter.createSession({
        runtimeId: config.runtimeId,
        startedAt: new Date(),
        sampleIntervalMs,
      })
      activeSessionId = session.id
      await enqueueCapture(session.id)
      timer = setInterval(() => {
        if (activeSessionId === session.id) void enqueueCapture(session.id)
      }, sampleIntervalMs)
      timer.unref?.()
      return (await adapter.getSession(session.id, 1)) ?? session
    },

    async stop(sessionId) {
      await ensureRecovered()
      if (activeSessionId === sessionId) {
        clearTimer()
        activeSessionId = undefined
      }
      await sampling
      return await adapter.stopSession({ sessionId, status: 'stopped', stoppedAt: new Date() })
    },
  }
}
