import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import {
  defineTask,
  f,
  getEventService,
  getMongoService,
  getPlatform,
  queryEvents,
  rakunBootstrap,
  shutdownRakun,
  type DBService,
} from '@rakun-kit/core'
import { mongoTestUri } from '../../../core/test-utils/mongo'
import { rakunNext } from '../src'
import { createRakunTaskHandler } from '../src/tasks'
import { createNextPlatform } from '../src/platform'

describe('task endpoint configuration', () => {
  it('rejects missing credentials and invalid server limits', () => {
    for (const options of [
      { token: '' },
      { token: ' ' },
      { token: 'secret', limit: 1001 },
      { token: 'secret', budgetMs: 0 },
      { token: 'secret', budgetMs: 2_147_000_001 },
    ]) {
      expect(() => createRakunTaskHandler(options)).toThrow()
    }
  })
})

describe.skipIf(!process.env.RAKUN_TEST_MONGO_URI)('Next task endpoint (replica set)', () => {
  const secret = 'scheduler-test-secret'
  const short = defineTask({
    type: 'test.short',
    version: 1,
    schema: f.string().getSchema(),
    run: async () => {},
  })
  const long = defineTask({ ...short, type: 'test.long', persistent: true })
  const stuck = defineTask({
    ...short,
    type: 'test.stuck',
    run: async () => new Promise<never>(() => {}),
  })
  const bootstrap = {
    literals: {},
    contentTypes: [],
    syncRoutes: false,
    mongo: {
      MONGO_URI: mongoTestUri(`cms_test_next_tasks_${crypto.randomUUID().replaceAll('-', '')}`),
    },
    eventSystem: { enabled: true, tasks: [short, long, stuck] },
  }
  const routes = rakunNext({
    bootstrap,
    tasks: { token: secret, limit: 1, budgetMs: 100, path: 'executor' },
  })
  let db: DBService
  const request = (method: string, token = secret, suffix = '') =>
    new Request(`http://localhost/api/executor${suffix}`, {
      method,
      headers: { Authorization: `Bearer ${token}` },
    })
  const route = (req: Request) =>
    routes.POST(req, { params: Promise.resolve({ slug: ['executor'] }) })
  beforeAll(async () => {
    await route(request('GET'))
    db = await getMongoService()
  })
  beforeEach(async () => {
    await db.rawDB.collection('_rakun_task_jobs').deleteMany({})
  })
  afterAll(async () => {
    try {
      await db?.rawDB.dropDatabase()
    } finally {
      await shutdownRakun()
    }
  })
  it('applies the Next serverless profile and keeps polling', async () => {
    expect(getPlatform().framework).toBe('next')
    expect(getPlatform().deployment).toBe('serverless')
    expect(getPlatform().realtime.metadata.transport).toBe('polling')
    expect((await route(request('GET'))).headers.get('cache-control')).toBe('no-store')
  })
  it('does not expose a task endpoint unless configured', async () => {
    const unconfigured = rakunNext({ bootstrap, integrations: [] })
    const response = await unconfigured.POST(request('POST'), {
      params: Promise.resolve({ slug: ['executor'] }),
    })
    expect(response.status).toBe(404)
  })
  it('authenticates health and ticks and audits failures without secrets', async () => {
    for (const method of ['GET', 'POST']) {
      expect((await route(request(method, 'wrong', `?token=${secret}`))).status).toBe(401)
    }
    const records = (await queryEvents({ types: ['api.operation.failed'] })).items
    expect(records.length).toBeGreaterThanOrEqual(2)
    expect(JSON.stringify(records)).not.toContain(secret)
    expect((await getEventService().health()).lastActivatedAt).toBeUndefined()
  })
  it('uses server limits and leaves persistent tasks for a separate worker', async () => {
    const events = getEventService()
    const persistent = await events.enqueue(long, 'private input')
    await events.enqueue(short, 'private input')
    await events.enqueue(short, 'private input')
    const response = await route(request('POST', secret, '?limit=1000&persistent=true'))
    expect(response.status).toBe(200)
    expect((await response.json()).processed).toBe(1)
    expect((await db.events.getJob(persistent.id))?.state).toBe('pending')
    const response2 = await route(request('POST'))
    expect((await response2.json()).processed).toBe(1)
    const health = await (await route(request('GET'))).json()
    expect(health.lastBoundedActivationAt).toBeString()
    expect(JSON.stringify(health)).not.toContain('private input')
    const successes = (await queryEvents({ types: ['tasks.process.succeeded'] })).items
    expect(successes.length).toBeGreaterThanOrEqual(2)
  })
  it('bounds waiting and accepts concurrent repeated ticks without duplicate delivery', async () => {
    const job = await getEventService().enqueue(stuck, 'private input')
    const start = Date.now()
    const responses = await Promise.all([route(request('POST')), route(request('POST'))])
    const results = await Promise.all(responses.map((response) => response.json()))
    expect(results.reduce((sum, result) => sum + result.processed, 0)).toBe(1)
    expect(results.reduce((sum, result) => sum + result.lost, 0)).toBe(1)
    expect(Date.now() - start).toBeLessThan(1500)
    expect((await db.events.getJob(job.id))?.attempts).toHaveLength(1)
  })
  it('rejects unsupported methods and does not cache errors', async () => {
    const response = await route(request('PUT'))
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('GET, POST')
    expect(response.headers.get('cache-control')).toBe('no-store')
  })
  it('audits unexpected failures and returns no internal details', async () => {
    const events = getEventService()
    const health = events.health
    events.health = async () => {
      throw new Error('private database details')
    }
    try {
      const response = await route(request('GET'))
      expect(response.status).toBe(500)
      expect(await response.json()).toEqual({ ok: false })
      const records = (await queryEvents({ types: ['api.operation.failed'] })).items
      expect(records.some((record) => record.data?.statusCode === 500)).toBe(true)
      expect(JSON.stringify(records)).not.toContain('private database details')
    } finally {
      events.health = health
    }
  })
  it('supports a separate route and preserves an explicitly supplied platform', async () => {
    const platform = createNextPlatform({ deployment: 'persistent' })
    rakunBootstrap({ ...bootstrap, platform })
    const standalone = createRakunTaskHandler({
      bootstrap: { ...bootstrap, platform },
      token: secret,
    })
    expect((await standalone(request('GET'))).status).toBe(200)
    expect(getPlatform()).toBe(platform)
    await getEventService().stop()
  })
  it('rejects ticks when durable execution is disabled', async () => {
    rakunBootstrap({ ...bootstrap, eventSystem: { enabled: false } })
    expect((await createRakunTaskHandler({ token: secret })(request('POST'))).status).toBe(409)
  })
  it('applies changed execution profiles returned by a bootstrap factory', async () => {
    let platform = createNextPlatform()
    const handler = createRakunTaskHandler({
      bootstrap: () => ({ ...bootstrap, platform }),
      token: secret,
    })
    expect((await handler(request('GET'))).status).toBe(200)
    platform = createNextPlatform({ deployment: 'persistent' })
    expect((await handler(request('GET'))).status).toBe(200)
    expect(getPlatform()).toBe(platform)
    await getEventService().stop()
  })
})
