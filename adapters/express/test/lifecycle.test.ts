import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { MongoClient } from 'mongodb'
import {
  createEventService,
  defineTask,
  f,
  getEventService,
  getMongoService,
  getPlatform,
  rakunBootstrap,
} from '@rakun-kit/core'
import { mongoTestUri } from '../../../core/test-utils/mongo'
import { initializeRakunExpress, shutdownRakun } from '../src/bootstrap'
import { createExpressPlatform } from '../src/platform'

describe.skipIf(!process.env.RAKUN_TEST_MONGO_URI)('Express host lifecycle (replica set)', () => {
  let finished!: () => void
  let entered!: () => void
  let aborted = false
  const task = defineTask({
    type: 'test.host',
    version: 1,
    schema: f.string().getSchema(),
    persistent: true,
    async run(input, { signal }) {
      if (input === 'shutdown') {
        const cancelled = new Promise<void>((resolve) =>
          signal.addEventListener(
            'abort',
            () => {
              aborted = true
              resolve()
            },
            { once: true }
          )
        )
        entered()
        await cancelled
      } else finished()
    },
  })
  const bootstrap = {
    literals: {},
    contentTypes: [],
    syncRoutes: false,
    mongo: {
      MONGO_URI: mongoTestUri(
        `cms_test_express_lifecycle_${crypto.randomUUID().replaceAll('-', '')}`
      ),
    },
    eventSystem: { enabled: true, tasks: [task], executor: { intervalMs: 10 } },
  }
  beforeAll(async () => {
    await initializeRakunExpress(bootstrap)
  })
  afterAll(async () => {
    await shutdownRakun()
    const client = await new MongoClient(bootstrap.mongo.MONGO_URI).connect()
    try {
      await client.db().dropDatabase()
    } finally {
      await client.close()
    }
  })
  it('starts the persistent executor before the host receives any HTTP request', async () => {
    expect(getPlatform().framework).toBe('express')
    expect(getPlatform().deployment).toBe('persistent')
    const completed = new Promise<void>((resolve) => {
      finished = resolve
    })
    // Another service/process cannot send this worker an in-memory wake.
    const producer = createEventService(await getMongoService(), { tasks: [task] })
    await producer.enqueue(task, 'periodic')
    await completed
  })
  it('propagates cancellation and waits for active work before closing the database', async () => {
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    await getEventService().enqueue(task, 'shutdown')
    await started
    await shutdownRakun()
    expect(aborted).toBe(true)
  })
  it('preserves explicit serverless deployment and realtime configuration', async () => {
    const platform = createExpressPlatform({ deployment: 'serverless' })
    rakunBootstrap({ ...bootstrap, platform })
    await initializeRakunExpress({ ...bootstrap, platform })
    expect(getPlatform()).toBe(platform)
    const completed = new Promise<void>((resolve) => {
      finished = resolve
    })
    const events = getEventService()
    await events.enqueue(task, 'separate-worker')
    expect((await events.processPending()).processed).toBe(0)
    // The same serverless bootstrap can be used by a dedicated persistent worker.
    events.start()
    await completed
    await events.stop()
  })
})
