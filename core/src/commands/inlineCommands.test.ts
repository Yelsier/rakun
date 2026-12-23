import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { ObjectId, type Db } from 'mongodb'
import { createPlatform, managerNotificationsRealtimeTopic } from '../platform'
import { rakunBootstrap, ensureRakunInitialized, shutdownRakun } from '../index'
import { getMongoService } from '../orm'
import type { DBService } from '../orm/dbService'
import ContentType from '../lib/ContentType'
import { Fields } from '../lib/fields'
import {
  Language,
  ManagerNotification,
  ManagerRole,
  ManagerUser,
  Media,
  Redirect,
  RouteMap,
} from '../internal-content-types'
import type { ManagerUserSchema } from '../internal-content-types/ManagerUser'
import type { RakunRequestContext } from '../api/context'
import { createManagerOperationDefinitions } from '../api/operations/manager'
import { getEventService, InlineDeliveryError } from '../events'
import { DOMAIN_EVENTS_COLLECTION, TASK_JOBS_COLLECTION } from '../events/mongo'
import { EVENT_LOG_COLLECTION } from '../eventLog/mongo'
import {
  createContent,
  updateContent,
  createComment,
  runDomainCommand,
  deleteContent,
} from './index'
import { observeOperation } from './lifecycle'
import { commitMediaReplacement } from '../api/routes/manager/media/replaceMedia'
import { mongoTestUri } from '../../test-utils/mongo'

const Article = new ContentType({
  name: 'InlineArticle',
  documentVisibility: true,
  fields: { title: Fields.string().required(), slug: Fields.string().required() },
})

