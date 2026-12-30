import { CronExpressionParser } from 'cron-parser'
import type { DBService, DBTransaction } from '../orm/dbService'
import { assertIdentifier, jsonValue } from './definitions'
import type {
  EnqueueOptions,
  EventMetadata,
  JsonValue,
  TaskDefinition,
  TaskJob,
  TypedTaskDefinition,
} from './types'

export type ScheduleTrigger = { at: Date } | { cron: string; startAt?: Date; endAt?: Date }
export type ScheduleTiming = { mode: 'from' } | { mode: 'window'; durationMs: number }
export type ScheduleState = 'active' | 'paused' | 'completed' | 'cancelled'
export type TaskSchedule = EventMetadata & {
  id: string
  revision: number
  type: string
  version: number
  input: JsonValue
  persistent: boolean
  maxAttempts: number
  trigger: ScheduleTrigger
  timezone: string
  timing: ScheduleTiming
  group?: string
  overlap: 'skip' | 'wait'
  state: ScheduleState
  nextAt?: Date
  createdAt: Date
  updatedAt: Date
  deletedAt?: Date
}
export type ScheduleOptions = EventMetadata & {
  id?: string
  trigger: ScheduleTrigger
  timezone?: string
  timing?: ScheduleTiming
  group?: string
  overlap?: 'skip' | 'wait'
}
export type ScheduleQuery = {
  type?: string
  afterId?: string
  states?: ScheduleState[]
  resource?: EventMetadata['resource']
  dueAt?: Date
  limit?: number
  /** Trusted history queries; removed definitions stay hidden by default. */
  includeDeleted?: boolean
}

export const scheduleInstant = (value: Date): Date => {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime()))
    throw new Error('Invalid schedule instant; use a Date with an explicit UTC offset')
  return new Date(value)
}

export const scheduleTimezone = (value = 'UTC'): string => {
  // Reject numeric offsets: a recurrence must retain the region's DST rules.
  if (!value || /^[+-]/.test(value)) throw new Error('Invalid IANA timezone')
  new Intl.DateTimeFormat('en', { timeZone: value }).format()
  return value
}

export const nextScheduleInstant = (
  trigger: ScheduleTrigger,
  timezone: string,
  after: Date,
  seed = ''
): Date | undefined => {
  scheduleTimezone(timezone)
  scheduleInstant(after)
  if ('at' in trigger) {
    const at = scheduleInstant(trigger.at)
    return at > after ? at : undefined
  }
  const start = trigger.startAt ? scheduleInstant(trigger.startAt) : after
  const end = trigger.endAt ? scheduleInstant(trigger.endAt) : undefined
  if (end && end <= start) throw new Error('Schedule end must follow its start')
  const currentDate = new Date(Math.max(after.getTime(), start.getTime() - 1))
  // Validate syntax even when the end of the recurrence has already passed.
  const expression = CronExpressionParser.parse(trigger.cron, {
    currentDate,
    tz: timezone,
    hashSeed: seed,
  })
  const next = expression.next().toDate()
  return end && next >= end ? undefined : next
}

export const scheduleOccurrenceId = (id: string, at: Date) => `schedule:${id}:${at.getTime()}`

