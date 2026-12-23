import { expect, test } from 'bun:test'

import { createMemoryProfilerService } from './service'
import type {
  MemoryProfilerAdapter,
  MemoryProfilerMetrics,
  MemoryProfilerSession,
  MemoryProfilerSessionDetail,
} from './types'

const metrics = (rssBytes: number): MemoryProfilerMetrics => ({
  arrayBuffersBytes: 0,
  collaborationAdapterBytes: 0,
  collaborationHydratedRooms: 0,
  collaborationPersistedRooms: 0,
  compressedAssetCacheBytes: 0,
  compressedAssetCacheEntries: 0,
  externalBytes: 0,
  jsHeapBytes: 0,
  mongoConnections: 0,
  pendingRequests: 0,
  pendingWebSockets: 0,
  realtimeSubscribers: 0,
  routeCacheBytes: 0,
  routeCacheEntries: 0,
  rssBytes,
  rssMinusJsHeapBytes: 0,
})

test('memory profiler persists, stops, and deletes a sampled session', async () => {
  const sessions = new Map<string, MemoryProfilerSessionDetail>()
  let recoveredRuntime: string | undefined
  const adapter: MemoryProfilerAdapter = {
    async createSession(input) {
      const session: MemoryProfilerSessionDetail = {
        id: 'session-1',
        runtimeId: input.runtimeId,
        sampleCount: 0,
        sampleIntervalMs: input.sampleIntervalMs,
        startedAt: input.startedAt,
        status: 'running',
        samples: [],
      }
      sessions.set(session.id, session)
      return session
    },
    async appendSample({ sessionId, sample }) {
      const session = sessions.get(sessionId)
      if (!session) return
      session.samples.push(sample)
      session.sampleCount += 1
      session.latestSample = sample
    },
    async deleteSession(sessionId) {
      return sessions.delete(sessionId)
    },
    async getSession(sessionId) {
      return sessions.get(sessionId)
    },
    async interruptRunningSessions({ runtimeId }) {
      recoveredRuntime = runtimeId
    },
    async listSessions() {
      return { items: Array.from(sessions.values()) }
    },
    async stopSession({ sessionId, status, stoppedAt }) {
      const session = sessions.get(sessionId)
      if (!session) return undefined
      session.status = status
      session.stoppedAt = stoppedAt
      return session
    },
  }
  let rssBytes = 100
  const service = createMemoryProfilerService(
    {
      collect: () => metrics(++rssBytes),
      runtimeId: 'bun-test',
      sampleIntervalMs: 1_000,
    },
    adapter
  )

  const started = await service.start()
  expect(recoveredRuntime).toBe('bun-test')
  expect(started.status).toBe('running')
  expect(started.sampleCount).toBe(1)
  expect(started.latestSample?.metrics.rssBytes).toBe(101)

  const stopped = await service.stop(started.id)
  expect(stopped?.status).toBe('stopped')
  expect(await service.getActiveSession()).toBeUndefined()
  expect((await service.list()).items).toHaveLength(1)

  expect(await service.delete(started.id)).toBe(true)
  expect((await service.list()).items).toHaveLength(0)
})