describe.skipIf(!process.env.RAKUN_TEST_MONGO_URI).each([undefined, false])(
  'inline commands (eventSystem.enabled = %s)',
  (enabled) => {
    let db: DBService
    let raw: Db
    let ctx: RakunRequestContext
    let recipientId: string
    const requests: string[] = []
    const removed: string[] = []
    const topics: string[] = []
    let failRevalidation = false
    let failCleanup = false
    const originalFetch = globalThis.fetch
    beforeAll(async () => {
      rakunBootstrap({
        literals: {},
        contentTypes: [Article],
        routes: [
          {
            key: 'articles',
            contentType: Article.name,
            field: 'slug',
            hasPage: true,
            dynamic: false,
            defaultBasePath: 'articles',
          },
        ],
        mongo: {
          MONGO_URI: mongoTestUri(`cms_test_inline_${crypto.randomUUID().split('-').join('')}`),
          ENVIRONMENT: 'test',
        },
        logger: { level: 'fatal' },
        platform: createPlatform({
          deployment: 'serverless',
          realtime: {
            metadata: { transport: 'polling', intervalMs: 1000 },
            subscribe: () => () => {},
            publish: (topic) => {
              topics.push(topic)
            },
          },
        }),
        media: {
          adapter: {
            createPresignedPut: async ({ key }) => ({ key, url: '/upload' }),
            putObject: async () => {},
            headObject: async () => ({ size: 2 }),
            createPresignedGet: async () => ({
              url: 'https://storage.test/signed',
              expiresAt: new Date(),
            }),
            publicUrl: () => null,
            deleteObject: async ({ key }) => {
              if (failCleanup) throw new Error('private cleanup credentials')
              expect(await db.find(Media, { key })).toBeNull()
              removed.push(key)
            },
          },
        },
        revalidate: { url: 'https://web.test/revalidate', token: 'private-token' },
        ...(enabled === undefined ? {} : { eventSystem: { enabled } }),
      })
      await ensureRakunInitialized()
      db = await getMongoService()
      raw = db.rawDB as Db
      globalThis.fetch = (async (_url, init) => {
        requests.push(JSON.parse(String(init?.body)).path)
        return new Response('', { status: failRevalidation ? 503 : 200 })
      }) as typeof fetch
    })
    beforeEach(async () => {
      for (const collection of await raw.collections()) await collection.deleteMany({})
      requests.length = removed.length = topics.length = 0
      failRevalidation = failCleanup = false
      const roleId = new ObjectId()
      await raw
        .collection(ManagerRole.name)
        .insertOne({ _id: roleId, _type: ManagerRole.name, name: 'admin', permissions: [] })
      const user = async (name: string) => {
        const id = new ObjectId()
        await raw.collection(ManagerUser.name).insertOne({
          _id: id,
          _type: ManagerUser.name,
          user: name,
          name,
          email: `${name}@example.test`,
          role: { _id: roleId, contentType: ManagerRole.name, type: 'existing' },
        })
        return {
          _id: id.toString(),
          _type: ManagerUser.name,
          user: name,
          name,
          email: `${name}@example.test`,
          twoFactorEnabled: false,
          role: { _id: roleId.toString(), _type: ManagerRole.name, name: 'admin', permissions: [] },
        } as ManagerUserSchema
      }
      const author = await user('author')
      recipientId = (await user('recipient'))._id
      ctx = { user: author, getUser: () => author }
      await db.create(Language, {
        _type: Language.name,
        code: 'en',
        name: 'English',
        default: true,
      })
    })
    afterAll(async () => {
      globalThis.fetch = originalFetch
      try {
        if (raw?.databaseName.startsWith('cms_test_inline_')) await raw.dropDatabase()
      } finally {
        await shutdownRakun()
      }
    })
    const create = (slug: string) =>
      createContent({
        ctx,
        input: {
          contentType: Article.name,
          data: { _type: Article.name, title: slug, slug, _visibility: 'published' },
        },
      }) as Promise<{ _id: string }>
    const expectNoDurableWork = async () => {
      expect(await raw.collection(DOMAIN_EVENTS_COLLECTION).countDocuments()).toBe(0)
      expect(await raw.collection(TASK_JOBS_COLLECTION).countDocuments()).toBe(0)
    }

    it('uses the same route subscribers and waits for revalidation before returning', async () => {
      expect(getEventService().mode).toBe('inline')
      const article = await create('before')
      expect(requests).toEqual(['/articles/before/'])
      await updateContent({
        ctx,
        input: { contentType: Article.name, id: article._id, data: { slug: 'after' } },
      })
      expect(await db.find(RouteMap, { contentTypeId: article._id })).toMatchObject({
        path: '/articles/after/',
      })
      expect(await db.find(Redirect, { sourcePath: '/articles/before/' })).toMatchObject({
        destinationPath: '/articles/after/',
      })
      expect(requests).toContain('/articles/after/')
      await expectNoDurableWork()
    })

    it('groups commands, bulk writes and notification delivery in one inline cascade', async () => {
      await runDomainCommand(ctx, async (db) => {
        const article = await create('grouped')
        await db.updateMany(Article, { _id: article._id }, { slug: 'bulk' })
        await createComment({
          ctx,
          input: {
            contentType: Article.name,
            documentId: article._id,
            text: 'ping',
            mentions: [recipientId],
          },
        })
        expect(requests).toEqual([])
        expect(await db.getAll(ManagerNotification)).toEqual([])
      })
      expect(requests).toEqual(['/articles/bulk/'])
      expect(await db.getAll(ManagerNotification)).toHaveLength(1)
      expect(topics).toContain(managerNotificationsRealtimeTopic())
      await expectNoDurableWork()
    })

    it('cleans storage only after deleting the media record', async () => {
      const media = await db.create(Media, {
        _type: Media.name,
        name: 'test',
        originalName: 'file.jpg',
        key: 'private/delete.jpg',
        access: 'private',
        mime: 'image/jpeg',
        size: 2,
        uploadedAt: new Date(),
        status: 'uploaded',
      })
      await deleteContent({ ctx, input: { contentType: Media.name, id: media._id } })
      expect(removed).toEqual(['private/delete.jpg'])
      expect(await db.find(Media, { _id: media._id })).toBeNull()
      await expectNoDurableWork()
    })

    it('keeps persisted replacement storage if an inline cleanup reaction fails', async () => {
      const media = await db.create(Media, {
        _type: Media.name,
        name: 'test',
        originalName: 'file.jpg',
        key: 'private/old.jpg',
        access: 'private',
        mime: 'image/jpeg',
        size: 2,
        uploadedAt: new Date(),
        status: 'uploaded',
      })
      failCleanup = true
      await expect(
        commitMediaReplacement({
          existingStorage: media,
          newStorage: { key: 'private/new.jpg', access: 'private' },
          update: () =>
            runDomainCommand(ctx, (db) => db.update(Media, media._id, { key: 'private/new.jpg' })),
        })
      ).rejects.toBeInstanceOf(InlineDeliveryError)
      expect((await db.get(Media, media._id)).key).toBe('private/new.jpg')
      expect(removed).toEqual([])
      const logs = await raw.collection(EVENT_LOG_COLLECTION).find({}).toArray()
      expect(logs.some((log) => log.type === 'task.failed')).toBe(true)
      expect(JSON.stringify(logs)).not.toContain('private cleanup credentials')
    })

    it('propagates reaction failures through API audit without pretending to roll back writes', async () => {
      failRevalidation = true
      const api = createManagerOperationDefinitions()
      await expect(
        api['manager.create'].resolve({
          ctx,
          input: {
            contentType: Article.name,
            data: { _type: Article.name, title: 'saved', slug: 'saved', _visibility: 'published' },
          },
        })
      ).rejects.toBeInstanceOf(InlineDeliveryError)
      expect(await db.getAll(Article)).toHaveLength(1)
      const logs = await raw.collection(EVENT_LOG_COLLECTION).find({}).toArray()
      const failure = logs.find((log) => log.type === 'api.operation.failed')
      expect(failure).toBeDefined()
      expect(logs.find((log) => log.type === 'task.failed')?.correlationId).toBe(
        failure?.correlationId
      )
      expect(JSON.stringify(logs)).not.toContain('private-token')
      await expectNoDurableWork()
    })

    it('uses subscriptions for lifecycle audit without durable persistence', async () => {
      await observeOperation('security.inline', async () => 'private-result')
      const logs = await raw
        .collection(EVENT_LOG_COLLECTION)
        .find({ type: /^security.inline/ })
        .toArray()
      expect(logs.map((log) => log.type)).toEqual([
        'security.inline.attempted',
        'security.inline.succeeded',
      ])
      expect(JSON.stringify(logs)).not.toContain('private-result')
      await expectNoDurableWork()
    })
  }
)