export const createScheduleService = (
  db: DBService,
  tasks: Map<string, TaskDefinition>,
  defaultTimezone: string,
  enqueue: (
    tx: DBTransaction,
    task: Pick<TaskDefinition, 'type' | 'version' | 'persistent' | 'retry'>,
    input: JsonValue,
    options: EnqueueOptions,
    schedule: TaskSchedule
  ) => Promise<TaskJob>,
  wake: () => void,
  durable: boolean
) => {
  scheduleTimezone(defaultTimezone)
  const requireDurable = () => {
    if (!durable) throw new Error('Scheduling requires eventSystem.enabled')
  }
  const build = <T>(
    task: TypedTaskDefinition<T>,
    input: T,
    options: ScheduleOptions
  ): TaskSchedule => {
    requireDurable()
    if (tasks.get(`${task.type}@${task.version}`) !== task)
      throw new Error('Unregistered task definition')
    const now = new Date()
    const id = options.id ?? crypto.randomUUID()
    assertIdentifier(id)
    // Occurrence IDs also obey the task identifier length bound.
    if (id.length > 100) throw new Error('Schedule ID exceeds 100 characters')
    const timezone = scheduleTimezone(options.timezone ?? defaultTimezone)
    const timing = options.timing ?? { mode: 'from' }
    if (timing.mode !== 'from' && timing.mode !== 'window')
      throw new Error('Invalid schedule timing')
    if (
      timing.mode === 'window' &&
      (!Number.isSafeInteger(timing.durationMs) || timing.durationMs < 1)
    )
      throw new Error('Invalid schedule execution window')
    if (options.overlap && !['skip', 'wait'].includes(options.overlap))
      throw new Error('Invalid overlap policy')
    const trigger = structuredClone(options.trigger)
    if ('at' in trigger === 'cron' in trigger)
      throw new Error('Choose a one-off date or cron recurrence')
    const parsedInput = jsonValue(task.schema.parse(input))
    const resource = task.resource?.(parsedInput) ?? options.resource
    const nextAt =
      'at' in trigger
        ? scheduleInstant(trigger.at)
        : nextScheduleInstant(trigger, timezone, new Date(now.getTime() - 1), id)
    if (nextAt && timing.mode === 'window')
      scheduleInstant(new Date(nextAt.getTime() + timing.durationMs))
    return {
      id,
      revision: 1,
      type: task.type,
      version: task.version,
      input: parsedInput,
      trigger,
      timezone,
      timing,
      persistent: task.persistent ?? false,
      maxAttempts: task.retry?.maxAttempts ?? 5,
      ...(options.tenantId ? { tenantId: options.tenantId } : {}),
      ...(options.actor ? { actor: structuredClone(options.actor) } : {}),
      ...(resource ? { resource: structuredClone(resource) } : {}),
      correlationId: options.correlationId ?? crypto.randomUUID(),
      ...(options.causationId ? { causationId: options.causationId } : {}),
      ...(options.group ? { group: options.group } : {}),
      overlap: options.overlap ?? 'wait',
      state: nextAt ? 'active' : 'completed',
      ...(nextAt ? { nextAt } : {}),
      createdAt: now,
      updatedAt: now,
    }
  }
  const cancelPending = async (tx: DBTransaction, scheduleId: string) => {
    // Page until exhausted: never silently leave jobs behind the public list limit.
    for (;;) {
      const jobs = await tx.events.listJobs({ scheduleId, states: ['pending'], limit: 200 })
      if (!jobs.length) break
      for (const job of jobs) await tx.events.cancel(job.id, new Date())
    }
  }
  const createIn = async <T>(
    tx: DBTransaction,
    task: TypedTaskDefinition<T>,
    input: T,
    options: ScheduleOptions
  ) => {
    const schedule = build(task, input, options)
    if (schedule.resource) await tx.events.lockScheduleResource(schedule.resource)
    if (!(await tx.events.saveSchedule(schedule))) throw new Error('Schedule already exists')
    return schedule
  }
  const change = async (
    id: string,
    revision: number,
    mutate: (schedule: TaskSchedule) => TaskSchedule
  ) => {
    requireDurable()
    const result = await db.transaction(async (tx) => {
      const current = await tx.events.getSchedule(id)
      if (!current || current.revision !== revision) throw new Error('Schedule revision conflict')
      if (current.resource) await tx.events.lockScheduleResource(current.resource)
      const next = mutate(current)
      if (
        next.resource &&
        (next.resource.type !== current.resource?.type || next.resource.id !== current.resource?.id)
      )
        await tx.events.lockScheduleResource(next.resource)
      next.revision = current.revision + 1
      next.updatedAt = new Date()
      if (!(await tx.events.saveSchedule(next, revision)))
        throw new Error('Schedule revision conflict')
      await cancelPending(tx, id)
      return next
    })
    wake()
    return result
  }
  return {
    async create<T>(task: TypedTaskDefinition<T>, input: T, options: ScheduleOptions) {
      requireDurable()
      const schedule = await db.transaction((tx) => createIn(tx, task, input, options))
      wake()
      return schedule
    },
    /** Creates linked actions atomically; useful for publication windows. */
    async createPair<A, B>(
      first: { task: TypedTaskDefinition<A>; input: A; options: ScheduleOptions },
      second: { task: TypedTaskDefinition<B>; input: B; options: ScheduleOptions }
    ) {
      requireDurable()
      const result = await db.transaction(async (tx) => [
        await createIn(tx, first.task, first.input, first.options),
        await createIn(tx, second.task, second.input, second.options),
      ])
      wake()
      return result
    },
    update<T>(
      id: string,
      revision: number,
      task: TypedTaskDefinition<T>,
      input: T,
      options: Omit<ScheduleOptions, 'id'>
    ) {
      return change(id, revision, (current) => {
        if (current.state === 'cancelled') throw new Error('Cancelled schedules cannot be edited')
        return { ...build(task, input, { ...options, id }), createdAt: current.createdAt }
      })
    },
    pause: (id: string, revision: number) =>
      change(id, revision, (current) => {
        if (current.state !== 'active') throw new Error('Only active schedules can be paused')
        return { ...current, state: 'paused' }
      }),
    resume: (id: string, revision: number) =>
      change(id, revision, (current) => {
        if (current.state !== 'paused') throw new Error('Only paused schedules can be resumed')
        return { ...current, state: current.nextAt ? 'active' : 'completed' }
      }),
    cancel: (id: string, revision: number) =>
      change(id, revision, (current) => ({ ...current, state: 'cancelled' })),
    delete: (id: string, revision: number) =>
      change(id, revision, (current) => {
        if (current.state !== 'cancelled')
          throw new Error('Only cancelled schedules can be deleted')
        return { ...current, deletedAt: new Date() }
      }),
    reactivate(
      id: string,
      revision: number,
      options: { at?: Date; input?: JsonValue; actor?: ScheduleOptions['actor'] } = {}
    ) {
      return change(id, revision, (current) => {
        if (current.state !== 'cancelled')
          throw new Error('Only cancelled schedules can be reactivated')
        const task = tasks.get(`${current.type}@${current.version}`)
        if (!task) throw new Error('Schedule task unavailable')
        const trigger =
          'at' in current.trigger ? { at: options.at ?? current.trigger.at } : current.trigger
        if (('at' in trigger && trigger.at <= new Date()) || (!('at' in trigger) && options.at))
          throw new Error('Reactivation requires a future schedule date')
        if ('cron' in trigger && trigger.endAt && trigger.endAt <= new Date())
          throw new Error('Reactivation has no future occurrences')
        const next = build(task, options.input === undefined ? current.input : options.input, {
          ...current,
          trigger,
          actor: options.actor ?? current.actor,
        })
        if (!next.nextAt) throw new Error('Reactivation has no future occurrences')
        return { ...next, createdAt: current.createdAt }
      })
    },
    async get(id: string) {
      requireDurable()
      return db.events.getSchedule(id)
    },
    async list(query: ScheduleQuery = {}) {
      requireDurable()
      return db.events.listSchedules(query)
    },
    async materialize(limit: number, end: number) {
      requireDurable()
      let count = 0
      while (count < limit && Date.now() < end) {
        const due = await db.events.listSchedules({
          states: ['active'],
          dueAt: new Date(),
          limit: 1,
        })
        if (!due.length) break
        await db.transaction(async (tx) => {
          const schedule = await tx.events.getSchedule(due[0].id)
          if (
            !schedule ||
            schedule.state !== 'active' ||
            !schedule.nextAt ||
            schedule.nextAt > new Date()
          )
            return
          const at = schedule.nextAt
          if (schedule.resource) await tx.events.lockScheduleResource(schedule.resource)
          const nextAt = nextScheduleInstant(schedule.trigger, schedule.timezone, at, schedule.id)
          if (!(await tx.events.advanceSchedule(schedule, nextAt))) return
          const task = tasks.get(`${schedule.type}@${schedule.version}`)
          // Retain every missed occurrence; expired windows become inspectable skipped jobs.
          const job = await enqueue(
            tx,
            task ?? {
              type: schedule.type,
              version: schedule.version,
              persistent: schedule.persistent,
              retry: { maxAttempts: schedule.maxAttempts },
            },
            schedule.input,
            {
              ...schedule,
              id: scheduleOccurrenceId(schedule.id, at),
              at,
              ...(schedule.timing.mode === 'window'
                ? { deadline: new Date(at.getTime() + schedule.timing.durationMs) }
                : {}),
            },
            schedule
          )
        })
        count++
      }
      return count
    },
  }
}
