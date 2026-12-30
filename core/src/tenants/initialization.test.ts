import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { MongoClient, ObjectId, type Db } from 'mongodb'
import { mongoTestUri } from '../../test-utils/mongo'
import { ensureRakunInitialized, rakunBootstrap, shutdownRakun } from '../index'
import ContentType from '../lib/ContentType'
import { Fields } from '../lib/fields'
import { UNKNOWN_USER_ID } from '../lib/ownership'
import { createPlatform } from '../platform'

const Article = new ContentType({
  name: 'InitializationArticle',
  fields: { title: Fields.string().required() },
})

describe.skipIf(!process.env.RAKUN_TEST_MONGO_URI)('tenant upgrade and initialization', () => {
  const uri = mongoTestUri(`cms_test_tenant_initialization_${new ObjectId().toHexString()}`)
  let client: MongoClient
  let raw: Db
  const bootstrap = (enabled = false) =>
    rakunBootstrap({
      literals: {},
      contentTypes: [Article],
      tenants: { enabled },
      mongo: { MONGO_URI: uri, ENVIRONMENT: 'test' },
      syncRoutes: false,
      platform: createPlatform({ deployment: 'serverless' }),
      logger: { level: 'fatal' },
    })
  beforeAll(async () => {
    client = await new MongoClient(uri).connect()
    raw = client.db()
  })
  beforeEach(async () => {
    await shutdownRakun()
    for (const { name } of await raw.listCollections().toArray())
      await raw.collection(name).deleteMany({})
  })
  afterAll(async () => {
    await shutdownRakun()
    if (raw?.databaseName.startsWith('cms_test_tenant_initialization_')) await raw.dropDatabase()
    await client?.close()
  })

  it('migrates legacy personal data on startup and preserves it when enabling tenants', async () => {
    const author = new ObjectId(),
      deletedAuthor = new ObjectId()
    await raw.collection('ManagerUser').insertOne({ _id: author, user: 'legacy-author' })
    const primary = new ObjectId(),
      variant = new ObjectId(),
      orphan = new ObjectId()
    const timestamp = new Date('2020-01-01T00:00:00Z')
    await raw.collection(Article.name).insertMany([
      {
        _id: variant,
        title: 'Variant',
        createdBy: deletedAuthor,
        _localeVariantGroupId: primary,
        _localeVariantRole: 'variant',
        _revision: 4,
      },
      {
        _id: primary,
        title: 'Primary',
        createdBy: author,
        _localeVariantGroupId: primary,
        _localeVariantRole: 'primary',
        createdAt: timestamp,
        _revision: 7,
      },
      { _id: orphan, title: 'Orphan', createdBy: deletedAuthor },
    ])
    bootstrap()
    await Promise.all([ensureRakunInitialized(), ensureRakunInitialized()])
    const collection = raw.collection(Article.name)
    expect((await collection.findOne({ _id: primary }))?.owner).toEqual({
      type: 'user',
      id: author,
    })
    expect((await collection.findOne({ _id: variant }))?.owner).toEqual({
      type: 'user',
      id: author,
    })
    expect((await collection.findOne({ _id: variant }))?.createdBy).toEqual(deletedAuthor)
    expect((await collection.findOne({ _id: orphan }))?.owner).toEqual({
      type: 'user',
      id: new ObjectId(UNKNOWN_USER_ID),
    })
    const migrated = await collection.find({}).sort({ _id: 1 }).toArray()
    await shutdownRakun()
    bootstrap(true)
    await ensureRakunInitialized()
    expect(await collection.find({}).sort({ _id: 1 }).toArray()).toEqual(migrated)
    expect((await collection.findOne({ _id: primary }))?.createdAt).toEqual(timestamp)
    expect((await collection.findOne({ _id: primary }))?._revision).toBe(7)
    expect(await collection.countDocuments({ tenantId: { $ne: null } })).toBe(0)
  })

  it('retries failed initialization after resolving a reserved legacy identity collision', async () => {
    await raw
      .collection('ManagerUser')
      .insertOne({ _id: new ObjectId(UNKNOWN_USER_ID), user: 'unrelated' })
    const id = new ObjectId()
    await raw.collection(Article.name).insertOne({ _id: id, title: 'Legacy' })
    bootstrap()
    await expect(ensureRakunInitialized()).rejects.toThrow('Reserved ownership identity')
    expect((await raw.collection(Article.name).findOne({ _id: id }))?.owner).toBeUndefined()
    await raw.collection('ManagerUser').deleteOne({ _id: new ObjectId(UNKNOWN_USER_ID) })
    await ensureRakunInitialized()
    expect((await raw.collection(Article.name).findOne({ _id: id }))?.owner).toEqual({
      type: 'user',
      id: new ObjectId(UNKNOWN_USER_ID),
    })
  })

  it('blocks disabling with tenant content or pending destination transfers and retries after resolution', async () => {
    const tenantId = new ObjectId()
    const id = new ObjectId()
    await raw.collection(Article.name).insertOne({
      _id: id,
      title: 'Tenant draft',
      tenantId,
      owner: { type: 'tenant', id: tenantId },
    })
    bootstrap()
    await expect(ensureRakunInitialized()).rejects.toThrow('CONFLICT')
    await raw.collection(Article.name).deleteOne({ _id: id })
    await raw
      .collection('ContentTransfer')
      .insertOne({ status: 'pending', destinationTenantId: tenantId })
    await expect(ensureRakunInitialized()).rejects.toThrow('CONFLICT')
    await raw.collection('ContentTransfer').updateMany({}, { $set: { status: 'cancelled' } })
    await ensureRakunInitialized()
    expect(
      await raw.collection('ManagerUser').findOne({ _id: new ObjectId(UNKNOWN_USER_ID) })
    ).not.toBeNull()
  })
})
