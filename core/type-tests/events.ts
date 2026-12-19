import { z } from 'zod'
import { defineEvent, defineSubscription, defineTask, type EventService } from '../src/events'

const Saved = defineEvent({
  type: 'article.saved',
  version: 1,
  schema: z.object({ id: z.string() }),
})
const Task = defineTask({
  type: 'article.refresh',
  version: 1,
  schema: z.object({ id: z.string() }),
  run: async (input, context) => ({ id: input.id, key: context.idempotencyKey }),
})
defineSubscription({
  id: 'article.routes',
  event: Saved,
  mode: 'transactional',
  handle: async (event, context) => {
    const id: string = event.data.id
    await context.enqueue(Task, { id })
    // @ts-expect-error Transactional subscribers do not receive an execution lease.
    await context.heartbeat()
  },
})
defineSubscription({
  id: 'article.notify',
  event: Saved,
  mode: 'durable',
  handle: async (event, context) => {
    const id: string = event.data.id
    await context.heartbeat()
    return { id }
  },
})
declare const events: EventService
void events.enqueue(Task, { id: 'article' })
void events.schedules.create(
  Task,
  { id: 'article' },
  { trigger: { cron: '0 9 * * 1-5' }, timezone: 'Europe/Madrid' }
)
void events.schedules.update(
  'schedule',
  1,
  Task,
  { id: 'article' },
  { trigger: { at: new Date() }, timing: { mode: 'window', durationMs: 60_000 } }
)
// @ts-expect-error Schedule inputs retain the task schema.
void events.schedules.create(Task, { id: 1 }, { trigger: { at: new Date() } })
void events.schedules.create(
  Task,
  { id: 'article' },
  {
    trigger: { at: new Date() },
    // @ts-expect-error A window needs an explicit duration.
    timing: { mode: 'window' },
  }
)
// @ts-expect-error Task inputs are inferred from the definition's schema.
void events.enqueue(Task, { id: 1 })
void events.transaction(async (transaction) => {
  await transaction.emit(Saved, { id: 'article' })
  // @ts-expect-error Event payloads are inferred from the definition's schema.
  await transaction.emit(Saved, { id: 1 })
  // @ts-expect-error Event transaction handles cannot access raw driver state.
  void transaction.db.rawDB
})
