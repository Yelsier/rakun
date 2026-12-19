import type { Db, Filter } from 'mongodb'
import { isDeepStrictEqual } from 'node:util'
import type { MongoOperationContext } from '../orm/mongoContext'
import { DbErrorTransaction } from '../orm/dbService'
import type { DomainEvent, EventRepository, ExecutorHealth, JsonValue, TaskJob } from './types'
import type { EventLogInput } from '../eventLog/types'
import type { TaskSchedule } from './schedules'

export const DOMAIN_EVENTS_COLLECTION = '_rakun_domain_events'
export const TASK_JOBS_COLLECTION = '_rakun_task_jobs'
export const SCHEDULES_COLLECTION = '_rakun_schedules'
export const TASK_EFFECTS_COLLECTION = '_rakun_task_effects'
export const EXECUTOR_HEALTH_COLLECTION = '_rakun_executor_health'
type Stored<T> = T & { _id: string }
type AuditEntry = EventLogInput & { deduplicationKey: string }
type StoredJob = Stored<TaskJob> & { auditPending?: AuditEntry[]; renewalSequence?: number }
const clean = <T>(value: Stored<T> | null): T | null => {
  if (!value) return null
  const { _id, auditPending, renewalSequence, ...record } = value as Stored<T> & {
    auditPending?: unknown
    renewalSequence?: number
  }
  return record as T
}

