import { describe, expect, it } from 'bun:test'
import { z } from 'zod'
import type { DBService } from '../orm/dbService'
import { createEventLogServiceFromAdapter } from '../eventLog/service'
import type { EventLogWrite } from '../eventLog/types'
import { defineEvent, defineSubscription, defineTask } from './definitions'
import { createEventService, InlineDeliveryError } from './service'

const Saved = defineEvent({ type: 'test.saved', version: 1, schema: z.object({ id: z.string() }) })
const Changed = defineEvent({
  type: 'test.changed',
  version: 1,
  schema: z.object({ id: z.string() }),
})

// Inline delivery must never touch a transaction or the durable repository.
const db = new Proxy({} as DBService, {
  get(_target, property) {
    throw new Error(`Unexpected database access: ${String(property)}`)
  },
})

describe('inline event delivery', () => {
  it('prepares before returning and drains reactions and descendants in FIFO order', async () => {
    const calls: string[] = []
    const service = createEventService(
      db,
      {
        events: [Saved, Changed],
        subscriptions: [
          defineSubscription({
            id: 'prepare',
            event: Saved,
            mode: 'transactional',
            async handle(event, { emit }) {
              calls.push('prepare')
              await emit(Changed, event.data)
            },
          }),
          defineSubscription({
            id: 'changed',
            event: Changed,
            mode: 'durable',
            async handle() {
              calls.push('changed')
            },
          }),
          defineSubscription({
            id: 'first',
            event: Saved,
            mode: 'durable',
            async handle(event) {
              calls.push('first')
              await service.transaction(({ emit }) => emit(Changed, event.data))
            },
          }),
          defineSubscription({
            id: 'second',
            event: Saved,
            mode: 'durable',
            async handle() {
              calls.push('second')
            },
          }),
        ],
      },
      undefined,
      'inline'
    )
    const result = await service.transaction(async ({ emit }) => {
      await emit(Saved, { id: 'one' })
      expect(calls).toEqual(['prepare'])
      calls.push('command finished')
      return 42
    })
    expect(result).toBe(42)
    expect(calls).toEqual(['prepare', 'command finished', 'changed', 'first', 'second', 'changed'])
    expect(await service.processPending()).toMatchObject({ processed: 0 })
    expect(await service.health()).toMatchObject({ pending: 0, failed: 0 })
  })

  it('keeps concurrent invocation queues isolated', async () => {
    const calls: string[] = []
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const service = createEventService(
      db,
      {
        events: [Saved],
        subscriptions: [
          defineSubscription({
            id: 'deliver',
            event: Saved,
            mode: 'durable',
            async handle(event) {
              calls.push(event.data.id)
              if (event.data.id === 'one') await gate
            },
          }),
        ],
      },
      undefined,
      'inline'
    )
    const first = service.transaction(({ emit }) => emit(Saved, { id: 'one' }))
    await service.transaction(({ emit }) => emit(Saved, { id: 'two' }))
    expect(calls).toContain('two')
    release()
    await first
    expect(calls).toHaveLength(2)
  })

  it('drops pending reactions when the command or its preparation fails', async () => {
    let deliveries = 0
    const service = createEventService(
      db,
      {
        events: [Saved],
        subscriptions: [
          defineSubscription({
            id: 'deliver',
            event: Saved,
            mode: 'durable',
            async handle() {
              deliveries++
            },
          }),
        ],
      },
      undefined,
      'inline'
    )
    await expect(
      service.transaction(async ({ emit }) => {
        await emit(Saved, { id: 'one' })
        throw new Error('business failure')
      })
    ).rejects.toThrow('business failure')
    expect(deliveries).toBe(0)
    // Catching an invalid emission does not turn the command into a success.
    await expect(
      service.transaction(async ({ emit }) => {
        await emit(Saved, { id: 'one' })
        await emit(Saved, { id: 1 } as never).catch(() => undefined)
      })
    ).rejects.toThrow()
    expect(deliveries).toBe(0)
  })

  it('finishes independent reactions after a failure and audits only safe facts', async () => {
    const audit: EventLogWrite[] = []
    const auditLog = createEventLogServiceFromAdapter({
      adapter: {
        async append(event) {
          audit.push(event)
          return { ...event, id: crypto.randomUUID() }
        },
        async query() {
          return { items: [] }
        },
      },
    })
    let delivered = false
    const service = createEventService(
      db,
      {
        events: [Saved],
        subscriptions: [
          defineSubscription({
            id: 'fail',
            event: Saved,
            mode: 'durable',
            async handle() {
              throw new Error('private credentials')
            },
          }),
          defineSubscription({
            id: 'deliver',
            event: Saved,
            mode: 'durable',
            async handle() {
              delivered = true
            },
          }),
        ],
      },
      auditLog,
      'inline'
    )
    await expect(
      service.transaction(({ emit }) =>
        emit(
          Saved,
          { id: 'one' },
          {
            correlationId: 'request-id',
          }
        )
      )
    ).rejects.toBeInstanceOf(InlineDeliveryError)
    expect(delivered).toBe(true)
    expect(audit.filter((event) => event.type === 'task.failed')).toHaveLength(1)
    expect(audit.every((event) => event.correlationId === 'request-id')).toBe(true)
    expect(audit.map((event) => event.type)).toEqual([
      'task.started',
      'task.failed',
      'task.started',
      'task.completed',
    ])
    expect(JSON.stringify(audit)).not.toContain('private credentials')
  })

  it('shares isolated event snapshots and inherits causal metadata during preparation', async () => {
    const service = createEventService(
      db,
      {
        events: [Saved, Changed],
        subscriptions: [
          defineSubscription({
            id: 'mutate',
            event: Saved,
            mode: 'transactional',
            async handle(event) {
              event.data.id = 'mutated'
            },
          }),
          defineSubscription({
            id: 'prepare',
            event: Saved,
            mode: 'transactional',
            async handle(event, { emit }) {
              expect(event.data.id).toBe('one')
              await emit(Changed, event.data)
            },
          }),
          defineSubscription({
            id: 'changed',
            event: Changed,
            mode: 'durable',
            async handle(event, context) {
              expect(event.data.id).toBe('one')
              expect(event.correlationId).toBe('request-id')
              expect(event.causationId).toBeDefined()
              expect(context.idempotencyKey).toBe(context.job.id)
            },
          }),
        ],
      },
      undefined,
      'inline'
    )
    await service.transaction(({ emit }) =>
      emit(
        Saved,
        { id: 'one' },
        {
          correlationId: 'request-id',
        }
      )
    )
  })

  it('runs immediate tasks after the callback and rejects durable-only scheduling', async () => {
    const calls: string[] = []
    const task = defineTask({
      type: 'test.task',
      version: 1,
      schema: z.object({ id: z.string() }),
      async run(input) {
        calls.push(input.id)
      },
    })
    const service = createEventService(db, { tasks: [task] }, undefined, 'inline')
    await service.transaction(async ({ enqueue }) => {
      await enqueue(task, { id: 'one' })
      expect(calls).toEqual([])
    })
    expect(calls).toEqual(['one'])
    await expect(
      service.enqueue(
        task,
        { id: 'future' },
        {
          at: new Date(Date.now() + 1000),
        }
      )
    ).rejects.toThrow('require durable events')
    expect(calls).toEqual(['one'])
  })

  it('rejects transactions started from detached work after the invocation ends', async () => {
    const service = createEventService(db, { events: [Saved] }, undefined, 'inline')
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let detached!: Promise<unknown>
    await service.transaction(async () => {
      detached = gate.then(() => service.transaction(({ emit }) => emit(Saved, { id: 'late' })))
    })
    release()
    await expect(detached).rejects.toThrow('invocation has finished')
  })
})
