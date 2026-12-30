import type { z } from 'zod'
import type { TaskSchedule, ScheduleQuery } from './schedules'
import type { DBService, DBTransaction } from '../orm/dbService'
import type {
  EventLogActor,
  EventLogInput,
  EventLogJsonValue,
  EventLogResource,
} from '../eventLog/types'

export type JsonValue = EventLogJsonValue

export type EventMetadata = {
  tenantId?: string
  actor?: EventLogActor
  resource?: EventLogResource
  correlationId?: string
  causationId?: string
}

export type DomainEvent<T = unknown> = EventMetadata & {
  id: string
  type: string
  version: number
  occurredAt: Date
  data: T
}

export type EventDefinition<T = unknown> = {
  type: string
  version: number
  schema: z.ZodType<T>
}

export type TaskState = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled' | 'skipped'
export type TaskAttempt = {
  number: number
  startedAt: Date
  finishedAt?: Date
  outcome?: 'completed' | 'failed' | 'expired' | 'skipped'
  code?: string
}

export type TaskJob = EventMetadata & {
  id: string
  type: string
  version: number
  input: JsonValue
  state: TaskState
  createdAt: Date
  scheduledAt: Date
  availableAt: Date
  deadline?: Date
  eventId?: string
  subscriberId?: string
  scheduleId?: string
  scheduleRevision?: number
  timezone?: string
  group?: string
  overlap?: 'skip' | 'wait'
  persistent: boolean
  maxAttempts: number
  attempts: TaskAttempt[]
  owner?: string
  leaseUntil?: Date
  startedAt?: Date
  finishedAt?: Date
  result?: JsonValue
  errorCode?: string
}

export type TaskContext = {
  db: DBService
  job: TaskJob
  signal: AbortSignal
  /** Stable across retries. Forward it to external systems supporting idempotency. */
  idempotencyKey: string
  heartbeat(): Promise<boolean>
}

export type RetryPolicy = {
  maxAttempts?: number
  initialDelayMs?: number
  maxDelayMs?: number
}

export type TaskDefinition = {
  type: string
  version: number
  schema: z.ZodType
  persistent?: boolean
  retry?: RetryPolicy
  resource?(input: unknown): NonNullable<EventMetadata['resource']>
  run(input: unknown, context: TaskContext): Promise<JsonValue | void>
}

export type EventTransaction = {
  db: DBTransaction
  emit<T>(
    definition: EventDefinition<T>,
    data: T,
    metadata?: EventMetadata
  ): Promise<DomainEvent<T>>
  enqueue<T>(
    definition: TypedTaskDefinition<T>,
    input: T,
    options?: EnqueueOptions
  ): Promise<TaskJob>
}

export type EventSubscription = {
  id: string
  event: EventDefinition
} & (
  | {
      mode: 'transactional'
      handle(event: DomainEvent, context: EventTransaction): Promise<void>
    }
  | {
      mode: 'durable'
      persistent?: boolean
      retry?: RetryPolicy
      handle(event: DomainEvent, context: TaskContext): Promise<JsonValue | void>
    }
)

/** The helper's public type retains the input schema; the registry uses an erased handler. */
export type TypedTaskDefinition<T> = TaskDefinition & { schema: z.ZodType<T> }

export type EnqueueOptions = EventMetadata & {
  /** Deduplicates an intentional command, not just an execution attempt. */
  id?: string
  at?: Date
  deadline?: Date
  group?: string
  overlap?: 'skip' | 'wait'
}

export type JobQuery = {
  before?: { at: Date; id: string }
  states?: TaskState[]
  type?: string
  eventId?: string
  scheduleId?: string
  resource?: EventLogResource
  correlationId?: string
  from?: Date
  to?: Date
  limit?: number
}

export type DomainEventQuery = {
  before?: { at: Date; id: string }
  type?: string
  correlationId?: string
  resource?: EventLogResource
  from?: Date
  to?: Date
  limit?: number
}

export type ExecutorHealth = {
  lastActivatedAt?: Date
  lastFailureAt?: Date
  lastBoundedActivationAt?: Date
  lastPersistentActivationAt?: Date
}

/** Portable persistence contract. Bound repositories participate in DBService.transaction. */
export interface EventRepository {
  lockScheduleResource(resource: NonNullable<EventMetadata['resource']>): Promise<void>
  getSchedule(id: string): Promise<TaskSchedule | null>
  listSchedules(query: ScheduleQuery): Promise<TaskSchedule[]>
  saveSchedule(schedule: TaskSchedule, revision?: number): Promise<boolean>
  advanceSchedule(schedule: TaskSchedule, nextAt?: Date): Promise<boolean>
  getTaskEffect(id: string): Promise<JsonValue | null>
  saveTaskEffect(id: string, result: JsonValue): Promise<void>
  append(event: DomainEvent<JsonValue>): Promise<void>
  getEvent(id: string): Promise<DomainEvent<JsonValue> | null>
  listEvents(query: DomainEventQuery): Promise<Array<DomainEvent<JsonValue>>>
  enqueue(job: TaskJob): Promise<TaskJob>
  getJob(id: string): Promise<TaskJob | null>
  listJobs(query: JobQuery): Promise<TaskJob[]>
  claim(input: {
    now: Date
    owner: string
    leaseMs: number
    persistent: boolean
  }): Promise<TaskJob | null>
  renew(input: { id: string; owner: string; now: Date; leaseUntil: Date }): Promise<boolean>
  settle(input: {
    id: string
    owner: string
    now: Date
    state: 'completed' | 'pending' | 'failed' | 'skipped'
    availableAt?: Date
    result?: JsonValue
    code?: string
  }): Promise<boolean>
  cancel(id: string, now: Date): Promise<boolean>
  retry(id: string, now: Date): Promise<boolean>
  pendingAudit(
    limit: number
  ): Promise<Array<{ jobId: string; event: EventLogInput & { deduplicationKey: string } }>>
  acknowledgeAudit(jobId: string, deduplicationKey: string): Promise<void>
  recordActivation(now: Date, persistent: boolean, failed?: boolean): Promise<void>
  health(
    now: Date
  ): Promise<ExecutorHealth & { pending: number; failed: number; oldestPendingAt?: Date }>
}

export type EventSystemConfig = {
  events?: readonly EventDefinition[]
  subscriptions?: readonly EventSubscription[]
  tasks?: readonly TaskDefinition[]
  /** Persist events and defer deliveries. Otherwise run subscriptions inline without rollback or recovery. */
  enabled?: boolean
  /** IANA project timezone for cron schedules; defaults to UTC. */
  timezone?: string
  executor?: { intervalMs?: number; batchSize?: number; leaseMs?: number }
}
