import type { DBService } from '../orm/dbService'
import type { EventLogService } from '../eventLog/types'
import { assertIdentifier, jsonValue, PermanentTaskError, SkipTaskError } from './definitions'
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
  ...(value.actor ? { actor: reference(value.actor) } : {}),
  ...(value.resource ? { resource: reference(value.resource) } : {}),
  ...(value.correlationId ? { correlationId: value.correlationId } : {}),
  ...(value.causationId ? { causationId: value.causationId } : {}),
})

export const validateEventRegistry = (config: EventSystemConfig) => {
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
  auditLog?: EventLogService
) => {
  const registry = validateEventRegistry(config)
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
    if (!auditLog) return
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
      maxAttempts: definition.retry?.maxAttempts ?? 5,
      attempts: [],
    }
  }

  const transaction = async <T>(
    callback: (context: EventTransaction) => Promise<T>
  ): Promise<T> => {
    const result = await db.transaction(async (tx) => {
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
            await tx.events.append(event)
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
                await tx.events.enqueue(job)
              }
            }
            return structuredClone(event) as DomainEvent<typeof data>
          }),
        enqueue: (definition, input, options) =>
          guard(async () => {
            if (registry.tasks.get(key(definition)) !== definition)
              throw new Error('Unregistered task definition')
            return tx.events.enqueue(
              makeJob(definition, jsonValue(definition.schema.parse(input)), options)
            )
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
    })
    wake()
    return result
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
    if (active) return Promise.resolve({ processed: 0, completed: 0, failed: 0, lost: 0 })
    const budget = options.budgetMs ?? (options.persistent ? 2_147_000_000 : 10_000)
    const limit = options.limit ?? batchSize
    if (
      !Number.isFinite(budget) ||
      budget <= 0 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 1000
    ) {
      return Promise.reject(new Error('Invalid executor budget or batch size'))
    }
    active = (async () => {
      lastActivatedAt = new Date()
      const result: ProcessResult = { processed: 0, completed: 0, failed: 0, lost: 0 }
      const end = Date.now() + budget
      await tryProjectAudit(end)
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
      return result
    })()
      .catch((error) => {
        lastFailureAt = new Date()
        throw error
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
  return {
    transaction,
    enqueue: <T>(definition: TypedTaskDefinition<T>, input: T, options?: EnqueueOptions) =>
      transaction((tx) => tx.enqueue(definition, input, options)),
    processPending,
    wake,
    start() {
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
      return { lastActivatedAt, lastFailureAt, ...(await db.events.health(new Date())) }
    },
    async cancel(id: string) {
      return db.events.cancel(id, new Date())
    },
    async retry(id: string) {
      const result = await db.events.retry(id, new Date())
      if (result) wake()
      return result
    },
  }
}

export type EventService = ReturnType<typeof createEventService>
