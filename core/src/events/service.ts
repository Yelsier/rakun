import { AsyncLocalStorage } from 'node:async_hooks'
import type { DBService, DBTransaction } from '../orm/dbService'
import type { EventLogService } from '../eventLog/types'
import { assertIdentifier, jsonValue, PermanentTaskError, SkipTaskError } from './definitions'
import { createScheduleService, scheduleTimezone } from './schedules'
import type {
  DomainEvent,
  EnqueueOptions,
  EventDefinition,
  EventMetadata,
  EventSubscription,
  EventSystemConfig,
  EventTransaction,
  JsonValue,
  TaskContext,
  TaskDefinition,
  TaskJob,
  TypedTaskDefinition,
} from './types'

const key = (definition: { type: string; version: number }) =>
  `${definition.type}@${definition.version}`
const date = (value: Date): Date => {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime()))
    throw new Error('Invalid event date')
  return new Date(value)
}
const reference = (value: EventMetadata['actor']) => {
  if (!value) return undefined
  if (!value.type.trim()) throw new Error('Invalid event reference')
  return {
    type: value.type,
    ...(value.id ? { id: value.id } : {}),
    ...(value.label ? { label: value.label } : {}),
  }
}
const metadata = (value: EventMetadata): EventMetadata => ({
  ...(value.tenantId ? { tenantId: value.tenantId } : {}),
  ...(value.actor ? { actor: reference(value.actor) } : {}),
  ...(value.resource ? { resource: reference(value.resource) } : {}),
  ...(value.correlationId ? { correlationId: value.correlationId } : {}),
  ...(value.causationId ? { causationId: value.causationId } : {}),
})

/** Business writes finished, but one or more inline reactions failed. */
export class InlineDeliveryError extends Error {
  constructor() {
    super('One or more inline event deliveries failed after the command completed')
  }
}

export const validateEventRegistry = (config: EventSystemConfig) => {
  scheduleTimezone(config.timezone)
  const events = new Map<string, EventDefinition>()
  const tasks = new Map<string, TaskDefinition>()
  const subscriptions = new Map<string, EventSubscription>()
  for (const definition of [...(config.events ?? []), ...(config.tasks ?? [])]) {
    assertIdentifier(definition.type)
    if (!Number.isInteger(definition.version) || definition.version < 1)
      throw new Error('Invalid schema version')
    if (!definition.schema || typeof definition.schema.parse !== 'function')
      throw new Error('Missing event/task schema')
  }
  for (const event of config.events ?? []) {
    if (events.has(key(event))) throw new Error(`Duplicate event definition: ${key(event)}`)
    events.set(key(event), event)
  }
  for (const task of config.tasks ?? []) {
    if (task.type.startsWith('subscription:')) throw new Error('Reserved task type')
    if (tasks.has(key(task))) throw new Error(`Duplicate task definition: ${key(task)}`)
    tasks.set(key(task), task)
  }
  for (const subscription of config.subscriptions ?? []) {
    assertIdentifier(subscription.id)
    if (subscriptions.has(subscription.id))
      throw new Error(`Duplicate subscription: ${subscription.id}`)
    const event = events.get(key(subscription.event))
    if (!event || event.schema !== subscription.event.schema)
      throw new Error(`Incompatible subscription event: ${subscription.id}`)
    subscriptions.set(subscription.id, subscription)
  }
  for (const definition of [...tasks.values(), ...subscriptions.values()]) {
    if ('retry' in definition && definition.retry) {
      const { maxAttempts = 5, initialDelayMs = 1000, maxDelayMs = 300_000 } = definition.retry
      if (
        !Number.isInteger(maxAttempts) ||
        maxAttempts < 1 ||
        maxAttempts > 100 ||
        !Number.isFinite(initialDelayMs) ||
        initialDelayMs < 1 ||
        !Number.isFinite(maxDelayMs) ||
        maxDelayMs < initialDelayMs
      ) {
        throw new Error('Invalid task retry policy')
      }
    }
  }
  return { events, tasks, subscriptions }
}

