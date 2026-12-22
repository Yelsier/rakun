export const MEMORY_PROFILER_READ_PERMISSION = 'system.memoryProfiler.read'
export const MEMORY_PROFILER_MANAGE_PERMISSION = 'system.memoryProfiler.manage'

export type MemoryProfilerMetrics = {
  arrayBuffersBytes: number
  collaborationAdapterBytes: number
  collaborationHydratedRooms: number
  collaborationPersistedRooms: number
  compressedAssetCacheBytes: number
  compressedAssetCacheEntries: number
  externalBytes: number
  jsHeapBytes: number
  mongoConnections: number
  pendingRequests: number
  pendingWebSockets: number
  realtimeSubscribers: number
  routeCacheBytes: number
  routeCacheEntries: number
  rssBytes: number
  rssMinusJsHeapBytes: number
}

export type MemoryProfilerSessionStatus = 'running' | 'stopped' | 'interrupted'

export type MemoryProfilerSample = {
  capturedAt: Date
  metrics: MemoryProfilerMetrics
}

export type MemoryProfilerSession = {
  id: string
  runtimeId: string
  startedAt: Date
  stoppedAt?: Date
  status: MemoryProfilerSessionStatus
  sampleCount: number
  sampleIntervalMs: number
  latestSample?: MemoryProfilerSample
}

export type MemoryProfilerSessionPage = {
  items: MemoryProfilerSession[]
}

export type MemoryProfilerSessionDetail = MemoryProfilerSession & {
  samples: MemoryProfilerSample[]
}

export type MemoryProfilerAdapter = {
  createSession: (input: {
    runtimeId: string
    startedAt: Date
    sampleIntervalMs: number
  }) => Promise<MemoryProfilerSession>
  appendSample: (input: { sessionId: string; sample: MemoryProfilerSample }) => Promise<void>
  deleteSession: (sessionId: string) => Promise<boolean>
  getSession: (
    sessionId: string,
    sampleLimit: number
  ) => Promise<MemoryProfilerSessionDetail | undefined>
  interruptRunningSessions: (input: { runtimeId: string; stoppedAt: Date }) => Promise<void>
  listSessions: (limit: number) => Promise<MemoryProfilerSessionPage>
  stopSession: (input: {
    sessionId: string
    status: Extract<MemoryProfilerSessionStatus, 'stopped' | 'interrupted'>
    stoppedAt: Date
  }) => Promise<MemoryProfilerSession | undefined>
}

export type MemoryProfilerConfig = {
  /** Capture a lightweight memory sample from the hosting runtime. */
  collect: () => Promise<MemoryProfilerMetrics> | MemoryProfilerMetrics
  /** A stable deployment/replica identifier used to recover interrupted sessions. */
  runtimeId: string
  /** Sampling frequency. Defaults to 5 seconds and must be at least 1 second. */
  sampleIntervalMs?: number
}

export type MemoryProfilerService = {
  delete: (sessionId: string) => Promise<boolean>
  dispose: () => void
  get: (sessionId: string, sampleLimit?: number) => Promise<MemoryProfilerSessionDetail | undefined>
  getActiveSession: () => Promise<MemoryProfilerSession | undefined>
  list: (limit?: number) => Promise<MemoryProfilerSessionPage>
  start: () => Promise<MemoryProfilerSession>
  stop: (sessionId: string) => Promise<MemoryProfilerSession | undefined>
}