export const createEventIndexes = async (db: Db): Promise<void> => {
  await Promise.all([
    db.collection(DOMAIN_EVENTS_COLLECTION).createIndex({ type: 1, version: 1, occurredAt: -1 }),
    db.collection(DOMAIN_EVENTS_COLLECTION).createIndex({ occurredAt: -1, _id: -1 }),
    db.collection(DOMAIN_EVENTS_COLLECTION).createIndex({ correlationId: 1 }),
    db.collection(TASK_JOBS_COLLECTION).createIndex({ state: 1, availableAt: 1, leaseUntil: 1 }),
    db.collection(TASK_JOBS_COLLECTION).createIndex({ eventId: 1, subscriberId: 1 }),
    db.collection(TASK_JOBS_COLLECTION).createIndex({ scheduleId: 1, scheduledAt: 1 }),
    db.collection(SCHEDULES_COLLECTION).createIndex({ state: 1, nextAt: 1 }),
    db.collection(SCHEDULES_COLLECTION).createIndex({ 'resource.type': 1, 'resource.id': 1 }),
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
  const schedules = () =>
    db.collection<Stored<TaskSchedule> & { auditPending?: AuditEntry[] }>(SCHEDULES_COLLECTION)
  const requireTransaction = () => {
    if (!context?.session)
      throw new DbErrorTransaction('unsupported-operation', 'Schedule writes require a transaction')
  }
  const scheduleAudit = (schedule: TaskSchedule): AuditEntry => ({
    deduplicationKey: `schedule:${schedule.id}:${schedule.revision}`,
    type: `schedule.${schedule.deletedAt ? 'deleted' : schedule.state === 'active' ? 'saved' : schedule.state}`,
    category: 'tasks',
    source: '@rakun-kit/core/events',
    outcome: 'success',
    actor: schedule.actor,
    resource: schedule.resource,
    correlationId: schedule.correlationId,
    data: { scheduleId: schedule.id, revision: schedule.revision, taskType: schedule.type },
  })
  const audit = (job: TaskJob, phase: string, now: Date, code?: string): AuditEntry => ({
    deduplicationKey: `task:${job.id}:${job.attempts.length}:${phase}${job.scheduleRevision ? `:${job.scheduleRevision}` : ''}`,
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
      ...(job.scheduleId
        ? {
            scheduleId: job.scheduleId,
            scheduleRevision: job.scheduleRevision ?? 1,
            scheduledAt: job.scheduledAt.toISOString(),
          }
        : {}),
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
    async lockScheduleResource(resource) {
      requireTransaction()
      await db
        .collection<{ _id: string; revision: number }>('_rakun_schedule_resources')
        .updateOne(
          { _id: JSON.stringify([resource.type, resource.id ?? null]) },
          { $inc: { revision: 1 } },
          { ...opts, upsert: true }
        )
    },
    async getSchedule(id) {
      return clean(await schedules().findOne({ _id: id, deletedAt: { $exists: false } }, opts))
    },
    async listSchedules(query) {
      const filter: Filter<Stored<TaskSchedule>> = {}
      if (!query.includeDeleted) filter.deletedAt = { $exists: false }
      if (query.afterId) filter._id = { $gt: query.afterId }
      if (query.type) filter.type = query.type
      if (query.states) filter.state = { $in: query.states }
      if (query.dueAt) filter.nextAt = { $lte: query.dueAt }
      if (query.resource) {
        filter['resource.type'] = query.resource.type
        if (query.resource.id) filter['resource.id'] = query.resource.id
      }
      return (
        await schedules()
          .find(filter, opts)
          .sort(query.dueAt ? { nextAt: 1, _id: 1 } : { _id: 1 })
          .limit(Math.min(200, Math.max(1, query.limit ?? 50)))
          .toArray()
      ).map((value) => clean(value)!)
    },
    async saveSchedule(schedule, revision) {
      requireTransaction()
      if (revision === undefined) {
        // A duplicate is a command conflict, not a second schedule.
        if (await schedules().findOne({ _id: schedule.id }, opts)) return false
        await schedules().insertOne(
          { ...schedule, _id: schedule.id, auditPending: [scheduleAudit(schedule)] },
          opts
        )
        return true
      }
      const { nextAt, ...fields } = schedule
      const removed = Object.fromEntries(
        (['nextAt', 'actor', 'resource', 'causationId', 'group'] as const)
          .filter((field) => schedule[field] === undefined)
          .map((field) => [field, ''] as const)
      ) as Partial<Record<'nextAt' | 'actor' | 'resource' | 'causationId' | 'group', ''>>
      return (
        (
          await schedules().updateOne(
            { _id: schedule.id, revision },
            {
              $set: { ...fields, ...(nextAt ? { nextAt } : {}) },
              ...(Object.keys(removed).length ? { $unset: removed } : {}),
              $push: { auditPending: scheduleAudit(schedule) },
            },
            opts
          )
        ).matchedCount === 1
      )
    },
    async advanceSchedule(schedule, nextAt) {
      requireTransaction()
      return (
        (
          await schedules().updateOne(
            {
              _id: schedule.id,
              revision: schedule.revision,
              state: 'active',
              nextAt: schedule.nextAt,
            },
            {
              $set: { state: nextAt ? 'active' : 'completed', ...(nextAt ? { nextAt } : {}) },
              ...(!nextAt ? { $unset: { nextAt: '' as const } } : {}),
            },
            opts
          )
        ).matchedCount === 1
      )
    },
    async getTaskEffect(id) {
      const effect = await db
        .collection<{ _id: string; result: JsonValue }>(TASK_EFFECTS_COLLECTION)
        .findOne({ _id: id }, opts)
      return effect?.result ?? null
    },
    async saveTaskEffect(id, result) {
      requireTransaction()
      await db
        .collection<{ _id: string; result: JsonValue }>(TASK_EFFECTS_COLLECTION)
        .insertOne({ _id: id, result }, opts)
    },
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
    async listEvents(query) {
      const filter: Filter<Stored<DomainEvent<JsonValue>>> = {}
      if (query.type) filter.type = query.type
      if (query.correlationId) filter.correlationId = query.correlationId
      if (query.resource) {
        filter['resource.type'] = query.resource.type
        if (query.resource.id) filter['resource.id'] = query.resource.id
      }
      if (query.from || query.to)
        filter.occurredAt = {
          ...(query.from ? { $gte: query.from } : {}),
          ...(query.to ? { $lte: query.to } : {}),
        }
      if (query.before)
        filter.$or = [
          { occurredAt: { $lt: query.before.at } },
          { occurredAt: query.before.at, _id: { $lt: query.before.id } },
        ]
      return (
        await events()
          .find(filter, opts)
          .sort({ occurredAt: -1, _id: -1 })
          .limit(Math.min(200, Math.max(1, query.limit ?? 50)))
          .toArray()
      ).map((value) => clean(value)!)
    },
    async enqueue(job) {
      if (!context?.session)
        throw new DbErrorTransaction(
          'unsupported-operation',
          'Tasks must be enqueued inside a transaction'
        )
      if (job.scheduleId) {
        const previous = await jobs().findOne({ _id: job.id }, opts)
        if (previous) {
          if (previous.scheduleId !== job.scheduleId)
            throw new Error('Occurrence ID belongs to another command')
          // Edits can replace an unstarted, cancelled occurrence, preserving identity
          // and history. Completed/started occurrences are never replayed by an edit.
          if (
            previous.state === 'cancelled' &&
            previous.scheduleId === job.scheduleId &&
            previous.scheduleRevision !== job.scheduleRevision
          ) {
            await jobs().updateOne(
              { _id: job.id, state: 'cancelled', scheduleRevision: previous.scheduleRevision },
              {
                $set: {
                  ...job,
                  createdAt: previous.createdAt,
                  attempts: previous.attempts,
                  maxAttempts: previous.attempts.length + job.maxAttempts,
                },
                $unset: {
                  finishedAt: '',
                  errorCode: '',
                  result: '',
                  ...(!job.deadline ? { deadline: '' as const } : {}),
                  ...(!job.group ? { group: '' as const, overlap: '' as const } : {}),
                },
              },
              opts
            )
            return clean(await jobs().findOne({ _id: job.id }, opts))!
          }
          return clean(previous)!
        }
      }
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
      if (query.before)
        filter.$or = [
          { scheduledAt: { $lt: query.before.at } },
          { scheduledAt: query.before.at, _id: { $lt: query.before.id } },
        ]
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
            $or: [
              { group: { $nin: busyGroups } },
              { overlap: 'skip' },
              { deadline: { $lte: now } },
            ],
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
        (
          await jobs().updateOne(
            ownership(id, owner, now),
            { $set: { leaseUntil }, $inc: { renewalSequence: 1 } },
            opts
          )
        ).matchedCount === 1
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
      const entries = records
        .flatMap((job) => (job.auditPending ?? []).map((event) => ({ jobId: job.id, event })))
        .slice(0, limit)
      if (entries.length < limit) {
        const pending = await schedules()
          .find({ 'auditPending.0': { $exists: true } }, opts)
          .limit(limit - entries.length)
          .toArray()
        entries.push(
          ...pending
            .flatMap((schedule) =>
              (schedule.auditPending ?? []).map((event) => ({
                jobId: `schedule:${schedule.id}`,
                event,
              }))
            )
            .slice(0, limit - entries.length)
        )
      }
      return entries
    },
    async acknowledgeAudit(jobId, deduplicationKey) {
      if (jobId.startsWith('schedule:') && deduplicationKey.startsWith('schedule:')) {
        await schedules().updateOne(
          { _id: jobId.slice('schedule:'.length) },
          { $pull: { auditPending: { deduplicationKey } } },
          opts
        )
        return
      }
      await jobs().updateOne(
        { _id: jobId },
        { $pull: { auditPending: { deduplicationKey } } },
        opts
      )
    },
    async recordActivation(now, persistent, failed = false) {
      await db.collection<ExecutorHealth & { _id: string }>(EXECUTOR_HEALTH_COLLECTION).updateOne(
        { _id: 'executor' },
        {
          $max: {
            lastActivatedAt: now,
            ...(persistent
              ? { lastPersistentActivationAt: now }
              : { lastBoundedActivationAt: now }),
            ...(failed ? { lastFailureAt: now } : {}),
          },
        },
        { ...opts, upsert: true }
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
      const schedule = await schedules()
        .find({ state: 'active', nextAt: { $lte: now } }, opts)
        .sort({ nextAt: 1 })
        .limit(1)
        .next()
      const expired = await jobs()
        .find({ state: 'running', leaseUntil: { $lte: now } }, opts)
        .sort({ leaseUntil: 1 })
        .limit(1)
        .next()
      const instants = [oldest?.availableAt, schedule?.nextAt, expired?.leaseUntil].filter(
        (value): value is Date => value instanceof Date
      )
      const oldestPendingAt = instants.length
        ? new Date(Math.min(...instants.map(Number)))
        : undefined
      const activation = await db
        .collection<ExecutorHealth & { _id: string }>(EXECUTOR_HEALTH_COLLECTION)
        .findOne({ _id: 'executor' }, opts)
      const { _id, ...health } = activation ?? {}
      return { ...health, pending, failed, ...(oldestPendingAt ? { oldestPendingAt } : {}) }
    },
  }
}
