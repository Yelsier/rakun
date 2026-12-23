import { afterAll, beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test'
import * as Y from 'yjs'
import { createIndexes } from '../orm/createIndexes'
import { syncContentCollaborationHandler } from '../api/routes/manager/contentCollaboration'
import { createPlatform, managerNotificationsRealtimeTopic } from '../platform'
import { ObjectId, type Db } from 'mongodb'
import { rakunBootstrap, ensureRakunInitialized, shutdownRakun } from '../index'
import { getMongoService } from '../orm'
import type { DBService } from '../orm/dbService'
import ContentType from '../lib/ContentType'
import { Fields } from '../lib/fields'
import {
  BackupDocument,
  ContentReview,
  ContentReviewPolicy,
  ContentTemplate,
  RouteLayoutModule,
  Language,
  ManagerNotification,
  ManagerRole,
  ManagerUser,
  Media,
  Page,
  Redirect,
  RouteMap,
  RouteLocaleVariant,
  RouteSettings,
} from '../internal-content-types'
import type { ManagerUserSchema } from '../internal-content-types/ManagerUser'
import type { RakunRequestContext } from '../api/context'
import { createManagerOperationDefinitions } from '../api/operations/manager'
import { getEventService } from '../events'
import { DOMAIN_EVENTS_COLLECTION, TASK_JOBS_COLLECTION } from '../events/mongo'
import { EVENT_LOG_COLLECTION } from '../eventLog/mongo'
import {
  createContent,
  updateContent,
  deleteContent,
  runDomainCommand,
  createComment,
  requestContentReview,
  restoreContentVersion,
  createContentVersion,
  promoteContentVersion,
  decideContentReview,
  assignContentLocales,
  unassignContentLocales,
  setDefaultContentLanguage,
  updateContentTemplate,
  setContentLayoutOverride,
  regenerateContentRoutes,
} from './index'
import { observeOperation } from './lifecycle'
import { mongoTestUri } from '../../test-utils/mongo'
import { getPage, NotFoundResponse } from '../api/routes/web/page'
import { computeSlugPathChanges } from '../api/utils/redirects/slugPathChanges'
import type { StorageAdapter } from '../media'

const Article = new ContentType({
  name: 'CommandArticle',
  documentVisibility: true,
  versioning: true,
  fields: { title: Fields.string().required(), slug: Fields.string().required() },
})

const Templated = new ContentType({
  name: 'CommandTemplate',
  fields: { title: Fields.string() },
  iterator: [],
}).enableTemplate()

// No module mocks: exercise the real command, transaction, routing and worker paths.
describe.skipIf(!process.env.RAKUN_TEST_MONGO_URI)('built-in domain commands (replica set)', () => {
  let db: DBService
  let raw: Db
  let ctx: RakunRequestContext
  let reviewerCtx: RakunRequestContext
  let userId: string
  let reviewerId: string
  const requests: string[] = []
  const removed: string[] = []
  let failRevalidation = false
  let failCleanup = false
  const topics: string[] = []
  const originalFetch = globalThis.fetch
  const uri = mongoTestUri(`cms_test_commands_${crypto.randomUUID().replaceAll('-', '')}`)
  const storage: StorageAdapter = {
    createPresignedPut: async ({ key }) => ({ key, url: '/upload' }),
    putObject: async () => {},
    headObject: async () => ({ size: 2 }),
    createPresignedGet: async () => ({ url: 'https://storage.test/signed', expiresAt: new Date() }),
    publicUrl: () => null,
    deleteObject: async ({ key }) => {
      if (failCleanup) throw new Error('private storage credentials')
      removed.push(key)
    },
  }
  beforeAll(async () => {
    rakunBootstrap({
      literals: {},
      contentTypes: [Article, Templated],
      routes: [
        {
          key: 'pages',
          contentType: Page.name,
          field: 'slug',
          hasPage: true,
          dynamic: false,
          defaultBasePath: '',
        },
        {
          key: 'articles',
          contentType: Article.name,
          field: 'slug',
          hasPage: true,
          dynamic: false,
          defaultBasePath: 'articles',
          layout: [{ type: 'module', key: 'hero', contentType: Article.name }, { type: 'content' }],
        },
      ],
      mongo: { MONGO_URI: uri, ENVIRONMENT: 'test' },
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
      media: { adapter: storage },
      revalidate: { url: 'https://web.test/revalidate', token: 'private-token' },
      eventSystem: { enabled: true },
    })
    await ensureRakunInitialized()
    db = await getMongoService()
    raw = db.rawDB as Db
    globalThis.fetch = mock(async (_url, init) => {
      requests.push(JSON.parse(String(init?.body)).path)
      return new Response('', { status: failRevalidation ? 503 : 200 })
    }) as typeof fetch
  })
  beforeEach(async () => {
    for (const collection of await raw.collections()) await collection.deleteMany({})
    topics.length = 0
    requests.length = 0
    removed.length = 0
    failCleanup = false
    failRevalidation = false
    const role = { _id: new ObjectId().toString(), name: 'admin', permissions: [] }
    await raw.collection(ManagerRole.name).insertOne({
      _id: new ObjectId(role._id),
      _type: ManagerRole.name,
      name: 'admin',
      permissions: [],
    })
    const user = async (name: string) => {
      const id = new ObjectId()
      await raw.collection(ManagerUser.name).insertOne({
        _id: id,
        _type: ManagerUser.name,
        user: name,
        name,
        email: `${name}@example.test`,
        role: { _id: new ObjectId(role._id), contentType: ManagerRole.name, type: 'existing' },
      })
      return {
        _id: id.toString(),
        user: name,
        name,
        role: { _id: role._id, name: 'admin', permissions: [] },
      } as ManagerUserSchema
    }
    const author = await user('author')
    const reviewer = await user('reviewer')
    userId = author._id
    reviewerId = reviewer._id
    ctx = { user: author, getUser: () => author }
    reviewerCtx = { user: reviewer, getUser: () => reviewer }
    await db.create(Language, { _type: Language.name, code: 'en', name: 'English', default: true })
  })
  afterAll(async () => {
    globalThis.fetch = originalFetch
    try {
      if (raw?.databaseName.startsWith('cms_test_commands_')) await raw.dropDatabase()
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
  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      if ((await getEventService().processPending({ limit: 200, budgetMs: 20000 })).processed === 0)
        break
    }
  }
  const count = (name: string) => raw.collection(name).countDocuments()
  const createPage = (slug: string) =>
    createContent({
      ctx,
      input: {
        contentType: Page.name,
        data: {
          _type: Page.name,
          title: { _tag: 'Translatable', en: slug },
          slug: { _tag: 'Translatable', en: slug },
          _visibility: 'published',
        },
      },
    }) as Promise<{ _id: string }>

  it('commits content, assignments, routes and pending deliveries before any external effect', async () => {
    const article = await create('first')
    expect(await db.find(RouteMap, { contentTypeId: article._id })).toMatchObject({
      path: '/articles/first/',
    })
    expect(await count(RouteLocaleVariant.name)).toBe(1)
    expect(requests).toEqual([])
    expect(await count(DOMAIN_EVENTS_COLLECTION)).toBeGreaterThan(0)
    await flush()
    expect(requests).toContain('/articles/first/')
  })

  it('prepares slug redirects before commit and keeps old and new URLs for durable revalidation', async () => {
    const article = await create('old')
    await updateContent({
      ctx,
      input: { contentType: Article.name, id: article._id, data: { slug: 'new' } },
    })
    expect(await db.find(Redirect, { sourcePath: '/articles/old/' })).toMatchObject({
      destinationPath: '/articles/new/',
      enabled: true,
    })
    expect(requests).toEqual([])
    await flush()
    expect(requests).toContain('/articles/old/')
    expect(requests).toContain('/articles/new/')
  })

  it('hides a page without redirecting its public slug to the identifier route', async () => {
    const page = await createPage('contact')
    expect((await getPage({ path: '/contact' })).info?._id).toBe(page._id)
    expect(
      await computeSlugPathChanges({
        contentType: Page.name,
        documentId: page._id,
        data: { _visibility: 'hidden' },
      })
    ).toEqual([])

    await updateContent({
      ctx,
      input: { contentType: Page.name, id: page._id, data: { _visibility: 'hidden' } },
    })

    expect(await count(Redirect.name)).toBe(0)
    expect(await getPage({ path: '/contact' })).toEqual(NotFoundResponse)
    expect((await getPage({ path: `/${page._id}/` })).info?._id).toBe(page._id)
    await flush()
    expect(requests).toContain('/contact/')
    expect(requests).toContain(`/${page._id}/`)

    await raw.collection(RouteMap.name).updateOne(
      { path: `/${page._id}/` },
      { $set: { path: '/contact/' } }
    )
    expect(await getPage({ path: '/contact/' })).toEqual(NotFoundResponse)
  })

  it('returns not found at every locale root when the configured home page is hidden', async () => {
    const page = await createPage('home')
    await db.create(Language, {
      _type: Language.name,
      code: 'es',
      name: 'Spanish',
      default: false,
    })
    await assignContentLocales({
      ctx,
      input: { contentType: Page.name, documentId: page._id, languageCodes: ['es'] },
    })
    await runDomainCommand(ctx, async (db) => {
      await db.upsert(
        RouteSettings,
        { key: 'default' },
        {
          _type: RouteSettings.name,
          key: 'default',
          homePage: { _id: page._id, contentType: Page.name, type: 'existing' },
        }
      )
    })
    expect((await getPage({ path: '/' })).info?._id).toBe(page._id)
    expect((await getPage({ path: '/es/' })).info?._id).toBe(page._id)
    const redirectsBeforeHiding = await db.getAll(Redirect)

    await updateContent({
      ctx,
      input: { contentType: Page.name, id: page._id, data: { _visibility: 'hidden' } },
    })

    expect(await db.getAll(Redirect)).toEqual(redirectsBeforeHiding)
    expect(await getPage({ path: '/' })).toEqual(NotFoundResponse)
    expect(await getPage({ path: '/es/' })).toEqual(NotFoundResponse)
    expect((await getPage({ path: `/${page._id}/` })).info?._id).toBe(page._id)
    expect((await getPage({ path: `/es/${page._id}/` })).info?._id).toBe(page._id)
    await flush()
    expect(requests).toContain('/')
    expect(requests).toContain('/es/')

    // Simulate maps persisted before hidden home pages stopped using locale roots.
    await raw.collection(RouteMap.name).updateOne(
      { path: `/${page._id}/` },
      { $set: { path: '/' } }
    )
    await raw.collection(RouteMap.name).updateOne(
      { path: `/es/${page._id}/` },
      { $set: { path: '/es/' } }
    )
    expect(await getPage({ path: '/' })).toEqual(NotFoundResponse)
    expect(await getPage({ path: '/es/' })).toEqual(NotFoundResponse)
  })

  it('rolls back URL conflicts, events and jobs while recording API errors outside the transaction', async () => {
    const a = await create('a')
    await create('b')
    const events = await count(DOMAIN_EVENTS_COLLECTION)
    const jobs = await count(TASK_JOBS_COLLECTION)
    const operation = createManagerOperationDefinitions()['manager.update']
    await expect(
      operation.resolve({
        ctx,
        input: { contentType: Article.name, id: a._id, data: { slug: 'b' } },
      })
    ).rejects.toBeDefined()
    expect((await db.get(Article, a._id)).slug).toBe('a')
    expect(await count(DOMAIN_EVENTS_COLLECTION)).toBe(events)
    expect(await count(TASK_JOBS_COLLECTION)).toBe(jobs)
    const error = await raw
      .collection(EVENT_LOG_COLLECTION)
      .findOne({ type: 'api.operation.failed' })
    expect(error?.correlationId).toBeString()
    expect(JSON.stringify(error)).not.toContain('private-token')
  })

  it('covers bulk writes and deletion using the same domain transaction', async () => {
    const a = await create('bulk-a')
    await create('bulk-b')
    await runDomainCommand(ctx, async (db) => {
      await db.updateMany(Article, {}, { _visibility: 'draft' })
    })
    expect(await count(RouteMap.name)).toBe(0)
    const event = await raw
      .collection(DOMAIN_EVENTS_COLLECTION)
      .findOne({ type: 'content.changed', 'data.changes.operation': 'withdrawn' })
    expect(event?.data.changes).toHaveLength(2)
    await deleteContent({ ctx, input: { contentType: Article.name, id: a._id } })
    expect(await db.find(Article, { _id: a._id })).toBeNull()
    await flush()
    expect(requests).toContain('/articles/bulk-a/')
  })

  it('rebuilds routes when restoring a saved historical revision', async () => {
    const article = await create('historic')
    await updateContent({
      ctx,
      input: { contentType: Article.name, id: article._id, data: { slug: 'current' } },
    })
    const versions = await db.versions.list({ contentType: Article.name, documentId: article._id })
    const original = versions.find((version) => version.revision === 1)!
    await restoreContentVersion({ ctx, input: { versionId: original._id } })
    expect(await db.find(RouteMap, { contentTypeId: article._id })).toMatchObject({
      path: '/articles/historic/',
    })
  })

  it('deduplicates replayed notifications and preserves their read state', async () => {
    const article = await create('comments')
    await createComment({
      ctx,
      input: {
        contentType: Article.name,
        documentId: article._id,
        text: 'review this',
        mentions: [reviewerId],
      },
    })
    expect(await count(ManagerNotification.name)).toBe(0)
    await flush()
    const notification = (await db.getAll(ManagerNotification))[0]
    expect(notification.kind).toBe('comment_mention')
    await db.update(ManagerNotification, notification._id, { read: true })
    await raw.collection(TASK_JOBS_COLLECTION).updateMany(
      { subscriberId: 'rakun.comments.created.deliver' },
      {
        $set: { state: 'pending', availableAt: new Date() },
        $unset: { owner: '', leaseUntil: '' },
      }
    )
    await flush()
    expect(await count(ManagerNotification.name)).toBe(1)
    expect((await db.get(ManagerNotification, notification._id)).read).toBe(true)
  })

  it('captures review recipients when the comment is committed', async () => {
    const article = await create('review')
    const result = await requestContentReview({
      ctx,
      input: { contentType: Article.name, documentId: article._id, reviewerIds: [reviewerId] },
    })
    await createComment({
      ctx: reviewerCtx,
      input: { contentType: Article.name, documentId: article._id, text: 'feedback', mentions: [] },
    })
    await db.update(ContentReview, result.review._id, {
      author: { type: 'existing', _id: reviewerId, contentType: ManagerUser.name },
    })
    await flush()
    const feedback = await db.find(ManagerNotification, { kind: 'review_feedback' })
    expect(feedback?.user._id).toBe(userId)
  })

  it('keeps notification delivery independent from failed revalidation', async () => {
    const article = await create('independent')
    await createComment({
      ctx,
      input: {
        contentType: Article.name,
        documentId: article._id,
        text: 'mention',
        mentions: [reviewerId],
      },
    })
    failRevalidation = true
    await flush()
    expect(await count(ManagerNotification.name)).toBe(1)
    const pending = await db.events.listJobs({
      type: 'subscription:rakun.routes.revalidate',
      states: ['pending'],
    })
    expect(pending.length).toBeGreaterThan(0)
    expect(pending[0].attempts[0].code).not.toContain('private-token')
  })

  it('deletes media records before private storage and recovers failed cleanup', async () => {
    const media = await db.create(Media, {
      _type: Media.name,
      name: 'private',
      originalName: 'file.jpg',
      key: 'private/old.jpg',
      access: 'private',
      mime: 'image/jpeg',
      size: 2,
      uploadedAt: new Date(),
      status: 'uploaded',
    })
    await deleteContent({ ctx, input: { contentType: Media.name, id: media._id } })
    expect(await db.find(Media, { _id: media._id })).toBeNull()
    expect(removed).toEqual([])
    failCleanup = true
    await flush()
    const [job] = await db.events.listJobs({
      type: 'subscription:rakun.media.cleanup',
      states: ['pending'],
    })
    expect(job).toBeDefined()
    failCleanup = false
    await raw
      .collection(TASK_JOBS_COLLECTION)
      .updateOne({ id: job.id }, { $set: { availableAt: new Date() } })
    await flush()
    expect(removed).toEqual(['private/old.jpg'])
    const audit = await raw.collection(EVENT_LOG_COLLECTION).find({}).toArray()
    expect(JSON.stringify(audit)).not.toContain('private/old.jpg')
    expect(JSON.stringify(audit)).not.toContain('private storage credentials')
  })

  it('emits safe lifecycle facts for successful and failed operations', async () => {
    await observeOperation('security.test', async () => 'credential-value')
    await expect(
      observeOperation('security.test', async () => {
        throw new Error('credential-secret')
      })
    ).rejects.toThrow()
    await flush()
    const logs = await raw
      .collection(EVENT_LOG_COLLECTION)
      .find({ type: /^security.test/ })
      .toArray()
    expect(logs.map((entry) => entry.type).sort()).toEqual([
      'security.test.attempted',
      'security.test.attempted',
      'security.test.failed',
      'security.test.succeeded',
    ])
    expect(JSON.stringify(logs)).not.toContain('credential-')
  })
  it('keeps new locale assignments and their returned public URLs consistent', async () => {
    const article = await create('locales')
    const spanish = await db.create(Language, {
      _type: Language.name,
      code: 'es',
      name: 'Spanish',
      default: false,
    })
    const assigned = await assignContentLocales({
      ctx,
      input: { contentType: Article.name, documentId: article._id, languageCodes: ['es'] },
    })
    expect(
      assigned.assignments.find((assignment) => assignment.languageId === spanish._id)?.path
    ).toBe('/es/articles/locales/')
    await unassignContentLocales({
      ctx,
      input: { contentType: Article.name, documentId: article._id, languageCodes: ['en'] },
    })
    expect((await db.getAll(RouteMap)).map((route) => route.path)).toEqual([
      '/es/articles/locales/',
    ])
  })

  it('requires current review approval before publishing and prepares the promoted routes', async () => {
    const article = await create('published')
    const draft = await createContentVersion({
      ctx,
      input: {
        contentType: Article.name,
        documentId: article._id,
        name: 'next',
        data: { slug: 'promoted' },
      },
    })
    const documentId = String(draft.document._id)
    const roleId = String(ctx.getUser().role._id)
    await db.create(ContentReviewPolicy, {
      _type: ContentReviewPolicy.name,
      role: { type: 'existing', _id: roleId, contentType: ManagerRole.name },
      contentTypes: [Article.name],
      reviewerRoles: [{ type: 'existing', _id: roleId, contentType: ManagerRole.name }],
      requiredApprovals: 1,
    })
    const input = {
      contentType: Article.name,
      documentId,
      routeKey: 'articles',
      languageCodes: ['en'],
    }
    await expect(promoteContentVersion({ ctx, input })).rejects.toBeDefined()
    expect((await db.get(Article, documentId))._visibility).toBe('draft')
    const review = await requestContentReview({
      ctx,
      input: { contentType: Article.name, documentId, reviewerIds: [reviewerId] },
    })
    await decideContentReview({
      ctx: reviewerCtx,
      input: { reviewId: review.review._id, decision: 'approve' },
    })
    await promoteContentVersion({ ctx, input })
    expect(await db.find(RouteMap, { contentTypeId: documentId })).toMatchObject({
      path: '/articles/promoted/',
    })
  })

  it('restores a deleted document and prepares its primary locale assignments', async () => {
    const article = await create('deleted-history')
    const [version] = await db.versions.list({ contentType: Article.name, documentId: article._id })
    await deleteContent({ ctx, input: { contentType: Article.name, id: article._id } })
    await restoreContentVersion({ ctx, input: { versionId: version._id } })
    expect(await db.find(RouteMap, { contentTypeId: article._id })).toMatchObject({
      path: '/articles/deleted-history/',
    })
    const input = { contentType: Article.name, documentId: article._id }
    const room = await syncContentCollaborationHandler({ ctx, input })
    await flush()
    const refreshed = await syncContentCollaborationHandler({ ctx, input })
    expect(refreshed.update).toBe(room.update)
  })

  it('retains old storage keys across replacement and discards all cleanup on rollback', async () => {
    const media = await db.create(Media, {
      _type: Media.name,
      name: 'replace',
      originalName: 'file.jpg',
      key: 'private/before.jpg',
      access: 'private',
      mime: 'image/jpeg',
      size: 2,
      uploadedAt: new Date(),
      status: 'uploaded',
    })
    await expect(
      runDomainCommand(ctx, async (db) => {
        await db.update(Media, media._id, { key: 'private/uncommitted.jpg' })
        throw new Error('rollback')
      })
    ).rejects.toThrow('rollback')
    expect(await count(DOMAIN_EVENTS_COLLECTION)).toBe(0)
    await runDomainCommand(ctx, (db) => db.update(Media, media._id, { key: 'private/after.jpg' }))
    expect(removed).toEqual([])
    await flush()
    expect(removed).toEqual(['private/before.jpg'])
    expect((await db.get(Media, media._id)).key).toBe('private/after.jpg')
  })

  it('migrates legacy notification identity without changing IDs or read state', async () => {
    const id = new ObjectId()
    const commentId = new ObjectId().toString()
    await raw
      .collection(ManagerNotification.name)
      .insertOne({ _id: id, user: { _id: new ObjectId(reviewerId) }, commentId, read: true })
    await createIndexes(raw)
    const migrated = await raw.collection(ManagerNotification.name).findOne({ _id: id })
    expect(migrated).toMatchObject({
      sourceEventId: `legacy:${commentId}`,
      kind: 'comment_mention',
      read: true,
    })
    expect(migrated?._id.toString()).toBe(id.toString())
    await createIndexes(raw)
    expect(await count(ManagerNotification.name)).toBe(1)
  })

  it('publishes inbox invalidation through a committed notification event', async () => {
    const article = await create('inbox')
    await createComment({
      ctx,
      input: {
        contentType: Article.name,
        documentId: article._id,
        text: 'ping',
        mentions: [reviewerId],
      },
    })
    expect(topics).not.toContain(managerNotificationsRealtimeTopic())
    await flush()
    expect(topics).toContain(managerNotificationsRealtimeTopic())
    expect(
      await raw
        .collection(DOMAIN_EVENTS_COLLECTION)
        .countDocuments({ type: 'manager.notifications.changed' })
    ).toBe(1)
  })

  it('leaves unsaved Yjs changes outside content events, routes and revalidation', async () => {
    const article = await create('saved-snapshot')
    const events = await count(DOMAIN_EVENTS_COLLECTION)
    const jobs = await count(TASK_JOBS_COLLECTION)
    const initial = await syncContentCollaborationHandler({
      ctx,
      input: { contentType: Article.name, documentId: article._id },
    })
    const document = new Y.Doc()
    Y.applyUpdate(document, Buffer.from(initial.update, 'base64'))
    document.getMap('content').set('slug', 'unsaved')
    await syncContentCollaborationHandler({
      ctx,
      input: {
        contentType: Article.name,
        documentId: article._id,
        update: Buffer.from(Y.encodeStateAsUpdate(document)).toString('base64'),
      },
    })
    document.destroy()
    expect(await count(DOMAIN_EVENTS_COLLECTION)).toBe(events)
    expect(await count(TASK_JOBS_COLLECTION)).toBe(jobs)
    expect((await db.get(Article, article._id)).slug).toBe('saved-snapshot')
    expect(requests).toEqual([])
  })

  it('correlates automatic mutation audit with the domain event', async () => {
    const operation = createManagerOperationDefinitions()['manager.create']
    const result = await operation.resolve({
      ctx,
      input: {
        contentType: Article.name,
        data: { _type: Article.name, title: 'api', slug: 'api', _visibility: 'published' },
      },
    })
    await operation.onSuccess?.({ ctx, result })
    const event = await raw
      .collection(DOMAIN_EVENTS_COLLECTION)
      .findOne({ type: 'content.changed' })
    const audit = await raw
      .collection(EVENT_LOG_COLLECTION)
      .findOne({ type: 'manager.create.succeeded' })
    expect(audit?.correlationId).toBe(event?.correlationId)
  })
  it('switches the default language atomically without redirecting a currently live URL', async () => {
    await db.create(Language, { _type: Language.name, code: 'es', name: 'Spanish', default: false })
    const article = await create('default-language')
    await setDefaultContentLanguage({ ctx, input: { language: 'es' } })
    const routes = await db.list(RouteMap, {
      filter: { contentTypeId: article._id },
      options: { limit: 'all' },
    })
    expect(routes.items.map((route) => route.path).sort()).toEqual([
      '/articles/default-language/',
      '/en/articles/default-language/',
    ])
    expect(
      (await db.list(Language, { filter: { default: true }, options: { limit: 'all' } })).items.map(
        (language) => language.code
      )
    ).toEqual(['es'])
    expect(await db.find(Redirect, { sourcePath: '/articles/default-language/' })).toBeNull()
    expect(requests).toEqual([])
  })

  it('saves templates with portable optimistic revision checks inside the event transaction', async () => {
    const first = await updateContentTemplate({
      ctx,
      input: { contentType: Templated.name, modules: [] },
    })
    expect(first.revision).toBe(1)
    const second = await updateContentTemplate({
      ctx,
      input: { contentType: Templated.name, modules: [], revision: 1 },
    })
    expect(second.revision).toBe(2)
    await expect(
      updateContentTemplate({
        ctx,
        input: { contentType: Templated.name, modules: [], revision: 1 },
      })
    ).rejects.toBeDefined()
    expect((await db.find(ContentTemplate, { contentType: Templated.name }))?.revision).toBe(2)
    expect(
      await raw.collection(DOMAIN_EVENTS_COLLECTION).countDocuments({ type: 'content.changed' })
    ).toBe(2)
  })

  it('prepares layout overrides and manual route regeneration through the command pipeline', async () => {
    const article = await create('layout')
    const module = await db.find(RouteLayoutModule, { key: 'hero' })
    const result = await setContentLayoutOverride({
      ctx,
      input: {
        contentType: Article.name,
        contentTypeId: article._id,
        routeId: module!.routeId,
        key: 'hero',
        moduleId: article._id,
      },
    })
    expect(result.override?.moduleId).toBe(article._id)
    await regenerateContentRoutes({ ctx })
    expect(requests).toEqual([])
    await flush()
    expect(requests).toContain('/articles/layout/')
  })
  it('observes backup/restore phases and normalizes legacy notification snapshots', async () => {
    const article = await create('backup')
    await createComment({
      ctx,
      input: {
        contentType: Article.name,
        documentId: article._id,
        text: 'backup mention',
        mentions: [reviewerId],
      },
    })
    await flush()
    const original = (await db.getAll(ManagerNotification))[0]
    await db.update(ManagerNotification, original._id, { read: true })
    const backup = await db.backups.create({
      contentTypes: [ManagerNotification.name],
      actorId: userId,
    })
    await raw.collection(BackupDocument.name).updateMany(
      { backupId: backup._id },
      {
        $unset: { 'document.sourceEventId': '', 'document.kind': '' },
      }
    )
    await db.backups.restore({ backupId: backup._id, actorId: userId })
    const restored = await db.get(ManagerNotification, original._id)
    expect(restored).toMatchObject({
      read: true,
      sourceEventId: `legacy:${original.commentId}`,
      kind: 'comment_mention',
    })
    await flush()
    for (const type of [
      'backups.create.attempted',
      'backups.create.succeeded',
      'backups.restore.attempted',
      'backups.restore.succeeded',
    ]) {
      expect(await raw.collection(EVENT_LOG_COLLECTION).countDocuments({ type })).toBeGreaterThan(0)
    }
  })
})
