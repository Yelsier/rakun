import type { Db, Filter } from 'mongodb'
import { isDeepStrictEqual } from 'node:util'
import type { MongoOperationContext } from '../orm/mongoContext'
import { DbErrorTransaction } from '../orm/dbService'
import type { DomainEvent, EventRepository, JsonValue, TaskJob } from './types'
import type { EventLogInput } from '../eventLog/types'

export const DOMAIN_EVENTS_COLLECTION = '_rakun_domain_events'
export const TASK_JOBS_COLLECTION = '_rakun_task_jobs'
type Stored<T> = T & { _id: string }
type AuditEntry = EventLogInput & { deduplicationKey: string }
type StoredJob = Stored<TaskJob> & { auditPending?: AuditEntry[] }
const clean = <T>(value: Stored<T> | null): T | null => {
  if (!value) return null
  const { _id, auditPending, ...record } = value as Stored<T> & { auditPending?: unknown }
  return record as T
}

export const createEventIndexes = async (db: Db): Promise<void> => {
  await Promise.all([
    db.collection(DOMAIN_EVENTS_COLLECTION).createIndex({ type: 1, version: 1, occurredAt: -1 }),
    db.collection(DOMAIN_EVENTS_COLLECTION).createIndex({ correlationId: 1 }),
    db.collection(TASK_JOBS_COLLECTION).createIndex({ state: 1, availableAt: 1, leaseUntil: 1 }),
    db.collection(TASK_JOBS_COLLECTION).createIndex({ eventId: 1, subscriberId: 1 }),
    db.collection(TASK_JOBS_COLLECTION).createIndex({ scheduleId: 1, scheduledAt: 1 }),
    db.collection(TASK_JOBS_COLLECTION).createIndex({ 'auditPending.0': 1 }),
    db.collection(TASK_JOBS_COLLECTION).createIndex(
      { group: 1 },
      {
        unique: true,
        partialFilterExpression: { state: 'running', group: { $type: 'string' } },
      }
    ),
  ])
}

