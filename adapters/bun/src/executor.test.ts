import { mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { MongoClient } from 'mongodb'
import { expect, test } from 'bun:test'
import { defineTask, f, getEventService, getPlatform } from '@rakun-kit/core'
import { mongoTestUri } from '../../../core/test-utils/mongo'
import { createRakunBun } from './server'

test.skipIf(!process.env.RAKUN_TEST_MONGO_URI)(
  'Bun server starts its executor and stops active work',
  async () => {
    const root = await mkdtemp(resolve(import.meta.dir, '..', '.tmp-rakun-executor-'))
    const uri = mongoTestUri(`cms_test_bun_executor_${crypto.randomUUID().replaceAll('-', '')}`)
    let entered!: () => void
    let aborted = false
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    const task = defineTask({
      type: 'test.bun',
      version: 1,
      schema: f.string().getSchema(),
      persistent: true,
      async run(_input, { signal }) {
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
      },
    })
    const app = createRakunBun({
      rootDir: root,
      web: false,
      manager: false,
      server: { development: true, hostname: '127.0.0.1', port: 0 },
      bootstrap: {
        literals: {},
        contentTypes: [],
        syncRoutes: false,
        mongo: { MONGO_URI: uri },
        eventSystem: { enabled: true, tasks: [task] },
      },
    })
    try {
      await app.serve()
      expect(getPlatform().framework).toBe('bun')
      expect(getPlatform().deployment).toBe('persistent')
      expect(getPlatform().realtime.metadata.transport).toBe('sse')
      await getEventService().enqueue(task, 'shutdown')
      await started
      await app.stop()
      expect(aborted).toBe(true)
    } finally {
      await app.stop()
      const client = await new MongoClient(uri).connect()
      try {
        await client.db().dropDatabase()
      } finally {
        await client.close()
      }
      await rm(root, { recursive: true, force: true })
    }
  },
  30_000
)
