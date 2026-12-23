import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { MongoClient, type Db } from 'mongodb'

import ContentType from '../lib/ContentType'
import { Fields } from '../lib/fields'
import { registerContentType } from '../lib/Registry'
import { createLogger } from '../lib/Logger'
import type { DBService, DBTransaction } from './dbService'
import { createMongoDBService } from './mongoService'
import { mongoTestUri } from '../../test-utils/mongo'

const Item = new ContentType({
  name: 'TransactionItem',
  fields: { title: Fields.string(), count: Fields.number() },
  uniques: [['title']],
}).versioned({ maxVersions: 2 })
const Marker = new ContentType({
  name: 'TransactionMarker',
  fields: { title: Fields.string() },
})
const Actor = new ContentType({
  name: 'ManagerUser',
  fields: { user: Fields.string() },
})
const Related = new ContentType({
  name: 'TransactionRelated',
  fields: { item: Fields.relation(Item, 'existing') },
})
let failHook = false
const Hooked = new ContentType({
  name: 'TransactionHooked',
  fields: { title: Fields.string() },
})
  .versioned()
  .withHooks({
    afterInsert: async ({ context, document }) => {
      await context.db.create(Marker, { _type: Marker.name, title: String(document._id) })
      if (failHook) throw new Error('hook failure')
    },
  })

