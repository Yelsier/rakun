import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { MongoClient, type Db } from 'mongodb'
import { z } from 'zod'
import ContentType from '../lib/ContentType'
import { Fields } from '../lib/fields'
import { registerContentType } from '../lib/Registry'
import { createLogger } from '../lib/Logger'
import { createMongoDBService } from '../orm/mongoService'
import type { DBService } from '../orm/dbService'
import { mongoTestUri } from '../../test-utils/mongo'
import {
  defineEvent,
  defineSubscription,
  defineTask,
  jsonValue,
  PermanentTaskError,
} from './definitions'
import { createEventService, validateEventRegistry } from './service'
import {
  createEventIndexes,
  DOMAIN_EVENTS_COLLECTION,
  TASK_JOBS_COLLECTION,
  EXECUTOR_HEALTH_COLLECTION,
  SCHEDULES_COLLECTION,
} from './mongo'
import type { TaskJob } from './types'
import { createEventLogServiceFromAdapter } from '../eventLog/service'
import { createMongoEventLogAdapter, EVENT_LOG_COLLECTION } from '../eventLog/mongo'

const Saved = defineEvent({ type: 'test.saved', version: 1, schema: z.object({ id: z.string() }) })
const Item = new ContentType({ name: 'EventTestItem', fields: { title: Fields.string() } })

describe('event registry and serialization', () => {
  it('rejects duplicate definitions, duplicate subscriptions and incompatible schemas', () => {
    expect(() => validateEventRegistry({ events: [Saved, Saved] })).toThrow('Duplicate')
    const sub = defineSubscription({
      id: 'test',
      event: Saved,
      mode: 'durable',
      handle: async () => {},
    })
    expect(() => validateEventRegistry({ events: [Saved], subscriptions: [sub, sub] })).toThrow(
      'Duplicate'
    )
    expect(() =>
      validateEventRegistry({
        events: [{ ...Saved, schema: z.object({ other: z.string() }) }],
        subscriptions: [sub],
      })
    ).toThrow('Incompatible')
  })
  it('rejects lossy JSON and preserves independent shared references', () => {
    for (const value of [undefined, NaN, Infinity, new Date(), new Map(), { missing: undefined }]) {
      expect(() => jsonValue(value)).toThrow()
    }
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    expect(() => jsonValue(cycle)).toThrow()
    const shared = { value: 'ok' }
    expect(jsonValue([shared, shared])).toEqual([shared, shared])
  })
})

