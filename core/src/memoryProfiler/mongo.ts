import type { Db, Document } from 'mongodb'

import { getMongoDB } from '../orm/mongodbPeer'
import type {
  MemoryProfilerAdapter,
  MemoryProfilerSample,
  MemoryProfilerSession,
  MemoryProfilerSessionDetail,
  MemoryProfilerSessionStatus,
} from './types'

export const MEMORY_PROFILER_SESSIONS_COLLECTION = 'RakunMemoryProfilerSession'
export const MEMORY_PROFILER_SAMPLES_COLLECTION = 'RakunMemoryProfilerSample'

const toSession = (document: Document): MemoryProfilerSession => ({
  id: String(document._id),
  runtimeId: document.runtimeId,
  startedAt: document.startedAt,
  ...(document.stoppedAt instanceof Date ? { stoppedAt: document.stoppedAt } : {}),
  status: document.status as MemoryProfilerSessionStatus,
  sampleCount: document.sampleCount,
  sampleIntervalMs: document.sampleIntervalMs,
  ...(document.latestSample
    ? {
        latestSample: {
          capturedAt: document.latestSample.capturedAt,
          metrics: document.latestSample.metrics,
        },
      }
    : {}),
})

const getObjectId = (id: string) => {
  const { ObjectId } = getMongoDB()
  return ObjectId.isValid(id) ? new ObjectId(id) : undefined
}

export const createMongoMemoryProfilerAdapter = (db: Db): MemoryProfilerAdapter => ({
  async createSession(input) {
    const document = {
      runtimeId: input.runtimeId,
      startedAt: input.startedAt,
      status: 'running' as const,
      sampleCount: 0,
      sampleIntervalMs: input.sampleIntervalMs,
    }
    const result = await db.collection(MEMORY_PROFILER_SESSIONS_COLLECTION).insertOne(document)
    return { id: String(result.insertedId), ...document }
  },

  async appendSample({ sessionId, sample }) {
    const id = getObjectId(sessionId)
    if (!id) return
    await Promise.all([
      db.collection(MEMORY_PROFILER_SAMPLES_COLLECTION).insertOne({
        sessionId: id,
        capturedAt: sample.capturedAt,
        metrics: sample.metrics,
      }),
      db.collection(MEMORY_PROFILER_SESSIONS_COLLECTION).updateOne(
        { _id: id, status: 'running' },
        {
          $inc: { sampleCount: 1 },
          $set: { latestSample: sample },
        }
      ),
    ])
  },

  async deleteSession(sessionId) {
    const id = getObjectId(sessionId)
    if (!id) return false
    const result = await db.collection(MEMORY_PROFILER_SESSIONS_COLLECTION).deleteOne({ _id: id })
    if (result.deletedCount > 0) {
      await db.collection(MEMORY_PROFILER_SAMPLES_COLLECTION).deleteMany({ sessionId: id })
    }
    return result.deletedCount > 0
  },

  async getSession(sessionId, sampleLimit) {
    const id = getObjectId(sessionId)
    if (!id) return undefined
    const [session, samples] = await Promise.all([
      db.collection(MEMORY_PROFILER_SESSIONS_COLLECTION).findOne({ _id: id }),
      db
        .collection(MEMORY_PROFILER_SAMPLES_COLLECTION)
        .find({ sessionId: id })
        .sort({ capturedAt: -1, _id: -1 })
        .limit(sampleLimit)
        .toArray(),
    ])
    if (!session) return undefined
    return {
      ...toSession(session),
      samples: samples.reverse().map((sample) => ({
        capturedAt: sample.capturedAt as Date,
        metrics: sample.metrics as MemoryProfilerSample['metrics'],
      })),
    } satisfies MemoryProfilerSessionDetail
  },

  async interruptRunningSessions({ runtimeId, stoppedAt }) {
    await db
      .collection(MEMORY_PROFILER_SESSIONS_COLLECTION)
      .updateMany({ runtimeId, status: 'running' }, { $set: { status: 'interrupted', stoppedAt } })
  },

  async listSessions(limit) {
    const sessions = await db
      .collection(MEMORY_PROFILER_SESSIONS_COLLECTION)
      .find({})
      .sort({ startedAt: -1, _id: -1 })
      .limit(limit)
      .toArray()
    return { items: sessions.map(toSession) }
  },

  async stopSession({ sessionId, status, stoppedAt }) {
    const id = getObjectId(sessionId)
    if (!id) return undefined
    const result = await db
      .collection(MEMORY_PROFILER_SESSIONS_COLLECTION)
      .findOneAndUpdate(
        { _id: id, status: 'running' },
        { $set: { status, stoppedAt } },
        { returnDocument: 'after' }
      )
    return result ? toSession(result) : undefined
  },
})