export const createMongoEventRepository = (
  db: Db,
  context?: MongoOperationContext
): EventRepository => {
  const events = () => db.collection<Stored<DomainEvent<JsonValue>>>(DOMAIN_EVENTS_COLLECTION)
  const jobs = () => db.collection<StoredJob>(TASK_JOBS_COLLECTION)
  const audit = (job: TaskJob, phase: string, now: Date, code?: string): AuditEntry => ({
    deduplicationKey: `task:${job.id}:${job.attempts.length}:${phase}`,
    type: `task.${phase}`,
    category: 'tasks',
    occurredAt: now,
    severity: phase === 'failed' || phase === 'expired' ? 'warning' : 'info',
    outcome:
      phase === 'completed'
        ? 'success'
        : phase === 'failed' || phase === 'expired'
          ? 'failure'
          : 'neutral',
    source: '@rakun-kit/core/events',
    ...(job.actor ? { actor: job.actor } : {}),
    ...(job.resource ? { resource: job.resource } : {}),
    ...(job.correlationId ? { correlationId: job.correlationId } : {}),
    data: {
      jobId: job.id,
      taskType: job.type,
      attempt: job.attempts.length,
      ...(job.eventId ? { eventId: job.eventId } : {}),
      ...(code ? { code } : {}),
    },
  })
  const opts = context?.session ? { session: context.session } : {}
  const ownership = (id: string, owner: string, now: Date): Filter<Stored<TaskJob>> => ({
    _id: id,
    owner,
    state: 'running',
    leaseUntil: { $gt: now },
    // Re-evaluate expiry at the server, including time spent waiting for database I/O.
    $expr: { $gt: ['$leaseUntil', '$$NOW'] },
  })
  return {
    async append(event) {
      if (!context?.session)
        throw new DbErrorTransaction(
          'unsupported-operation',
          'Domain events must be appended inside a transaction'
        )
      await events().insertOne({ ...event, _id: event.id }, opts)
    },
    async getEvent(id) {
      return clean(await events().findOne({ _id: id }, opts))
    },
    async enqueue(job) {
      if (!context?.session)
        throw new DbErrorTransaction(
          'unsupported-operation',
          'Tasks must be enqueued inside a transaction'
        )
      // An upsert plus the unique _id is also safe for concurrent enqueuers.
      await jobs().updateOne(
        { _id: job.id },
        { $setOnInsert: { ...job, _id: job.id } },
        { ...opts, upsert: true }
      )
      const saved = clean(await jobs().findOne({ _id: job.id }, opts))!
      if (
        saved.type !== job.type ||
        saved.version !== job.version ||
        !isDeepStrictEqual(saved.input, job.input)
      ) {
        throw new Error('Task id already belongs to a different command')
      }
      return saved
    },
    async getJob(id) {
      return clean(await jobs().findOne({ _id: id }, opts))
    },
    async listJobs(query) {
      const filter: Filter<Stored<TaskJob>> = {}
      if (query.states) filter.state = { $in: query.states }
      if (query.type) filter.type = query.type
      if (query.eventId) filter.eventId = query.eventId
      if (query.scheduleId) filter.scheduleId = query.scheduleId
      if (query.correlationId) filter.correlationId = query.correlationId
      if (query.resource) {
        filter['resource.type'] = query.resource.type
        if (query.resource.id) filter['resource.id'] = query.resource.id
      }
      if (query.from || query.to)
        filter.scheduledAt = {
          ...(query.from ? { $gte: query.from } : {}),
          ...(query.to ? { $lte: query.to } : {}),
        }
      return (
        await jobs()
          .find(filter, opts)
          .sort({ scheduledAt: -1, _id: -1 })
          .limit(Math.min(200, Math.max(1, query.limit ?? 50)))
          .toArray()
      ).map((value) => clean(value)!)
    },
    async claim({ now, owner, leaseMs, persistent }) {
      // Recover each abandoned attempt before assigning a new owner. Expired owners
      // cannot subsequently renew or settle it, even if they resume executing.
      const expired = await jobs()
        .find({ state: 'running', leaseUntil: { $lte: now } }, opts)
        .limit(100)
        .toArray()
      for (const job of expired) {
        const index = job.attempts.length - 1
        await jobs().updateOne(
          { _id: job._id, owner: job.owner, state: 'running', leaseUntil: { $lte: now } },
          {
            $set: {
              state: job.attempts.length >= job.maxAttempts ? 'failed' : 'pending',
              availableAt: now,
              ...(index >= 0
                ? {
                    [`attempts.${index}.finishedAt`]: now,
                    [`attempts.${index}.outcome`]: 'expired',
                    [`attempts.${index}.code`]: 'lease.expired',
                  }
                : {}),
              ...(job.attempts.length >= job.maxAttempts
                ? { finishedAt: now, errorCode: 'lease.expired' }
                : {}),
            },
            $unset: { owner: '', leaseUntil: '' },
            $push: { auditPending: audit(job, 'expired', now, 'lease.expired') },
          },
          opts
        )
      }
      const busyGroups = await jobs().distinct('group', { state: 'running' }, opts)
      const candidates = await jobs()
        .find(
          {
            state: 'pending',
            availableAt: { $lte: now },
            $or: [{ group: { $nin: busyGroups } }, { overlap: 'skip' }],
            ...(persistent ? {} : { persistent: false }),
          },
          opts
        )
        .sort({ availableAt: 1, _id: 1 })
        .limit(100)
        .toArray()
      for (const job of candidates) {
        if (job.deadline && job.deadline <= now) {
          await jobs().updateOne(
            { _id: job._id, state: 'pending', availableAt: job.availableAt },
            {
              $set: { state: 'skipped', finishedAt: now, errorCode: 'window.expired' },
              $push: { auditPending: audit(job, 'skipped', now, 'window.expired') },
            },
            opts
          )
          continue
        }
        if (job.group && (await jobs().findOne({ group: job.group, state: 'running' }, opts))) {
          if (job.overlap === 'skip')
            await jobs().updateOne(
              { _id: job._id, state: 'pending' },
              {
                $set: { state: 'skipped', finishedAt: now, errorCode: 'overlap.skipped' },
                $push: { auditPending: audit(job, 'skipped', now, 'overlap.skipped') },
              },
              opts
            )
          continue
        }
        try {
          const claimed = await jobs().findOneAndUpdate(
            {
              _id: job._id,
              state: 'pending',
              availableAt: job.availableAt,
              $expr: {
                $and: [
                  { $eq: [{ $size: '$attempts' }, job.attempts.length] },
                  {
                    $or: [
                      { $eq: [{ $type: '$deadline' }, 'missing'] },
                      { $gt: ['$deadline', '$$NOW'] },
                    ],
                  },
                ],
              },
            },
            {
              $set: {
                state: 'running',
                owner,
                leaseUntil: new Date(now.getTime() + leaseMs),
                startedAt: now,
              },
              $push: {
                attempts: { number: job.attempts.length + 1, startedAt: now },
                auditPending: audit(
                  {
                    ...job,
                    attempts: [
                      ...job.attempts,
                      { number: job.attempts.length + 1, startedAt: now },
                    ],
                  },
                  'attempted',
                  now
                ),
              },
            },
            { ...opts, returnDocument: 'after' }
          )
          if (claimed) return clean(claimed)
        } catch (error) {
          // A competing claimant acquired this overlap group first.
          if (!(error && typeof error === 'object' && 'code' in error && error.code === 11000))
            throw error
        }
      }
      return null
    },
    async renew({ id, owner, now, leaseUntil }) {
      return (
        (await jobs().updateOne(ownership(id, owner, now), { $set: { leaseUntil } }, opts))
          .matchedCount === 1
      )
    },
    async settle(input) {
      const job = await jobs().findOne(ownership(input.id, input.owner, input.now), opts)
      if (!job) return false
      const index = job.attempts.length - 1
      return (
        (
          await jobs().updateOne(
            ownership(input.id, input.owner, input.now),
            {
              $set: {
                state: input.state,
                [`attempts.${index}.finishedAt`]: input.now,
                [`attempts.${index}.outcome`]: input.state === 'pending' ? 'failed' : input.state,
                ...(input.code
                  ? { errorCode: input.code, [`attempts.${index}.code`]: input.code }
                  : {}),
                ...(input.result !== undefined ? { result: input.result } : {}),
                ...(input.state === 'pending'
                  ? { availableAt: input.availableAt ?? input.now }
                  : { finishedAt: input.now }),
              },
              $unset: { owner: '', leaseUntil: '', ...(!input.code ? { errorCode: '' } : {}) },
              $push: {
                auditPending: audit(
                  job,
                  input.state === 'pending' ? 'failed' : input.state,
                  input.now,
                  input.code
                ),
              },
            },
            opts
          )
        ).matchedCount === 1
      )
    },
    async cancel(id, now) {
      const job = await jobs().findOne({ _id: id, state: 'pending' }, opts)
      if (!job) return false
      return (
        (
          await jobs().updateOne(
            { _id: id, state: 'pending' },
            {
              $set: { state: 'cancelled', finishedAt: now },
              $push: { auditPending: audit(job, 'cancelled', now) },
            },
            opts
          )
        ).matchedCount === 1
      )
    },
    async retry(id, now) {
      // Keep the original delivery identity and history. Grant one further retry budget.
      const job = await jobs().findOne({ _id: id, state: 'failed' }, opts)
      if (!job) return false
      return (
        (
          await jobs().updateOne(
            { _id: id, state: 'failed', maxAttempts: job.maxAttempts },
            {
              $set: { state: 'pending', availableAt: now, maxAttempts: job.attempts.length + 1 },
              $unset: { finishedAt: '', errorCode: '', result: '' },
              $push: { auditPending: audit(job, 'retried', now) },
            },
            opts
          )
        ).matchedCount === 1
      )
    },
    async pendingAudit(limit) {
      const records = await jobs()
        .find({ 'auditPending.0': { $exists: true } }, opts)
        .limit(limit)
        .toArray()
      return records
        .flatMap((job) => (job.auditPending ?? []).map((event) => ({ jobId: job.id, event })))
        .slice(0, limit)
    },
    async acknowledgeAudit(jobId, deduplicationKey) {
      await jobs().updateOne(
        { _id: jobId },
        { $pull: { auditPending: { deduplicationKey } } },
        opts
      )
    },
    async health(now) {
      const pending = await jobs().countDocuments({ state: { $in: ['pending', 'running'] } }, opts)
      const failed = await jobs().countDocuments({ state: 'failed' }, opts)
      const oldest = await jobs()
        .find({ state: 'pending', availableAt: { $lte: now } }, opts)
        .sort({ availableAt: 1 })
        .limit(1)
        .next()
      return { pending, failed, ...(oldest ? { oldestPendingAt: oldest.availableAt } : {}) }
    },
  }
}