describe.skipIf(!process.env.RAKUN_TEST_MONGO_URI)('durable events and tasks (replica set)', () => {
  let client: MongoClient
  let raw: Db
  let db: DBService
  beforeAll(async () => {
    client = new MongoClient(
      mongoTestUri(`cms_test_events_${crypto.randomUUID().split('-').join('')}`)
    )
    await client.connect()
    raw = client.db()
    createLogger({ level: 'error' })
    registerContentType(Item)
    await raw.createCollection(Item.name)
    await createEventIndexes(raw)
    await raw.collection(EVENT_LOG_COLLECTION).createIndex(
      { deduplicationKey: 1 },
      {
        unique: true,
        partialFilterExpression: { deduplicationKey: { $type: 'string' } },
      }
    )
    db = createMongoDBService(raw, client)
  })
  beforeEach(async () => {
    for (const collection of [
      Item.name,
      DOMAIN_EVENTS_COLLECTION,
      TASK_JOBS_COLLECTION,
      EVENT_LOG_COLLECTION,
      EXECUTOR_HEALTH_COLLECTION,
      SCHEDULES_COLLECTION,
    ]) {
      await raw.collection(collection).deleteMany({})
    }
  })
  afterAll(async () => {
    try {
      if (raw?.databaseName.startsWith('cms_test_events_')) await raw.dropDatabase()
    } finally {
      await client?.close()
    }
  })
  const sub = (id: string, handle: () => Promise<void>) =>
    defineSubscription({ id, event: Saved, mode: 'durable', handle })
  const eventCount = () => raw.collection(DOMAIN_EVENTS_COLLECTION).countDocuments()
  it('shares activation and failure monitoring between API instances and workers', async () => {
    const task = defineTask({
      type: 'test.monitor',
      version: 1,
      schema: z.null(),
      async run() {
        throw new PermanentTaskError('test.failure')
      },
    })
    const first = createEventService(db, { tasks: [task] })
    const observer = createEventService(db, {})
    expect((await observer.health()).lastActivatedAt).toBeUndefined()
    await first.enqueue(task, null)
    await first.processPending()
    const health = await observer.health()
    expect(health.lastBoundedActivationAt).toBeInstanceOf(Date)
    expect(health.lastFailureAt).toBeInstanceOf(Date)
    expect(health.failed).toBe(1)
    expect(health.lastPersistentActivationAt).toBeUndefined()
    await first.processPending({ persistent: true })
    expect((await observer.health()).lastPersistentActivationAt).toBeInstanceOf(Date)
    // Delayed monitoring writes must not move timestamps backwards.
    await db.events.recordActivation(new Date(0), false, true)
    expect((await observer.health()).lastFailureAt).toEqual(health.lastFailureAt)
  })
  it('detects an absent scheduler before any occurrence has been materialized', async () => {
    const task = defineTask({ type: 'test.due', version: 1, schema: z.null(), run: async () => {} })
    const service = createEventService(db, { tasks: [task] })
    const schedule = await service.schedules.create(task, null, {
      trigger: { at: new Date(Date.now() + 60_000) },
    })
    const due = new Date(Date.now() - 10_000)
    await raw
      .collection(SCHEDULES_COLLECTION)
      .updateOne({ id: schedule.id }, { $set: { nextAt: due } })
    const health = await service.health()
    expect(health.pending).toBe(0)
    expect(health.oldestPendingAt).toEqual(due)
    expect(health.oldestPendingAgeMs).toBeGreaterThanOrEqual(10_000)
  })
  it('includes abandoned leases in backlog age and ignores future jobs', async () => {
    const task = defineTask({
      type: 'test.lease_health',
      version: 1,
      schema: z.null(),
      run: async () => {},
    })
    const service = createEventService(db, { tasks: [task] })
    await service.enqueue(task, null, { at: new Date(Date.now() + 60_000) })
    expect((await service.health()).oldestPendingAgeMs).toBe(0)
    const job = await service.enqueue(task, null)
    await db.events.claim({ now: new Date(), owner: 'abandoned', leaseMs: 100, persistent: false })
    const due = new Date(Date.now() - 5000)
    await raw
      .collection(TASK_JOBS_COLLECTION)
      .updateOne({ id: job.id }, { $set: { leaseUntil: due } })
    expect((await service.health()).oldestPendingAt).toEqual(due)
  })
  const jobs = () => db.events.listJobs({ limit: 200 })

  it('commits business writes, events and deliveries together, invisible before commit', async () => {
    let delivered = 0
    const service = createEventService(db, {
      events: [Saved],
      subscriptions: [
        sub('notify', async () => {
          delivered++
        }),
      ],
    })
    await service.transaction(async ({ db: tx, emit }) => {
      const item = await tx.create(Item, { _type: Item.name, title: 'saved' })
      await emit(Saved, { id: item._id })
      expect(await eventCount()).toBe(0)
      expect(await raw.collection(TASK_JOBS_COLLECTION).countDocuments()).toBe(0)
      expect(delivered).toBe(0)
    })
    expect(await eventCount()).toBe(1)
    expect(await jobs()).toHaveLength(1)
    expect(delivered).toBe(0)
    await service.processPending()
    expect(delivered).toBe(1)
  })
  it('rolls back all writes when a transactional subscriber fails, even when caught', async () => {
    const service = createEventService(db, {
      events: [Saved],
      subscriptions: [
        sub('notify', async () => {}),
        defineSubscription({
          id: 'routes',
          event: Saved,
          mode: 'transactional',
          handle: async (_event, { db: tx }) => {
            await tx.create(Item, { _type: Item.name, title: 'route prepared' })
            throw new Error('conflicting route')
          },
        }),
      ],
    })
    await expect(
      service.transaction(async ({ db: tx, emit }) => {
        await tx.create(Item, { _type: Item.name, title: 'business change' })
        await emit(Saved, { id: 'test' }).catch(() => undefined)
      })
    ).rejects.toThrow('conflicting route')
    expect(await raw.collection(Item.name).countDocuments()).toBe(0)
    expect(await eventCount()).toBe(0)
    expect(await jobs()).toHaveLength(0)
  })
  it('survives a process loss after commit and keeps consumers independent', async () => {
    let notifications = 0
    let revalidations = 0
    const config = {
      events: [Saved],
      subscriptions: [
        sub('notify', async () => {
          notifications++
        }),
        sub('revalidate', async () => {
          revalidations++
          if (revalidations === 1) throw new Error('secret token')
        }),
      ],
    }
    await createEventService(db, config).transaction(({ emit }) => emit(Saved, { id: 'one' }))
    const restarted = createEventService(db, config)
    await restarted.processPending()
    expect(notifications).toBe(1)
    expect(revalidations).toBe(1)
    const failed = (await jobs()).find((job) => job.subscriberId === 'revalidate')!
    expect(failed.state).toBe('pending')
    expect(failed.errorCode).toBe('task.handler_failed')
    expect(JSON.stringify(failed)).not.toContain('secret token')
    await raw
      .collection(TASK_JOBS_COLLECTION)
      .updateOne({ id: failed.id }, { $set: { availableAt: new Date(0) } })
    await restarted.processPending()
    expect(notifications).toBe(1)
    expect(revalidations).toBe(2)
  })
  it('does not replay history to new subscriptions', async () => {
    await createEventService(db, { events: [Saved] }).transaction(({ emit }) =>
      emit(Saved, { id: 'old' })
    )
    let calls = 0
    const service = createEventService(db, {
      events: [Saved],
      subscriptions: [
        sub('new', async () => {
          calls++
        }),
      ],
    })
    await service.processPending()
    expect(calls).toBe(0)
    await service.transaction(({ emit }) => emit(Saved, { id: 'new' }))
    await service.processPending()
    expect(calls).toBe(1)
  })
  it('propagates correlation and causation through transactional emissions', async () => {
    const Child = defineEvent({ ...Saved, type: 'test.child' })
    const service = createEventService(db, {
      events: [Saved, Child],
      subscriptions: [
        defineSubscription({
          id: 'cascade',
          event: Saved,
          mode: 'transactional',
          handle: async (event, tx) => {
            const child = await tx.emit(Child, event.data)
            expect(child.correlationId).toBe('trace')
            expect(child.causationId).toBe(event.id)
          },
        }),
      ],
    })
    await service.transaction(({ emit }) => emit(Saved, { id: 'root' }, { correlationId: 'trace' }))
    expect(await eventCount()).toBe(2)
  })
  it('enforces schema and plain JSON before committing business writes', async () => {
    const service = createEventService(db, { events: [Saved] })
    await expect(
      service.transaction(async ({ db: tx, emit }) => {
        await tx.create(Item, { _type: Item.name, title: 'uncommitted' })
        await emit(Saved, { id: 12 } as never).catch(() => undefined)
      })
    ).rejects.toThrow()
    expect(await raw.collection(Item.name).countDocuments()).toBe(0)
  })
  it('deduplicates task commands and rejects reusing an id for different input', async () => {
    let calls = 0
    const task = defineTask({
      type: 'test.task',
      version: 1,
      schema: z.string(),
      run: async () => {
        calls++
      },
    })
    const service = createEventService(db, { tasks: [task] })
    const first = await service.enqueue(task, 'input', { id: 'command' })
    const second = await service.enqueue(task, 'input', { id: 'command' })
    expect(first.id).toBe(second.id)
    await expect(service.enqueue(task, 'different', { id: 'command' })).rejects.toThrow(
      'different command'
    )
    await service.processPending()
    expect(calls).toBe(1)
  })
  it('claims exclusively across competing executors', async () => {
    const task = defineTask({
      type: 'test.concurrent',
      version: 1,
      schema: z.null(),
      run: async () => {},
    })
    await createEventService(db, { tasks: [task] }).enqueue(task, null)
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, n) =>
        db.events.claim({ now: new Date(), owner: `worker-${n}`, leaseMs: 1000, persistent: false })
      )
    )
    expect(results.filter(Boolean)).toHaveLength(1)
  })
  it('fences expired owners and recovers abandoned attempts', async () => {
    const task = defineTask({
      type: 'test.lease',
      version: 1,
      schema: z.null(),
      run: async () => {},
    })
    const service = createEventService(db, { tasks: [task] })
    const job = await service.enqueue(task, null)
    const now = new Date()
    await db.events.claim({ now, owner: 'first', leaseMs: 100, persistent: false })
    const later = new Date(now.getTime() + 101)
    const recovered = await db.events.claim({
      now: later,
      owner: 'second',
      leaseMs: 100,
      persistent: false,
    })
    expect(recovered?.id).toBe(job.id)
    expect(recovered?.attempts[0].outcome).toBe('expired')
    expect(recovered?.attempts).toHaveLength(2)
    expect(
      await db.events.renew({
        id: job.id,
        owner: 'first',
        now: later,
        leaseUntil: new Date(later.getTime() + 100),
      })
    ).toBe(false)
    expect(
      await db.events.settle({ id: job.id, owner: 'first', now: later, state: 'completed' })
    ).toBe(false)
    expect(
      await db.events.settle({ id: job.id, owner: 'second', now: later, state: 'completed' })
    ).toBe(true)
  })
  it('renews ownership and exhausts the default five attempts after repeated crashes', async () => {
    const task = defineTask({
      type: 'test.crash',
      version: 1,
      schema: z.null(),
      run: async () => {},
    })
    const job = await createEventService(db, { tasks: [task] }).enqueue(task, null)
    const now = Date.now()
    for (let n = 0; n < 5; n++) {
      const claimed = await db.events.claim({
        now: new Date(now + n * 200),
        owner: String(n),
        leaseMs: 100,
        persistent: false,
      })
      expect(claimed?.id).toBe(job.id)
    }
    expect(
      await db.events.claim({
        now: new Date(now + 1000),
        owner: 'last',
        leaseMs: 100,
        persistent: false,
      })
    ).toBeNull()
    expect((await db.events.getJob(job.id))?.state).toBe('failed')
  })
  it('does not retry permanent failures automatically, and keeps identity on manual retry', async () => {
    const task = defineTask({
      type: 'test.permanent',
      version: 1,
      schema: z.null(),
      run: async () => {
        throw new PermanentTaskError('resource.conflict')
      },
    })
    const service = createEventService(db, { tasks: [task] })
    const job = await service.enqueue(task, null)
    await service.processPending()
    expect((await db.events.getJob(job.id))?.state).toBe('failed')
    await service.processPending()
    expect((await db.events.getJob(job.id))?.attempts).toHaveLength(1)
    expect(await service.retry(job.id)).toBe(true)
    await service.processPending()
    expect((await db.events.getJob(job.id))?.attempts).toHaveLength(2)
  })
  it('cancels only pending jobs, honors deadlines and excludes persistent jobs from bounded ticks', async () => {
    const short = defineTask({
      type: 'test.short',
      version: 1,
      schema: z.null(),
      run: async () => {},
    })
    const long = defineTask({ ...short, type: 'test.long', persistent: true })
    const service = createEventService(db, { tasks: [short, long] })
    const cancelled = await service.enqueue(short, null)
    expect(await service.cancel(cancelled.id)).toBe(true)
    const expired = await service.enqueue(short, null, {
      at: new Date(Date.now() - 2000),
      deadline: new Date(Date.now() - 1000),
    })
    const persistent = await service.enqueue(long, null)
    await service.processPending()
    expect((await db.events.getJob(expired.id))?.state).toBe('skipped')
    expect((await db.events.getJob(persistent.id))?.state).toBe('pending')
    await service.processPending({ persistent: true })
    expect((await db.events.getJob(persistent.id))?.state).toBe('completed')
    expect(await service.cancel(persistent.id)).toBe(false)
  })
  it('enforces overlap groups under concurrent claims', async () => {
    const task = defineTask({
      type: 'test.overlap',
      version: 1,
      schema: z.null(),
      run: async () => {},
    })
    const service = createEventService(db, { tasks: [task] })
    await service.enqueue(task, null, { group: 'shared' })
    await service.enqueue(task, null, { group: 'shared' })
    const claims = await Promise.all(
      [0, 1].map((n) =>
        db.events.claim({ now: new Date(), owner: String(n), leaseMs: 1000, persistent: true })
      )
    )
    expect(claims.filter(Boolean)).toHaveLength(1)
    expect((await jobs()).filter((job: TaskJob) => job.state === 'pending')).toHaveLength(1)
  })
  it('projects task lifecycle to audit independently and deduplicates replay after a crash', async () => {
    let calls = 0
    const task = defineTask({
      type: 'test.audit',
      version: 1,
      schema: z.string(),
      run: async () => {
        calls++
      },
    })
    const auditLog = createEventLogServiceFromAdapter({ adapter: createMongoEventLogAdapter(raw) })
    const service = createEventService(db, { tasks: [task] })
    const job = await service.enqueue(task, 'private input', { correlationId: 'audit-trace' })
    await service.processPending()
    const entries = await db.events.pendingAudit(100)
    expect(entries).toHaveLength(2)
    // Simulate persistence followed by a crash before acknowledging the outbox.
    await auditLog.record(entries[0].event)
    const recovered = createEventService(db, { tasks: [task] }, auditLog)
    await recovered.projectAudit()
    const records = (await auditLog.query({ correlationId: 'audit-trace' })).items
    expect(records).toHaveLength(2)
    expect(new Set(records.map((record) => record.type))).toEqual(
      new Set(['task.attempted', 'task.completed'])
    )
    expect(JSON.stringify(records)).not.toContain('private input')
    expect(await db.events.pendingAudit(100)).toHaveLength(0)
    expect(calls).toBe(1)
    expect((await db.events.getJob(job.id))?.state).toBe('completed')
  })
  it('continues independent deliveries during audit outages and recovers the audit outbox', async () => {
    const task = defineTask({
      type: 'test.audit_outage',
      version: 1,
      schema: z.null(),
      run: async () => {},
    })
    const unavailable = createEventLogServiceFromAdapter({
      adapter: {
        append: async () => {
          throw new Error('unavailable')
        },
        query: async () => ({ items: [] }),
      },
    })
    const service = createEventService(db, { tasks: [task] }, unavailable)
    const job = await service.enqueue(task, null)
    expect((await service.processPending()).completed).toBe(1)
    expect((await db.events.getJob(job.id))?.state).toBe('completed')
    expect(await db.events.pendingAudit(100)).toHaveLength(2)
    expect((await service.health()).lastFailureAt).toBeInstanceOf(Date)
  })
  it('enforces a bounded tick even if a short task never resolves', async () => {
    let signal: AbortSignal | undefined
    const task = defineTask({
      type: 'test.budget',
      version: 1,
      schema: z.null(),
      run: async (_input, context) => {
        signal = context.signal
        return new Promise<never>(() => {})
      },
    })
    const service = createEventService(db, { tasks: [task] })
    const job = await service.enqueue(task, null)
    const start = Date.now()
    expect((await service.processPending({ budgetMs: 100 })).lost).toBe(1)
    expect(Date.now() - start).toBeLessThan(1000)
    expect(signal?.aborted).toBe(true)
    // Do not immediately redeliver while the previous lease is still valid.
    expect((await db.events.getJob(job.id))?.state).toBe('running')
  })
  it('renews leases during execution and stops its persistent loop cleanly', async () => {
    let calls = 0
    const task = defineTask({
      type: 'test.heartbeat',
      version: 1,
      schema: z.null(),
      run: async (_input, context) => {
        calls++
        await new Promise((resolve) => setTimeout(resolve, 300))
        expect(await context.heartbeat()).toBe(true)
      },
    })
    const service = createEventService(db, {
      tasks: [task],
      executor: { leaseMs: 100, intervalMs: 10 },
    })
    const job = await service.enqueue(task, null)
    await service.processPending()
    expect((await db.events.getJob(job.id))?.state).toBe('completed')
    service.start()
    await service.stop()
    expect(calls).toBe(1)
  })
  it('rolls back unawaited event operations and rejects handles used after the callback', async () => {
    const service = createEventService(db, {
      events: [Saved],
      subscriptions: [
        defineSubscription({
          id: 'slow',
          event: Saved,
          mode: 'transactional',
          handle: async () => {
            await new Promise((resolve) => setTimeout(resolve, 20))
          },
        }),
      ],
    })
    await expect(
      service.transaction(async ({ emit }) => {
        void emit(Saved, { id: 'unawaited' }).catch(() => undefined)
      })
    ).rejects.toThrow()
    expect(await eventCount()).toBe(0)
    let escaped: Parameters<Parameters<typeof service.transaction>[0]>[0] | undefined
    await service.transaction(async (context) => {
      escaped = context
    })
    await expect(escaped!.emit(Saved, { id: 'late' })).rejects.toThrow('finished')
  })
  it('isolates subscriber input snapshots and rejects runaway transactional cascades', async () => {
    let received = ''
    const service = createEventService(db, {
      events: [Saved],
      subscriptions: [
        defineSubscription({
          id: 'mutator',
          event: Saved,
          mode: 'transactional',
          handle: async (event) => {
            event.data.id = 'changed'
          },
        }),
        defineSubscription({
          id: 'reader',
          event: Saved,
          mode: 'transactional',
          handle: async (event) => {
            received = event.data.id
          },
        }),
      ],
    })
    const event = await service.transaction(({ emit }) => emit(Saved, { id: 'original' }))
    expect(event.data.id).toBe('original')
    expect(received).toBe('original')
    const loop = createEventService(db, {
      events: [Saved],
      subscriptions: [
        defineSubscription({
          id: 'loop',
          event: Saved,
          mode: 'transactional',
          handle: async (event, context) => {
            await context.emit(Saved, event.data)
          },
        }),
      ],
    })
    await expect(loop.transaction(({ emit }) => emit(Saved, { id: 'loop' }))).rejects.toThrow(
      'cascade'
    )
    expect(await eventCount()).toBe(1)
  })
  it('keeps audit cleanup independent of pending deliveries', async () => {
    const auditLog = createEventLogServiceFromAdapter({ adapter: createMongoEventLogAdapter(raw) })
    await auditLog.record({ type: 'test.old', category: 'test', occurredAt: new Date(0) })
    const task = defineTask({
      type: 'test.pending',
      version: 1,
      schema: z.null(),
      run: async () => {},
    })
    const service = createEventService(db, { tasks: [task] }, auditLog)
    const job = await service.enqueue(task, null)
    await auditLog.deleteBefore(new Date())
    expect((await db.events.getJob(job.id))?.state).toBe('pending')
    expect((await service.processPending()).completed).toBe(1)
  })
  it('applies exponential jitter and exhausts five handler attempts by default', async () => {
    const task = defineTask({
      type: 'test.backoff',
      version: 1,
      schema: z.null(),
      run: async () => {
        throw new Error('private cause')
      },
    })
    const service = createEventService(db, { tasks: [task] })
    const job = await service.enqueue(task, null)
    for (let n = 0; n < 5; n++) {
      await service.processPending()
      const current = (await db.events.getJob(job.id))!
      expect(current.attempts).toHaveLength(n + 1)
      if (n < 4) {
        expect(current.state).toBe('pending')
        const delay = current.availableAt.getTime() - current.attempts[n].finishedAt!.getTime()
        expect(delay).toBeGreaterThanOrEqual(500 * 2 ** n)
        expect(delay).toBeLessThanOrEqual(1000 * 2 ** n)
        await raw
          .collection(TASK_JOBS_COLLECTION)
          .updateOne({ id: job.id }, { $set: { availableAt: new Date(0) } })
      } else {
        expect(current.state).toBe('failed')
      }
    }
    expect(await service.cancel(job.id)).toBe(false)
  })
  it('returns immediately from overlapping ticks and waits for active work on shutdown', async () => {
    let release!: () => void
    let entered!: () => void
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const task = defineTask({
      type: 'test.overlapping_ticks',
      version: 1,
      schema: z.null(),
      run: async () => {
        entered()
        await gate
      },
    })
    const service = createEventService(db, { tasks: [task] })
    await service.enqueue(task, null)
    const active = service.processPending()
    await started
    expect(await service.processPending({ budgetMs: 1 })).toEqual({
      processed: 0,
      completed: 0,
      failed: 0,
      lost: 0,
    })
    service.start()
    let stopped = false
    const stopping = service.stop().then(() => {
      stopped = true
    })
    await Promise.resolve()
    expect(stopped).toBe(false)
    release()
    await active
    await stopping
    expect(stopped).toBe(true)
  })
})