export const createEventService = (
  db: DBService,
  config: EventSystemConfig,
  auditLog?: EventLogService,
  mode: 'durable' | 'inline' = 'durable'
) => {
  const registry = validateEventRegistry(config)
  type InlineDelivery = { job: TaskJob; run: (context: TaskContext) => Promise<JsonValue | void> }
  type InlineInvocation = { deliveries: InlineDelivery[]; open: boolean; draining: boolean }
  const inlineStorage = new AsyncLocalStorage<InlineInvocation>()
  const leaseMs = config.executor?.leaseMs ?? 30_000
  const batchSize = config.executor?.batchSize ?? 20
  const intervalMs = config.executor?.intervalMs ?? 1000
  for (const value of [leaseMs, batchSize, intervalMs]) {
    if (!Number.isInteger(value) || value < 1) throw new Error('Invalid executor configuration')
  }
  if (leaseMs < 100 || leaseMs > 2_147_000_000)
    throw new Error('Lease duration must be from 100ms to 2147000000ms')
  if (batchSize > 1000 || intervalMs > 2_147_000_000)
    throw new Error('Executor configuration exceeds its limits')
  let timer: ReturnType<typeof setTimeout> | undefined
  let active: Promise<ProcessResult> | undefined
  let stopping = false
  let lastActivatedAt: Date | undefined
  let lastFailureAt: Date | undefined
  const controllers = new Set<AbortController>()
  const projectAudit = async (limit = 100, end = Infinity): Promise<void> => {
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000)
      throw new Error('Invalid audit batch size')
    if (!auditLog || mode === 'inline') return
    for (const { jobId, event } of await db.events.pendingAudit(limit)) {
      if (Date.now() >= end) break
      await auditLog.record(event)
      await db.events.acknowledgeAudit(jobId, event.deduplicationKey)
    }
  }
  const tryProjectAudit = async (end: number): Promise<void> => {
    try {
      await projectAudit(batchSize, end)
    } catch {
      lastFailureAt = new Date()
    }
  }

  const makeJob = (
    definition: Pick<TaskDefinition, 'type' | 'version' | 'retry' | 'persistent'>,
    input: JsonValue,
    options: EnqueueOptions = {}
  ): TaskJob => {
    const now = new Date()
    if (options.id) assertIdentifier(options.id)
    const at = date(options.at ?? now)
    const deadline = options.deadline ? date(options.deadline) : undefined
    if (deadline && deadline <= at) throw new Error('Deadline must be after the scheduled instant')
    return {
      ...metadata(options),
      id: options.id ?? crypto.randomUUID(),
      type: definition.type,
      version: definition.version,
      input,
      state: 'pending',
      createdAt: now,
      scheduledAt: at,
      availableAt: at,
      ...(deadline ? { deadline } : {}),
      ...(options.group ? { group: options.group, overlap: options.overlap ?? 'wait' } : {}),
      persistent: definition.persistent ?? false,
      maxAttempts: mode === 'inline' ? 1 : (definition.retry?.maxAttempts ?? 5),
      attempts: [],
    }
  }

  const transaction = async <T>(
    callback: (context: EventTransaction) => Promise<T>
  ): Promise<T> => {
    const run = async (tx: DBTransaction) => {
      let failed = false
      let failure: unknown
      let emitting = 0
      let open = true
      const pending = new Set<Promise<unknown>>()
      const guard = <T>(run: () => Promise<T>): Promise<T> => {
        const operation = (async () => {
          if (!open) throw new Error('Event transaction callback has finished')
          try {
            return await run()
          } catch (error) {
            failed = true
            failure = error
            throw error
          }
        })()
        pending.add(operation)
        // Attach cleanup without creating an unhandled rejected promise.
        void operation.then(
          () => pending.delete(operation),
          () => pending.delete(operation)
        )
        return operation
      }
      const context: EventTransaction = {
        db: tx,
        emit: (definition, data, input = {}) =>
          guard(async () => {
            if (registry.events.get(key(definition))?.schema !== definition.schema)
              throw new Error('Unregistered event definition')
            if (++emitting > 100) throw new Error('Transactional event cascade exceeded 100 events')
            const parsed = jsonValue(definition.schema.parse(data))
            const event: DomainEvent<JsonValue> = {
              ...metadata(input),
              id: crypto.randomUUID(),
              type: definition.type,
              version: definition.version,
              occurredAt: new Date(),
              data: parsed,
              correlationId: input.correlationId ?? crypto.randomUUID(),
            }
            if (mode === 'durable') await tx.events.append(event)
            for (const subscription of registry.subscriptions.values()) {
              if (key(subscription.event) !== key(definition)) continue
              if (subscription.mode === 'transactional') {
                // Each consumer gets its own snapshot; it cannot change another's input.
                await subscription.handle(structuredClone(event), {
                  ...context,
                  emit: (childDefinition, childData, childMetadata) =>
                    context.emit(childDefinition, childData, {
                      ...metadata(input),
                      correlationId: event.correlationId,
                      causationId: event.id,
                      ...childMetadata,
                    }),
                })
              } else {
                const job = makeJob(
                  {
                    type: `subscription:${subscription.id}`,
                    version: definition.version,
                    retry: subscription.retry,
                    persistent: subscription.persistent,
                  },
                  { eventId: event.id },
                  {
                    ...metadata(input),
                    correlationId: event.correlationId,
                    causationId: event.id,
                  }
                )
                job.id = `${event.id}:${subscription.id}`
                job.eventId = event.id
                job.subscriberId = subscription.id
                if (mode === 'durable') await tx.events.enqueue(job)
                else
                  queueInline(job, (context) =>
                    subscription.handle(structuredClone(event), context)
                  )
              }
            }
            return structuredClone(event) as DomainEvent<typeof data>
          }),
        enqueue: (definition, input, options) =>
          guard(async () => {
            if (registry.tasks.get(key(definition)) !== definition)
              throw new Error('Unregistered task definition')
            const parsed = jsonValue(definition.schema.parse(input))
            const resource = definition.resource?.(parsed) ?? options?.resource
            const job = makeJob(definition, parsed, {
              ...options,
              ...(resource ? { resource } : {}),
            })
            if (mode === 'durable') return tx.events.enqueue(job)
            if (options?.at || options?.deadline || options?.group || definition.persistent)
              throw new Error('Scheduled, grouped and persistent tasks require durable events')
            queueInline(job, (context) => definition.run(structuredClone(job.input), context))
            return structuredClone(job)
          }),
      }
      try {
        const value = await callback(context)
        if (failed) throw failure
        if (pending.size)
          throw new Error('Await every event operation before returning from its transaction')
        return value
      } finally {
        open = false
        await Promise.allSettled([...pending])
      }
    }
    if (mode === 'inline') {
      // Descendant commands append to the current request's queue. They never
      // drain it recursively or borrow work from another concurrent request.
      const current = inlineStorage.getStore()
      if (current) {
        if (!current.open) throw new Error('Inline event invocation has finished')
        if (!current.draining) throw new Error('Nested event transactions are not supported')
        const start = current.deliveries.length
        try {
          return await run(db)
        } catch (error) {
          current.deliveries.splice(start)
          throw error
        }
      }
      const invocation: InlineInvocation = { deliveries: [], open: true, draining: false }
      return inlineStorage.run(invocation, async () => {
        try {
          const result = await run(db)
          invocation.draining = true
          await drainInline()
          return result
        } finally {
          invocation.open = false
        }
      })
    }
    const result = await db.transaction(run)
    wake()
    return result
  }

  const queueInline = (job: TaskJob, run: InlineDelivery['run']) => {
    const invocation = inlineStorage.getStore()!
    if (!invocation.open) throw new Error('Inline event invocation has finished')
    const queue = invocation.deliveries
    if (job.persistent) throw new Error('Persistent subscriptions require durable events')
    if (queue.length >= 1000) throw new Error('Inline event cascade exceeded 1000 deliveries')
    queue.push({ job, run })
  }
  const auditInline = async (job: TaskJob, phase: string, code?: string) => {
    if (!auditLog) return true
    try {
      await auditLog.record({
        deduplicationKey: `task:${job.id}:1:${phase}`,
        type: `task.${phase}`,
        category: 'tasks',
        source: '@rakun-kit/core/events',
        severity: phase === 'failed' ? 'warning' : 'info',
        outcome: phase === 'completed' ? 'success' : phase === 'failed' ? 'failure' : 'neutral',
        actor: job.actor,
        resource: job.resource,
        correlationId: job.correlationId,
        data: {
          jobId: job.id,
          taskType: job.type,
          attempt: 1,
          ...(job.eventId ? { eventId: job.eventId } : {}),
          ...(code ? { code } : {}),
        },
      })
      return true
    } catch {
      return false
    }
  }
  const drainInline = async () => {
    const queue = inlineStorage.getStore()!.deliveries
    let failed = false
    lastActivatedAt = new Date()
    // Keep completed entries until the request ends to bound the entire cascade.
    // New deliveries, including those emitted by consumers, join the FIFO tail.
    for (let index = 0; index < queue.length; index++) {
      const { job, run } = queue[index]
      job.state = 'running'
      job.startedAt = new Date()
      job.attempts.push({ number: 1, startedAt: job.startedAt })
      if (!(await auditInline(job, 'started'))) failed = true
      try {
        const result = await run({
          db,
          job: structuredClone(job),
          signal: new AbortController().signal,
          idempotencyKey: job.id,
          heartbeat: async () => true,
        })
        if (result !== undefined) job.result = jsonValue(result)
        job.state = 'completed'
      } catch (error) {
        job.state = error instanceof SkipTaskError ? 'skipped' : 'failed'
        if (job.state === 'failed') failed = true
        // Inline failures have no durable job to inspect. Persist only identifiers
        // and a safe code, then allow independent siblings to finish.
        job.errorCode =
          (error instanceof PermanentTaskError || error instanceof SkipTaskError) &&
          /^[a-z][a-z0-9._]{0,99}$/.test(error.code)
            ? error.code
            : 'task.handler_failed'
      }
      job.finishedAt = new Date()
      job.attempts[0].finishedAt = job.finishedAt
      job.attempts[0].outcome = job.state
      if (!(await auditInline(job, job.state, job.errorCode))) failed = true
    }
    if (failed) {
      lastFailureAt = new Date()
      throw new InlineDeliveryError()
    }
  }

  type ProcessResult = { processed: number; completed: number; failed: number; lost: number }
  const execute = async (job: TaskJob, end: number): Promise<'completed' | 'failed' | 'lost'> => {
    const controller = new AbortController()
    controllers.add(controller)
    let lost = false
    let renewal: Promise<boolean> | undefined
    const heartbeat = async () => {
      if (lost) return false
      renewal ??= (async () => {
        const now = new Date()
        try {
          const renewed = await db.events.renew({
            id: job.id,
            owner: job.owner!,
            now,
            leaseUntil: new Date(now.getTime() + leaseMs),
          })
          if (!renewed) {
            lost = true
            controller.abort()
          }
          return renewed
        } catch {
          lost = true
          controller.abort()
          return false
        } finally {
          renewal = undefined
        }
      })()
      return renewal
    }
    const heartbeatTimer = setInterval(
      () => {
        void heartbeat()
      },
      Math.max(25, Math.floor(leaseMs / 3))
    )
    heartbeatTimer.unref?.()
    let budgetTimer: ReturnType<typeof setTimeout> | undefined
    const withinBudget = <T>(run: Promise<T>): Promise<T> =>
      Promise.race([
        run,
        new Promise<never>((_resolve, reject) => {
          budgetTimer = setTimeout(
            () => {
              lost = true
              controller.abort()
              reject(new Error('Executor time budget exhausted'))
            },
            Math.max(0, end - Date.now())
          )
        }),
      ])
    let policy: TaskDefinition['retry']
    let state: 'completed' | 'pending' | 'failed' | 'skipped' = 'completed'
    let result: JsonValue | undefined
    let code: string | undefined
    try {
      const context: TaskContext = {
        db,
        job: structuredClone(job),
        signal: controller.signal,
        idempotencyKey: job.id,
        heartbeat,
      }
      let output: JsonValue | void
      if (job.subscriberId) {
        const subscription = registry.subscriptions.get(job.subscriberId)
        if (!subscription || subscription.mode !== 'durable')
          throw new PermanentTaskError('subscription.missing')
        policy = subscription.retry
        const event = await db.events.getEvent(job.eventId!)
        if (!event || key(event) !== key(subscription.event))
          throw new PermanentTaskError('event.incompatible')
        const data = subscription.event.schema.parse(event.data)
        output = await withinBudget(subscription.handle({ ...event, data }, context))
      } else {
        const definition = registry.tasks.get(key(job))
        if (!definition) throw new PermanentTaskError('task.missing')
        policy = definition.retry
        output = await withinBudget(definition.run(definition.schema.parse(job.input), context))
      }
      if (output !== undefined) result = jsonValue(output)
    } catch (error) {
      // Handler messages and causes may contain secrets. Persist only vetted codes.
      code = 'task.handler_failed'
      if (error instanceof PermanentTaskError || error instanceof SkipTaskError) {
        code = /^[a-z][a-z0-9._]{0,99}$/.test(error.code) ? error.code : 'task.permanent_failure'
      }
      state =
        error instanceof SkipTaskError
          ? 'skipped'
          : error instanceof PermanentTaskError || job.attempts.length >= job.maxAttempts
            ? 'failed'
            : 'pending'
    } finally {
      clearInterval(heartbeatTimer)
      if (budgetTimer) clearTimeout(budgetTimer)
      if (renewal) await renewal
      controllers.delete(controller)
    }
    if (lost) return 'lost'
    const now = new Date()
    const delay = Math.min(
      policy?.maxDelayMs ?? 300_000,
      (policy?.initialDelayMs ?? 1000) * 2 ** Math.min(30, job.attempts.length - 1)
    )
    const settled = await db.events.settle({
      id: job.id,
      owner: job.owner!,
      now,
      state,
      result,
      code,
      availableAt: new Date(now.getTime() + Math.ceil(delay * (0.5 + Math.random() * 0.5))),
    })
    return !settled ? 'lost' : state === 'completed' || state === 'skipped' ? 'completed' : 'failed'
  }

  const processPending = (
    options: { budgetMs?: number; limit?: number; persistent?: boolean } = {}
  ): Promise<ProcessResult> => {
    if (mode === 'inline')
      return Promise.resolve({ processed: 0, completed: 0, failed: 0, lost: 0 })
    if (active) return Promise.resolve({ processed: 0, completed: 0, failed: 0, lost: 0 })
    const budget = options.budgetMs ?? (options.persistent ? 2_147_000_000 : 10_000)
    const limit = options.limit ?? batchSize
    if (
      !Number.isFinite(budget) ||
      budget <= 0 ||
      budget > 2_147_000_000 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 1000
    ) {
      return Promise.reject(new Error('Invalid executor budget or batch size'))
    }
    active = (async () => {
      const end = Date.now() + budget
      lastActivatedAt = new Date()
      await db.events.recordActivation(lastActivatedAt, options.persistent ?? false)
      const result: ProcessResult = { processed: 0, completed: 0, failed: 0, lost: 0 }
      await tryProjectAudit(end)
      await schedules.materialize(limit, end)
      while (!stopping && Date.now() < end && result.processed < limit) {
        const job = await db.events.claim({
          now: new Date(),
          owner: crypto.randomUUID(),
          leaseMs,
          persistent: options.persistent ?? false,
        })
        if (!job) break
        result.processed++
        result[await execute(job, end)]++
      }
      await tryProjectAudit(end)
      if (result.failed || result.lost || (lastFailureAt && lastFailureAt >= lastActivatedAt)) {
        lastFailureAt = new Date()
        await db.events.recordActivation(lastFailureAt, options.persistent ?? false, true)
      }
      return result
    })()
      .catch((error) => {
        lastFailureAt = new Date()
        // Never replace the original executor error if monitoring storage is unavailable.
        return db.events
          .recordActivation(lastFailureAt, options.persistent ?? false, true)
          .catch(() => undefined)
          .then(() => {
            throw error
          })
      })
      .finally(() => {
        active = undefined
      })
    return active
  }
  let running = false
  const tick = async () => {
    try {
      await processPending({ persistent: true })
    } finally {
      if (running && !stopping) {
        timer = setTimeout(() => {
          void tick().catch(() => undefined)
        }, intervalMs)
      }
    }
  }
  const wake = () => {
    if (!running || stopping || active) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      void tick().catch(() => undefined)
    }, 0)
  }
  const schedules = createScheduleService(
    db,
    registry.tasks,
    config.timezone ?? 'UTC',
    (tx, task, input, options, schedule) =>
      tx.events.enqueue({
        ...makeJob(task, input, options),
        scheduleId: schedule.id,
        scheduleRevision: schedule.revision,
        timezone: schedule.timezone,
      }),
    wake,
    mode === 'durable'
  )
  return {
    mode,
    schedules,
    transaction,
    enqueue: <T>(definition: TypedTaskDefinition<T>, input: T, options?: EnqueueOptions) =>
      transaction((tx) => tx.enqueue(definition, input, options)),
    processPending,
    wake,
    start() {
      if (mode === 'inline') return
      if (running) return
      stopping = false
      running = true
      if (active) void active.then(wake, wake)
      else wake()
    },
    async stop() {
      stopping = true
      running = false
      if (timer) clearTimeout(timer)
      for (const controller of controllers) controller.abort()
      await active?.catch(() => undefined)
    },
    projectAudit,
    async health() {
      if (mode === 'inline') return { lastActivatedAt, lastFailureAt, pending: 0, failed: 0 }
      const now = new Date()
      const health = await db.events.health(now)
      return {
        ...health,
        ...(lastFailureAt && (!health.lastFailureAt || lastFailureAt > health.lastFailureAt)
          ? { lastFailureAt }
          : {}),
        oldestPendingAgeMs: health.oldestPendingAt
          ? Math.max(0, now.getTime() - health.oldestPendingAt.getTime())
          : 0,
      }
    },
    async cancel(id: string) {
      if (mode === 'inline') return false
      return db.events.cancel(id, new Date())
    },
    async retry(id: string) {
      if (mode === 'inline') return false
      const result = await db.events.retry(id, new Date())
      if (result) wake()
      return result
    },
  }
}

export type EventService = ReturnType<typeof createEventService>