// Set this explicitly to a disposable replica set; never reconfigure the local MongoDB.
describe.skipIf(!process.env.RAKUN_TEST_MONGO_URI)('MongoDB transactions (replica set)', () => {
  let client: MongoClient
  let raw: Db
  let db: DBService

  beforeAll(async () => {
    client = new MongoClient(
      mongoTestUri(`cms_test_transactions_${crypto.randomUUID().replaceAll('-', '')}`)
    )
    await client.connect()
    raw = client.db()
    const hello = await raw.admin().command({ hello: 1 })
    if (!hello.setName && hello.msg !== 'isdbgrid')
      throw new Error('Transaction tests require a replica set')
    createLogger({ level: 'error' })
    for (const ct of [Item, Marker, Hooked, Related]) {
      registerContentType(ct)
      await raw.createCollection(ct.name)
    }
    await raw.createCollection('ContentVersion')
    await raw.createCollection('ManagerUser')
    await raw.collection(Item.name).createIndex({ title: 1 }, { unique: true })
    await raw
      .collection('ContentVersion')
      .createIndex({ contentType: 1, documentId: 1, revision: 1 }, { unique: true })
    db = createMongoDBService(raw, client)
  })
  beforeEach(async () => {
    failHook = false
    for (const name of [
      Item.name,
      Marker.name,
      Hooked.name,
      Related.name,
      'ContentVersion',
      'ManagerUser',
    ]) {
      await raw.collection(name).deleteMany({})
    }
  })
  afterAll(async () => {
    try {
      if (raw?.databaseName.startsWith('cms_test_transactions_')) await raw.dropDatabase()
    } finally {
      await client?.close()
    }
  })

  it('commits writes across content types, reads its writes and hides them until commit', async () => {
    const output = await db.transaction(async (tx) => {
      const item = await tx.create(Item, { _type: Item.name, title: 'created', count: 1 })
      await tx.create(Related, {
        _type: Related.name,
        item: { type: 'existing', contentType: Item.name, _id: item._id },
      })
      expect((await tx.get(Item, item._id)).title).toBe('created')
      expect((await tx.find(Item, { title: 'created' }))?._id).toBe(item._id)
      expect((await tx.list(Item, { filter: {} })).totalItems).toBe(1)
      expect((await tx.getAll(Item)).length).toBe(1)
      expect(await tx.findDependencies(Item, item._id)).toHaveLength(1)
      expect(await tx.versions.list({ contentType: Item.name, documentId: item._id })).toHaveLength(
        1
      )
      expect(await raw.collection(Item.name).countDocuments()).toBe(0)
      return item
    })
    expect((await db.get(Item, output._id)).count).toBe(1)
    expect(await raw.collection(Related.name).countDocuments()).toBe(1)
  })

  it('rolls back creates, updates, deletes, history and pruning together', async () => {
    const item = await db.create(Item, { _type: Item.name, title: 'before', count: 1 })
    await db.update(Item, item._id, { count: 2 })
    const other = await db.create(Item, { _type: Item.name, title: 'other', count: 1 })
    const versions = await db.versions.list({ contentType: Item.name, documentId: item._id })
    const error = new Error('rollback')
    await expect(
      db.transaction(async (tx) => {
        await tx.update(Item, item._id, { count: 3 })
        await tx.create(Item, { _type: Item.name, title: 'temporary', count: 1 })
        await tx.delete(Item, { _id: other._id })
        expect(await tx.find(Item, { _id: other._id })).toBeNull()
        throw error
      })
    ).rejects.toBe(error)
    expect((await db.get(Item, item._id)).count).toBe(2)
    expect(await db.find(Item, { title: 'temporary' })).toBeNull()
    expect(await db.get(Item, other._id)).toBeDefined()
    expect(await db.versions.list({ contentType: Item.name, documentId: item._id })).toEqual(
      versions
    )
    expect(await raw.collection('ContentVersion').countDocuments()).toBe(3)
  })

  it('includes nested hook writes and rolls everything back on hook failure', async () => {
    const saved = await db.transaction((tx) =>
      tx.create(Hooked, { _type: Hooked.name, title: 'ok' })
    )
    expect(await db.find(Marker, { title: saved._id })).not.toBeNull()
    failHook = true
    await expect(
      db.transaction((tx) => tx.create(Hooked, { _type: Hooked.name, title: 'failed' }))
    ).rejects.toThrow('hook failure')
    expect(await raw.collection(Hooked.name).countDocuments()).toBe(1)
    expect(await raw.collection(Marker.name).countDocuments()).toBe(1)
    expect(await raw.collection('ContentVersion').countDocuments()).toBe(1)
  })

  it('uses the same session for upsert, bulk update and clear', async () => {
    const item = await db.create(Item, { _type: Item.name, title: 'existing', count: 1 })
    await db.transaction(async (tx) => {
      await tx.upsert(
        Item,
        { title: 'existing' },
        { _type: Item.name, title: 'existing', count: 2 }
      )
      await tx.upsert(Item, { title: 'new' }, { _type: Item.name, title: 'new', count: 3 })
      expect(await tx.updateMany(Item, {}, { count: 4 })).toEqual({ updatedCount: 2 })
      expect((await tx.get(Item, item._id)).count).toBe(4)
      await tx.clear(Item)
      expect((await tx.getAll(Item)).length).toBe(0)
    })
    expect(await db.getAll(Item)).toEqual([])
  })

  it('rolls version restore back and can commit it on a later attempt', async () => {
    const item = await db.create(Item, { _type: Item.name, title: 'history', count: 1 })
    const [initial] = await db.versions.list({ contentType: Item.name, documentId: item._id })
    await db.update(Item, item._id, { count: 2 })
    await expect(
      db.transaction(async (tx) => {
        const restored = await tx.versions.restore({ versionId: initial!._id })
        expect(restored.restored.count).toBe(1)
        expect((await tx.get(Item, item._id)).count).toBe(1)
        throw new Error('undo restore')
      })
    ).rejects.toThrow('undo restore')
    expect((await db.get(Item, item._id)).count).toBe(2)
    const restored = await db.transaction((tx) => tx.versions.restore({ versionId: initial!._id }))
    expect(restored.restored.count).toBe(1)
    expect((await db.get(Item, item._id)).count).toBe(1)
  })

  it('enriches history with actor data written in the same transaction', async () => {
    await db.transaction(async (tx) => {
      const actor = await tx.create(Actor, { _type: Actor.name, user: 'Transaction actor' })
      const item = await tx.create(
        Item,
        { _type: Item.name, title: 'actor', count: 1 },
        { actorId: actor._id }
      )
      const history = await tx.versions.list({ contentType: Item.name, documentId: item._id })
      expect(history[0]?.actorLabel).toBe('Transaction actor')
      expect((await tx.versions.get(history[0]!._id))?.actorLabel).toBe('Transaction actor')
    })
  })

  it('rejects parallel writes inside hooks, including siblings of nested operations', async () => {
    const Parallel = new ContentType({
      name: 'TransactionParallelHook',
      fields: { title: Fields.string() },
    }).withHooks({
      afterInsert: async ({ context }) => {
        await Promise.all([
          context.db.create(Marker, { _type: Marker.name, title: 'one' }),
          context.db.create(Marker, { _type: Marker.name, title: 'two' }),
        ])
      },
    })
    await raw.collection(Parallel.name).deleteMany({})
    await expect(
      db.transaction((tx) => tx.create(Parallel, { _type: Parallel.name, title: 'parallel' }))
    ).rejects.toMatchObject({ code: 'parallel-operation' })
    expect(await raw.collection(Parallel.name).countDocuments()).toBe(0)
    expect(await db.getAll(Marker)).toEqual([])
  })

  it('marks a caught validation error as rollback-only', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.create(Marker, { _type: Marker.name, title: 'must rollback' })
        await tx
          .create(Item, { _type: Item.name, title: 'invalid' } as never)
          .catch(() => undefined)
      })
    ).rejects.toMatchObject({ _tag: 'DbErrorInvalidData' })
    expect(await db.getAll(Marker)).toEqual([])
  })

  it('rejects root-service escapes, nested transactions and raw operations even if caught', async () => {
    for (const misuse of [
      () => db.create(Marker, { _type: Marker.name, title: 'escape' }),
      () => db.transaction(async () => 1),
      (tx: DBTransaction) => (tx as DBService).backups.list(),
      (tx: DBTransaction) => ((tx as DBService).rawDB as Db).collection('forbidden').findOne({}),
    ]) {
      await expect(
        db.transaction(async (tx) => {
          await tx.create(Marker, { _type: Marker.name, title: 'rollback' })
          try {
            await misuse(tx)
          } catch {
            /* The whole transaction must still abort. */
          }
        })
      ).rejects.toMatchObject({ _tag: 'DbErrorTransaction' })
      expect(await db.getAll(Marker)).toEqual([])
    }
  })

  it('expires transaction handles after commit and rollback', async () => {
    let handle: DBTransaction | undefined
    await db.transaction(async (tx) => {
      handle = tx
    })
    await expect(handle!.getAll(Item)).rejects.toMatchObject({ code: 'closed' })
    await expect(
      db.transaction(async (tx) => {
        handle = tx
        throw new Error('abort')
      })
    ).rejects.toThrow('abort')
    await expect(
      handle!.versions.list({ contentType: Item.name, documentId: 'unused' })
    ).rejects.toMatchObject({ code: 'closed' })
  })

  it('rejects parallel operations and waits for in-flight work before aborting', async () => {
    await expect(
      db.transaction(async (tx) => {
        await Promise.all([
          tx.create(Marker, { _type: Marker.name, title: 'one' }),
          tx.create(Marker, { _type: Marker.name, title: 'two' }),
        ])
      })
    ).rejects.toMatchObject({ code: 'parallel-operation' })
    expect(await db.getAll(Marker)).toEqual([])
  })

  it('rejects unawaited operations without committing them', async () => {
    await expect(
      db.transaction(async (tx) => {
        void tx.create(Marker, { _type: Marker.name, title: 'unawaited' }).catch(() => undefined)
      })
    ).rejects.toMatchObject({ code: 'unawaited-operation' })
    expect(await db.getAll(Marker)).toEqual([])
  })

  it('retries conflicting transactions without losing updates or duplicating history', async () => {
    const item = await db.create(Item, { _type: Item.name, title: 'counter', count: 0 })
    let reads = 0
    let release!: () => void
    const bothRead = new Promise<void>((resolve) => {
      release = resolve
    })
    const increment = () =>
      db.transaction(async (tx) => {
        const current = await tx.get(Item, item._id)
        reads++
        if (reads === 2) release()
        if (reads <= 2) await bothRead
        return tx.update(Item, item._id, { count: current.count + 1 })
      })
    await Promise.all([increment(), increment()])
    expect((await db.get(Item, item._id)).count).toBe(2)
    expect(reads).toBeGreaterThanOrEqual(3)
    expect(await db.versions.list({ contentType: Item.name, documentId: item._id })).toHaveLength(2)
  })
})
