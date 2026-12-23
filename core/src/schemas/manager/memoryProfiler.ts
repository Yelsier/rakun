import { z } from 'zod'

const memoryProfilerMetrics = z.object({
  arrayBuffersBytes: z.number().nonnegative(),
  collaborationAdapterBytes: z.number().nonnegative(),
  collaborationHydratedRooms: z.number().int().nonnegative(),
  collaborationPersistedRooms: z.number().int().nonnegative(),
  compressedAssetCacheBytes: z.number().nonnegative(),
  compressedAssetCacheEntries: z.number().int().nonnegative(),
  externalBytes: z.number().nonnegative(),
  jsHeapBytes: z.number().nonnegative(),
  mongoConnections: z.number().int().nonnegative(),
  pendingRequests: z.number().int().nonnegative(),
  pendingWebSockets: z.number().int().nonnegative(),
  realtimeSubscribers: z.number().int().nonnegative(),
  routeCacheBytes: z.number().nonnegative(),
  routeCacheEntries: z.number().int().nonnegative(),
  rssBytes: z.number().nonnegative(),
  rssMinusJsHeapBytes: z.number().nonnegative(),
})

const memoryProfilerSample = z.object({
  capturedAt: z.iso.datetime(),
  metrics: memoryProfilerMetrics,
})

export const memoryProfilerSessionSummaryOutput = z.object({
  id: z.string(),
  runtimeId: z.string(),
  startedAt: z.iso.datetime(),
  stoppedAt: z.iso.datetime().optional(),
  status: z.enum(['running', 'stopped', 'interrupted']),
  sampleCount: z.number().int().nonnegative(),
  sampleIntervalMs: z.number().int().positive(),
  latestSample: memoryProfilerSample.optional(),
})

export const getMemoryProfilerSessionInput = z.object({
  id: z.string().min(1),
  sampleLimit: z.number().int().min(1).max(10_000).default(1_000),
})

export const memoryProfilerSessionOutput = memoryProfilerSessionSummaryOutput.extend({
  samples: z.array(memoryProfilerSample),
})

export const memoryProfilerStatusOutput = z.object({
  available: z.boolean(),
  activeSession: memoryProfilerSessionSummaryOutput.optional(),
})

export const listMemoryProfilerSessionsOutput = z.object({
  items: z.array(memoryProfilerSessionSummaryOutput),
})

export const memoryProfilerSessionIdInput = z.object({ id: z.string().min(1) })

export const deleteMemoryProfilerSessionOutput = z.object({ deleted: z.boolean() })

export type MemoryProfilerSessionOutput = z.infer<typeof memoryProfilerSessionOutput>
