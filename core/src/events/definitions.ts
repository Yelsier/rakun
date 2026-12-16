import type { z } from 'zod'
import type {
  DomainEvent,
  EventDefinition,
  EventSubscription,
  EventTransaction,
  EventMetadata,
  JsonValue,
  RetryPolicy,
  TaskContext,
  TypedTaskDefinition,
} from './types'

export const defineEvent = <T>(definition: EventDefinition<T>): EventDefinition<T> => definition

export const defineTask = <T>(definition: {
  type: string
  version: number
  schema: z.ZodType<T>
  persistent?: boolean
  retry?: RetryPolicy
  resource?(input: T): NonNullable<EventMetadata['resource']>
  run(input: T, context: TaskContext): Promise<JsonValue | void>
}): TypedTaskDefinition<T> => ({
  ...definition,
  ...(definition.resource
    ? { resource: (input: unknown) => definition.resource!(input as T) }
    : {}),
  // The executor validates the persisted input before invoking this erased handler.
  run: (input, context) => definition.run(input as T, context),
})

export function defineSubscription<T>(definition: {
  id: string
  event: EventDefinition<T>
  mode: 'transactional'
  handle(event: DomainEvent<T>, context: EventTransaction): Promise<void>
}): EventSubscription
export function defineSubscription<T>(definition: {
  id: string
  event: EventDefinition<T>
  mode: 'durable'
  persistent?: boolean
  retry?: RetryPolicy
  handle(event: DomainEvent<T>, context: TaskContext): Promise<JsonValue | void>
}): EventSubscription
export function defineSubscription(definition: EventSubscription): EventSubscription {
  return definition
}

export class PermanentTaskError extends Error {
  constructor(public readonly code = 'task.permanent_failure') {
    super('Task cannot be retried automatically')
  }
}

export class SkipTaskError extends Error {
  constructor(public readonly code = 'task.skipped') {
    super('Task was skipped')
  }
}

export const assertIdentifier = (value: string): void => {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,199}$/.test(value)) {
    throw new Error('Invalid event, subscription or task identifier')
  }
}

/** Reject lossy serialization, class instances, nonfinite numbers and cycles. */
export function jsonValue(value: unknown, seen = new Set<object>()): JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value !== 'object' || !value || seen.has(value)) {
    throw new Error('Event data must be plain JSON')
  }
  seen.add(value)
  try {
    if (Array.isArray(value)) return value.map((entry) => jsonValue(entry, seen))
    if (Object.getPrototypeOf(value) !== Object.prototype) {
      throw new Error('Event data must be plain JSON')
    }
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, jsonValue(entry, seen)])
    )
  } finally {
    seen.delete(value)
  }
}
