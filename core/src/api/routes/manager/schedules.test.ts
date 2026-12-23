import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { ObjectId, type Db } from 'mongodb'
import { z } from 'zod'
import { rakunBootstrap, ensureRakunInitialized, shutdownRakun } from '../../../index'
import { createPlatform } from '../../../platform'
import ContentType from '../../../lib/ContentType'
import { Fields } from '../../../lib/fields'
import { getPermissionList } from '../../../lib/Permissions'
import { getMongoService } from '../../../orm'
import type { DBService } from '../../../orm/dbService'
import { getEventService, defineTask } from '../../../events'
import { DOMAIN_EVENTS_COLLECTION, TASK_JOBS_COLLECTION } from '../../../events/mongo'
import { listDomainEventsHandler } from './events'
import { listDomainEventsOutput } from '../../../schemas/manager/domainEvents'
import { CreateBackupTask, PublishContentTask } from '../../../events/builtinTasks'
import {
  Language,
  ManagerRole,
  ManagerUser,
  Page,
  RouteLocaleVariant,
  RouteMap,
} from '../../../internal-content-types'
import { createContent } from '../../../commands'
import { getCollaborationService, getContentCollaborationRoomId } from '../../../collaboration'
import { saveContentCollaborationHandler } from './contentCollaboration'
import { updateHandler } from './update'
import { getPage, NotFoundResponse } from '../web/page'
import type { ManagerUserSchema } from '../../../internal-content-types'
import type { RakunRequestContext } from '../../context'
import { mongoTestUri } from '../../../../test-utils/mongo'
import { createManagerOperationDefinitions } from '../../operations/manager'
import {
  listSchedulesInput,
  saveScheduleInput,
  listSchedulesOutput,
  listJobsOutput,
  changeScheduleInput,
} from '../../../schemas/manager/schedules'
import {
  listSchedulesHandler,
  saveScheduleHandler,
  changeScheduleHandler,
  listJobsHandler,
  changeJobHandler,
} from './schedules'

const Article = new ContentType({
  name: 'ManagerScheduledArticle',
  documentVisibility: true,
  fields: { title: Fields.string() },
})
const Custom = defineTask({
  type: 'manager.schedule.custom',
  version: 1,
  schema: z.object({ secret: z.string() }),
  run: async () => ({ safe: true }),
})
const range = { from: '2027-03-01T00:00:00Z', to: '2027-04-01T00:00:00Z' }
const at = new Date('2027-03-28T01:30:00Z')

describe('manager schedule contracts', () => {
  it('registers independent scheduling and job permissions', () => {
    expect(getPermissionList()).toEqual(
      expect.arrayContaining([
        'system.schedules.read',
        'system.schedules.manage',
        'system.jobs.read',
        'system.jobs.manage',
      ])
    )
  })
  it('rejects ambiguous triggers, unbounded ranges and missing edit revisions', () => {
    expect(
      changeScheduleInput.safeParse({
        id: 'existing',
        revision: 1,
        action: 'delete',
        at: at.toISOString(),
      }).success
    ).toBe(false)
    expect(
      listSchedulesInput.safeParse({ from: '2027-01-01T00:00:00Z', to: '2028-01-01T00:00:00Z' })
        .success
    ).toBe(false)
    expect(
      saveScheduleInput.safeParse({
        action: 'backup',
        trigger: { at: at.toISOString(), cron: '* * * * *' },
      }).success
    ).toBe(false)
    expect(
      saveScheduleInput.safeParse({
        id: 'existing',
        action: 'backup',
        trigger: { at: at.toISOString() },
      }).success
    ).toBe(false)
  })
})

describe.skipIf(!process.env.RAKUN_TEST_MONGO_URI)(
  'manager schedules and jobs (replica set)',
  () => {
    let db: DBService
    let raw: Db
    let userId: string
    let documentId: string
    let admin: RakunRequestContext
    const uri = mongoTestUri(
      `cms_test_manager_schedules_${crypto.randomUUID().replaceAll('-', '')}`
    )
    const context = (
      permissions: string[],
      id = userId,
      name = 'Operator'
    ): RakunRequestContext => {
      const user = { _id: id, user: 'operator', role: { name, permissions } } as ManagerUserSchema
      return { user, getUser: () => user }
    }
    beforeAll(async () => {
      rakunBootstrap({
        literals: {},
        contentTypes: [Article],
        routes: [
          {
            key: 'pages',
            contentType: Page.name,
            field: 'slug',
            hasPage: true,
            dynamic: false,
            defaultBasePath: 'pages',
          },
        ],
        mongo: { MONGO_URI: uri, ENVIRONMENT: 'test' },
        logger: { level: 'fatal' },
        platform: createPlatform({ deployment: 'serverless' }),
        eventSystem: { enabled: true, timezone: 'Europe/Madrid', tasks: [Custom] },
      })
      await ensureRakunInitialized()
      db = await getMongoService()
      raw = db.rawDB as Db
    })
    beforeEach(async () => {
      for (const collection of await raw.collections()) await collection.deleteMany({})
      userId = new ObjectId().toString()
      const roleId = new ObjectId()
      await raw
        .collection(ManagerRole.name)
        .insertOne({ _id: roleId, _type: ManagerRole.name, name: 'admin', permissions: [] })
      await raw.collection(ManagerUser.name).insertOne({
        _id: new ObjectId(userId),
        _type: ManagerUser.name,
        user: 'operator',
        email: 'operator@test.local',
        role: { _id: roleId, type: 'existing', contentType: ManagerRole.name },
      })
      admin = context([], userId, 'admin')
      const document = await db.create(
        Article,
        { _type: Article.name, title: 'Scheduled', _visibility: 'draft', createdBy: userId },
        { actorId: userId }
      )
      documentId = document._id
    })
    afterAll(async () => {
      try {
        if (raw?.databaseName.startsWith('cms_test_manager_schedules_')) await raw.dropDatabase()
      } finally {
        await shutdownRakun()
      }
    })
    const create = (ctx = admin) =>
      saveScheduleHandler({
        ctx,
        input: {
          action: 'publish',
          target: { contentType: Article.name, documentId },
          trigger: { at: at.toISOString() },
        },
      })
    const list = (ctx = admin) => listSchedulesHandler({ ctx, input: range })
    const resource = () => ({ type: Article.name, id: documentId })

    it.each(['draft', 'published', 'hidden'] as const)(
      'saving an old collaborative snapshot preserves live visibility %s',
      async (visibility) => {
        await getCollaborationService().sync({
          roomId: getContentCollaborationRoomId(Article.name, documentId),
          initialSnapshot: { title: 'Local edits', _visibility: 'published' },
        })
        await db.update(Article, documentId, { _visibility: visibility })
        await saveContentCollaborationHandler({
          ctx: admin,
          input: { contentType: Article.name, documentId },
        })
        expect(await db.get(Article, documentId)).toMatchObject({
          title: 'Local edits', _visibility: visibility,
        })
      }
    )

    it('saves and publishes collaboratively in one command', async () => {
      await getCollaborationService().sync({
        roomId: getContentCollaborationRoomId(Article.name, documentId),
        initialSnapshot: { title: 'Ready to publish', _visibility: 'draft' },
      })
      await saveContentCollaborationHandler({
        ctx: admin,
        input: { contentType: Article.name, documentId, publish: {} },
      })
      expect(await db.get(Article, documentId)).toMatchObject({
        title: 'Ready to publish', _visibility: 'published',
      })
    })

    it('rolls back edits when publication fails', async () => {
      await expect(updateHandler({
        ctx: admin,
        input: {
          contentType: Article.name, id: documentId,
          data: { title: 'Should not be saved' },
          publish: { routeKey: 'missing' },
        },
      })).rejects.toMatchObject({ appError: { key: 'VALIDATION' } })
      expect(await db.get(Article, documentId)).toMatchObject({
        title: 'Scheduled', _visibility: 'draft',
      })
    })

    it('requires schedule confirmation for saving and publishing, without changing dates', async () => {
      const { ids: [scheduleId] } = await create()
      await getCollaborationService().sync({
        roomId: getContentCollaborationRoomId(Article.name, documentId),
        initialSnapshot: { title: 'Confirmed edits' },
      })
      const input = { contentType: Article.name, documentId, publish: {} }
      await expect(saveContentCollaborationHandler({ ctx: admin, input }))
        .rejects.toMatchObject({
          appError: { key: 'CONFLICT', cause: { key: 'SCHEDULE_CONFIRMATION_REQUIRED' } },
        })
      expect((await db.get(Article, documentId)).title).toBe('Scheduled')
      await saveContentCollaborationHandler({
        ctx: admin, input: { ...input, scheduleDecision: 'keep' },
      })
      expect(await db.get(Article, documentId)).toMatchObject({
        title: 'Confirmed edits', _visibility: 'published',
      })
      expect(await getEventService().schedules.get(scheduleId)).toMatchObject({
        state: 'active', trigger: { at },
      })
    })

    it('requires specific permissions on every read and mutation', async () => {
      const ctx = context([`content.${Article.name}.updateAny`, `content.${Article.name}.readAny`])
      await expect(create(ctx)).rejects.toMatchObject({ appError: { key: 'FORBIDDEN' } })
      await expect(list(ctx)).rejects.toMatchObject({ appError: { key: 'FORBIDDEN' } })
      await expect(listJobsHandler({ ctx, input: {} })).rejects.toMatchObject({
        appError: { key: 'FORBIDDEN' },
      })
      await expect(
        changeScheduleHandler({ ctx, input: { id: 'missing', revision: 1, action: 'cancel' } })
      ).rejects.toMatchObject({ appError: { key: 'FORBIDDEN' } })
      await expect(
        changeJobHandler({ ctx, input: { id: 'missing', action: 'retry' } })
      ).rejects.toMatchObject({ appError: { key: 'FORBIDDEN' } })
    })
    it('requires resource permission in addition to schedule management', async () => {
      await expect(create(context(['system.schedules.manage']))).rejects.toMatchObject({
        appError: { key: 'FORBIDDEN' },
      })
      await create(context(['system.schedules.manage', `content.${Article.name}.own`]))
      await expect(
        create(
          context(
            ['system.schedules.manage', `content.${Article.name}.own`],
            new ObjectId().toString()
          )
        )
      ).rejects.toMatchObject({ appError: { key: 'FORBIDDEN' } })
    })
    it('filters inaccessible resources and preserves own-content access', async () => {
      await create()
      expect((await list(context(['system.schedules.read']))).items).toHaveLength(0)
      const own = await list(context(['system.schedules.read', `content.${Article.name}.own`]))
      expect(own.items).toHaveLength(1)
      expect(own.occurrences).toHaveLength(1)
      expect(listSchedulesOutput.safeParse(own).success).toBe(true)
    })
    it('creates, edits and fences stale revisions, with safe target output', async () => {
      const {
        ids: [id],
      } = await create()
      const original = (await getEventService().schedules.get(id))!
      expect(original.actor?.id).toBe(userId)
      await saveScheduleHandler({
        ctx: admin,
        input: {
          id,
          revision: 1,
          action: 'publish',
          target: { contentType: Article.name, documentId },
          trigger: {
            cron: '30 2 * * *',
            startAt: '2027-03-28T00:00:00Z',
            endAt: '2027-03-30T00:00:00Z',
          },
        },
      })
      const page = await list()
      expect(page.items[0].revision).toBe(2)
      expect(page.occurrences.map((item) => item.scheduledAt)).toEqual([
        '2027-03-28T01:30:00.000Z',
        '2027-03-29T00:30:00.000Z',
      ])
      await expect(
        changeScheduleHandler({ ctx: admin, input: { id, revision: 1, action: 'cancel' } })
      ).rejects.toMatchObject({ appError: { key: 'CONFLICT' } })
    })
    it.each([false, true])(
      'unpublishes Page through the manager API with missing assignments: %s',
      async (missingAssignments) => {
        await db.create(Language, {
          _type: Language.name,
          code: 'en',
          name: 'English',
          default: true,
        })
        const page = (await createContent({
          ctx: admin,
          input: {
            contentType: Page.name,
            data: {
              _type: Page.name,
              title: { _tag: 'Translatable', en: 'API withdrawal' },
              slug: { _tag: 'Translatable', en: 'api-withdrawal' },
              _visibility: 'published',
            },
          },
        })) as { _id: string }
        const route = await db.find(RouteMap, { contentTypeId: page._id })
        expect(route).not.toBeNull()
        if (missingAssignments) await db.delete(RouteLocaleVariant, { documentId: page._id })
        const operations = createManagerOperationDefinitions()
        const {
          ids: [id],
        } = await operations['manager.schedules.save'].resolve({
          ctx: admin,
          input: saveScheduleInput.parse({
            action: 'withdraw',
            target: {
              contentType: Page.name,
              documentId: page._id,
              routeKey: 'pages',
              languageCodes: ['en'],
              withdrawalScope: 'document',
            },
            trigger: { at: new Date(Date.now() - 1000).toISOString() },
          }),
        })
        expect((await getEventService().schedules.get(id))?.input).toHaveProperty(
          'withdrawalScope',
          'document'
        )
        for (let attempt = 0; attempt < 10; attempt++)
          if (!(await getEventService().processPending({ limit: 200 })).processed) break
        const jobs = await db.events.listJobs({ scheduleId: id })
        expect(jobs[0]).toMatchObject({
          state: 'completed',
          input: { withdrawalScope: 'document' },
          result: { withdrawn: true },
        })
        expect((await db.get(Page, page._id))._visibility).toBe('draft')
        expect(await db.find(RouteMap, { contentTypeId: page._id })).toBeNull()
        expect(await getPage({ path: route!.path })).toEqual(NotFoundResponse)
      }
    )
    it('preserves document withdrawal scope on API edits and both linked-window definitions', async () => {
      await db.update(Article, documentId, { _visibility: 'published' })
      const target = {
        contentType: Article.name,
        documentId,
        languageCodes: ['en'],
        withdrawalScope: 'document' as const,
      }
      const operations = createManagerOperationDefinitions()
      const save = operations['manager.schedules.save'].resolve
      const {
        ids: [id],
      } = await save({
        ctx: admin,
        input: { action: 'withdraw', target, trigger: { at: at.toISOString() } },
      })
      await save({
        ctx: admin,
        input: { id, revision: 1, action: 'withdraw', target, trigger: { at: at.toISOString() } },
      })
      expect((await getEventService().schedules.get(id))?.input).toHaveProperty(
        'withdrawalScope',
        'document'
      )
      const pair = await save({
        ctx: admin,
        input: {
          action: 'publish',
          target,
          trigger: { at: at.toISOString() },
          withdrawAt: new Date(at.getTime() + 60_000).toISOString(),
        },
      })
      expect(pair.ids).toHaveLength(2)
      for (const pairId of pair.ids)
        expect((await getEventService().schedules.get(pairId))?.input).toHaveProperty(
          'withdrawalScope',
          'document'
        )
    })
    it('pauses and resumes custom recurrences without exposing their input', async () => {
      const schedule = await getEventService().schedules.create(
        Custom,
        { secret: 'private-input' },
        { trigger: { cron: '0 9 * * *', startAt: new Date(range.from) }, resource: resource() }
      )
      const page = await list()
      expect(page.items[0].editable).toBe(false)
      expect(JSON.stringify(page)).not.toContain('private-input')
      await changeScheduleHandler({
        ctx: admin,
        input: { id: schedule.id, revision: 1, action: 'pause' },
      })
      expect((await list()).items[0].state).toBe('paused')
      expect((await list()).occurrences.length).toBeGreaterThan(0)
      await changeScheduleHandler({
        ctx: admin,
        input: { id: schedule.id, revision: 2, action: 'resume' },
      })
      expect((await list()).occurrences.length).toBeGreaterThan(0)
    })
    it('keeps completed schedule definitions on the calendar without including subscription jobs', async () => {
      const scheduledAt = new Date(Date.now() - 60_000)
      const schedule = await getEventService().schedules.create(
        Custom,
        { secret: 'private' },
        { trigger: { at: scheduledAt } }
      )
      await getEventService().processPending({ limit: 200 })
      const input = {
        from: new Date(Date.now() - 86_400_000).toISOString(),
        to: new Date(Date.now() + 86_400_000).toISOString(),
      }
      const page = await listSchedulesHandler({ ctx: admin, input })
      expect(page.items[0].state).toBe('completed')
      expect(page.occurrences).toEqual([
        {
          id: `schedule:${schedule.id}:${scheduledAt.getTime()}`,
          scheduleId: schedule.id,
          scheduledAt: scheduledAt.toISOString(),
        },
      ])
    })
    it('lists only authorized domain event metadata with stable pagination across equal timestamps', async () => {
      const occurredAt = new Date('2027-03-01T10:00:00Z')
      await raw.collection(DOMAIN_EVENTS_COLLECTION).insertMany(
        Array.from({ length: 52 }, (_, index) => ({
          _id: `event-${String(index).padStart(3, '0')}`,
          id: `event-${String(index).padStart(3, '0')}`,
          type: 'content.changed',
          version: 1,
          occurredAt,
          resource: { type: Article.name, id: documentId },
          correlationId: 'event-test',
          data: { privateValue: 'never-expose' },
        }))
      )
      await expect(listDomainEventsHandler({ ctx: context([]), input: {} })).rejects.toMatchObject({
        statusCode: 403,
      })
      const first = await listDomainEventsHandler({
        ctx: admin,
        input: { correlationId: 'event-test' },
      })
      expect(first.items).toHaveLength(50)
      expect(first.items[0].id).toBe('event-051')
      expect(listDomainEventsOutput.safeParse(first).success).toBe(true)
      expect(JSON.stringify(first)).not.toContain('never-expose')
      expect(first.items[0]).not.toHaveProperty('data')
      const second = await listDomainEventsHandler({
        ctx: admin,
        input: { cursor: first.nextCursor },
      })
      expect(second.items.map((event) => event.id)).toEqual(['event-001', 'event-000'])
      const forbidden = await listDomainEventsHandler({
        ctx: context(['system.eventLog.read']),
        input: {},
      })
      expect(forbidden.items).toHaveLength(0)
      expect(forbidden.nextCursor).toBeDefined()
      expect(
        (await listDomainEventsHandler({ ctx: admin, input: { type: 'different.event' } })).items
      ).toHaveLength(0)
    })
    it('filters executions by event and correlation without exposing private task input', async () => {
      const job = await getEventService().enqueue(
        Custom,
        { secret: 'delivery-secret' },
        { resource: resource(), correlationId: 'trace-one' }
      )
      await getEventService().enqueue(
        Custom,
        { secret: 'other' },
        { resource: resource(), correlationId: 'trace-two' }
      )
      await raw
        .collection(TASK_JOBS_COLLECTION)
        .updateOne({ _id: job.id }, { $set: { eventId: 'domain-one' } })
      const result = await listJobsHandler({
        ctx: admin,
        input: { eventId: 'domain-one', correlationId: 'trace-one' },
      })
      expect(result.items.map((item) => item.id)).toEqual([job.id])
      expect(JSON.stringify(result)).not.toContain('delivery-secret')
      expect(
        (
          await listJobsHandler({
            ctx: admin,
            input: { eventId: 'domain-one', correlationId: 'trace-two' },
          })
        ).items
      ).toHaveLength(0)
    })
    it('creates linked windows with shared audit identity and disallows independent edits', async () => {
      const result = await saveScheduleHandler({
        ctx: admin,
        input: {
          action: 'publish',
          target: { contentType: Article.name, documentId },
          trigger: { at: at.toISOString() },
          withdrawAt: '2027-03-29T00:00:00Z',
        },
      })
      expect(result.ids).toHaveLength(2)
      const page = await list()
      expect(page.items.every((item) => !item.editable)).toBe(true)
      expect(new Set(page.items.map((item) => item.correlationId)).size).toBe(1)
      expect(JSON.stringify(page)).not.toContain('publicationJobId')
      await expect(
        saveScheduleHandler({
          ctx: admin,
          input: {
            id: result.ids[0],
            revision: 1,
            action: 'publish',
            target: { contentType: Article.name, documentId },
            trigger: { at: at.toISOString() },
          },
        })
      ).rejects.toMatchObject({ appError: { key: 'CONFLICT' } })
    })
    it('requires backup permission and marks scheduled backups as persistent', async () => {
      await expect(
        saveScheduleHandler({
          ctx: context(['system.schedules.manage']),
          input: { action: 'backup', trigger: { at: at.toISOString() } },
        })
      ).rejects.toMatchObject({ appError: { key: 'FORBIDDEN' } })
      const saved = await saveScheduleHandler({
        ctx: admin,
        input: { action: 'backup', trigger: { cron: '0 3 * * *' } },
      })
      expect((await getEventService().schedules.get(saved.ids[0]))?.persistent).toBe(true)
      expect((await list(context(['system.schedules.read']))).items).toHaveLength(0)
    })
    it('reports forecast truncation and paginates schedule definitions', async () => {
      await getEventService().schedules.create(
        Custom,
        { secret: '' },
        { trigger: { cron: '* * * * *', startAt: new Date(range.from) } }
      )
      expect((await list()).forecastTruncated).toBe(true)
      for (let index = 0; index < 50; index++)
        await getEventService().schedules.create(Custom, { secret: '' }, { trigger: { at } })
      const page = await list()
      expect(page.items).toHaveLength(50)
      const next = await listSchedulesHandler({
        ctx: admin,
        input: { ...range, afterId: page.nextCursor },
      })
      expect(next.items).toHaveLength(1)
      expect(page.items.some((item) => item.id === next.items[0].id)).toBe(false)
    })
    it('paginates equal-time jobs without duplicates and omits private execution data', async () => {
      for (let index = 0; index < 52; index++)
        await getEventService().enqueue(
          Custom,
          { secret: 'private-job-input' },
          { at, resource: resource() }
        )
      const page = await listJobsHandler({ ctx: admin, input: { ...range, type: Custom.type } })
      expect(page.items).toHaveLength(50)
      const next = await listJobsHandler({
        ctx: admin,
        input: { ...range, type: Custom.type, cursor: page.nextCursor },
      })
      expect(next.items).toHaveLength(2)
      expect(new Set([...page.items, ...next.items].map((item) => item.id)).size).toBe(52)
      expect(JSON.stringify(page)).not.toContain('private-job-input')
      expect(listJobsOutput.safeParse(page).success).toBe(true)
      expect(
        (await listJobsHandler({ ctx: context(['system.jobs.read']), input: range })).items
      ).toHaveLength(0)
    })
    it('retains attempts and identities on retries and refuses to cancel running work', async () => {
      const job = await getEventService().enqueue(Custom, { secret: '' }, { resource: resource() })
      await raw.collection('_rakun_task_jobs').updateOne(
        { _id: job.id },
        {
          $set: {
            state: 'failed',
            attempts: [
              {
                number: 1,
                startedAt: new Date(),
                finishedAt: new Date(),
                outcome: 'failed',
                code: 'safe.failure',
              },
            ],
          },
        }
      )
      await changeJobHandler({ ctx: admin, input: { id: job.id, action: 'retry' } })
      expect((await db.events.getJob(job.id))?.attempts).toHaveLength(1)
      await changeJobHandler({ ctx: admin, input: { id: job.id, action: 'cancel' } })
      expect((await db.events.getJob(job.id))?.state).toBe('cancelled')
      await raw
        .collection('_rakun_task_jobs')
        .updateOne({ _id: job.id }, { $set: { state: 'running' } })
      await expect(
        changeJobHandler({ ctx: admin, input: { id: job.id, action: 'cancel' } })
      ).rejects.toMatchObject({ appError: { key: 'CONFLICT' } })
    })
    it('retains a materialized timezone and shows delayed skipped outcomes', async () => {
      const schedule = await getEventService().schedules.create(
        PublishContentTask,
        { contentType: Article.name, documentId },
        {
          trigger: { at: new Date(Date.now() - 60_000) },
          timing: { mode: 'window', durationMs: 1 },
          actor: { type: 'manager-user', id: userId },
        }
      )
      await getEventService().processPending({ limit: 50 })
      const page = await listJobsHandler({ ctx: admin, input: { scheduleId: schedule.id } })
      expect(page.items[0]).toMatchObject({
        state: 'skipped',
        timezone: 'Europe/Madrid',
        errorCode: 'window.expired',
      })
      expect(page.items[0].delayMs).toBeGreaterThan(50_000)
    })
    it('records safe mutation and API error audit events through the operation registry', async () => {
      const operations = createManagerOperationDefinitions()
      const saved = await operations['manager.schedules.save'].resolve({
        ctx: admin,
        input: {
          action: 'backup',
          trigger: { at: at.toISOString() },
          contentTypes: [Article.name],
        },
      })
      await operations['manager.schedules.save'].onSuccess?.({ ctx: admin, result: saved })
      await operations['manager.events.list'].resolve({ ctx: admin, input: {} })
      await expect(
        operations['manager.events.list'].resolve({ ctx: context([]), input: {} })
      ).rejects.toMatchObject({ statusCode: 403 })
      await expect(
        operations['manager.jobs.change'].resolve({
          ctx: context([]),
          input: { id: 'missing', action: 'retry' },
        })
      ).rejects.toMatchObject({ appError: { key: 'FORBIDDEN' } })
      const logs = await raw.collection('RakunEventLog').find({}).toArray()
      expect(logs.some((event) => event.type === 'manager.schedules.save.succeeded')).toBe(true)
      expect(logs.some((event) => event.type === 'api.operation.failed')).toBe(true)
      expect(
        logs.some(
          (event) =>
            event.type === 'api.operation.failed' && event.data?.operation === 'manager.events.list'
        )
      ).toBe(true)
      expect(logs.some((event) => event.type === 'manager.events.list.succeeded')).toBe(false)
      expect(saved.ids).toHaveLength(1)
    })
    it('does not retry occurrences invalidated by a later schedule revision', async () => {
      const schedule = await getEventService().schedules.create(
        CreateBackupTask,
        {},
        { trigger: { at: new Date(Date.now() - 1000) } }
      )
      await getEventService().processPending({ limit: 10 })
      const job = (await db.events.listJobs({ scheduleId: schedule.id }))[0]
      await raw
        .collection('_rakun_task_jobs')
        .updateOne({ _id: job.id }, { $set: { state: 'failed' } })
      await getEventService().schedules.cancel(schedule.id, schedule.revision)
      await expect(
        changeJobHandler({ ctx: admin, input: { id: job.id, action: 'retry' } })
      ).rejects.toMatchObject({ appError: { key: 'CONFLICT' } })
    })
    it('rejects invalid timezone and cron as safe application errors', async () => {
      await expect(
        saveScheduleHandler({
          ctx: admin,
          input: { action: 'backup', timezone: 'Invalid/Zone', trigger: { cron: 'invalid' } },
        })
      ).rejects.toMatchObject({ appError: { key: 'VALIDATION', cause: { errors: [] } } })
    })
    it('preserves schedules across manual visibility transitions without content edits', async () => {
      await create()
      const operation = createManagerOperationDefinitions()['manager.contentVersions.promote']
      await operation.resolve({ ctx: admin, input: { contentType: Article.name, documentId } })
      expect((await db.get(Article, documentId))._visibility).toBe('published')
      expect((await list()).items[0].state).toBe('active')
    })
    it('edits independent execution windows without mistaking them for linked withdrawals', async () => {
      const {
        ids: [id],
      } = await saveScheduleHandler({
        ctx: admin,
        input: {
          action: 'publish',
          target: { contentType: Article.name, documentId },
          trigger: { at: at.toISOString() },
          timing: { mode: 'window', durationMs: 60_000 },
        },
      })
      expect((await list()).items[0].editable).toBe(true)
      await saveScheduleHandler({
        ctx: admin,
        input: {
          id,
          revision: 1,
          action: 'publish',
          target: { contentType: Article.name, documentId },
          trigger: { at: at.toISOString() },
          timing: { mode: 'window', durationMs: 120_000 },
        },
      })
      expect((await getEventService().schedules.get(id))?.timing).toEqual({
        mode: 'window',
        durationMs: 120_000,
      })
    })
    it('does not replace server-configured custom tasks through the integrated form API', async () => {
      const custom = await getEventService().schedules.create(
        Custom,
        { secret: '' },
        { trigger: { at } }
      )
      await expect(
        saveScheduleHandler({
          ctx: admin,
          input: {
            id: custom.id,
            revision: 1,
            action: 'backup',
            trigger: { at: at.toISOString() },
          },
        })
      ).rejects.toMatchObject({ appError: { key: 'FEATURE_UNSUPPORTED' } })
    })
    it('deletes only cancelled definitions, hides their dates and retains execution history and audit', async () => {
      const schedule = await getEventService().schedules.create(
        Custom,
        { secret: 'private-input' },
        {
          trigger: { at: new Date(Date.now() - 1000) },
          resource: resource(),
        }
      )
      await expect(
        changeScheduleHandler({
          ctx: admin,
          input: { id: schedule.id, revision: 1, action: 'delete' },
        })
      ).rejects.toMatchObject({ appError: { key: 'CONFLICT' } })
      await getEventService().processPending({ limit: 200 })
      await changeScheduleHandler({
        ctx: admin,
        input: { id: schedule.id, revision: 1, action: 'cancel' },
      })
      for (const ctx of [context([]), context(['system.schedules.manage'])])
        await expect(
          changeScheduleHandler({ ctx, input: { id: schedule.id, revision: 2, action: 'delete' } })
        ).rejects.toMatchObject({ appError: { key: 'FORBIDDEN' } })
      await expect(
        changeScheduleHandler({
          ctx: admin,
          input: { id: schedule.id, revision: 1, action: 'delete' },
        })
      ).rejects.toMatchObject({ appError: { key: 'CONFLICT' } })
      const operation = createManagerOperationDefinitions()['manager.schedules.change']
      const result = await operation.resolve({
        ctx: admin,
        input: { id: schedule.id, revision: 2, action: 'delete' },
      })
      await operation.onSuccess?.({ ctx: admin, result })
      expect(await list()).toMatchObject({ items: [], occurrences: [] })
      expect(
        (await listJobsHandler({ ctx: admin, input: { scheduleId: schedule.id } })).items[0].state
      ).toBe('completed')
      await getEventService().processPending({ limit: 200 })
      const logs = await raw
        .collection('RakunEventLog')
        .find({ type: { $in: ['schedule.deleted', 'manager.schedules.change.succeeded'] } })
        .toArray()
      expect(logs.map((event) => event.type)).toEqual(
        expect.arrayContaining(['schedule.deleted', 'manager.schedules.change.succeeded'])
      )
      expect(JSON.stringify(logs)).not.toContain('private-input')
      await expect(
        changeScheduleHandler({
          ctx: admin,
          input: { id: schedule.id, revision: 3, action: 'reactivate', at: at.toISOString() },
        })
      ).rejects.toMatchObject({ appError: { key: 'NOT_FOUND' } })
    })
    it('reactivates custom definitions with revision and permission checks, keeping their input private', async () => {
      const schedule = await getEventService().schedules.create(
        Custom,
        { secret: 'private-input' },
        { trigger: { at }, resource: resource() }
      )
      await expect(
        changeScheduleHandler({
          ctx: admin,
          input: { id: schedule.id, revision: 1, action: 'reactivate' },
        })
      ).rejects.toMatchObject({ appError: { key: 'CONFLICT' } })
      await changeScheduleHandler({
        ctx: admin,
        input: { id: schedule.id, revision: 1, action: 'cancel' },
      })
      for (const ctx of [context([]), context(['system.schedules.manage'])])
        await expect(
          changeScheduleHandler({
            ctx,
            input: { id: schedule.id, revision: 2, action: 'reactivate' },
          })
        ).rejects.toMatchObject({ appError: { key: 'FORBIDDEN' } })
      await expect(
        changeScheduleHandler({
          ctx: admin,
          input: {
            id: schedule.id,
            revision: 2,
            action: 'reactivate',
            at: new Date(Date.now() - 1000).toISOString(),
          },
        })
      ).rejects.toMatchObject({ appError: { key: 'VALIDATION' } })
      await changeScheduleHandler({
        ctx: admin,
        input: { id: schedule.id, revision: 2, action: 'reactivate' },
      })
      expect((await list()).items[0]).toMatchObject({
        id: schedule.id,
        revision: 3,
        state: 'active',
        reactivatable: true,
      })
      expect(JSON.stringify(await list())).not.toContain('private-input')
      expect((await getEventService().schedules.get(schedule.id))?.actor).toEqual({
        type: 'manager-user',
        id: userId,
      })
    })
    it('refreshes independent withdrawal guards when reactivated and still withdraws the whole document', async () => {
      await db.update(Article, documentId, { _visibility: 'published' })
      const {
        ids: [id],
      } = await saveScheduleHandler({
        ctx: admin,
        input: {
          action: 'withdraw',
          target: { contentType: Article.name, documentId, withdrawalScope: 'document' },
          trigger: { at: at.toISOString() },
        },
      })
      const original = (await getEventService().schedules.get(id))!
      await changeScheduleHandler({ ctx: admin, input: { id, revision: 1, action: 'cancel' } })
      await db.update(Article, documentId, { title: 'Updated publication' })
      await expect(
        changeScheduleHandler({ ctx: admin, input: { id, revision: 1, action: 'reactivate' } })
      ).rejects.toMatchObject({ appError: { key: 'CONFLICT' } })
      const nextAt = new Date(Date.now() + 500)
      await changeScheduleHandler({
        ctx: admin,
        input: { id, revision: 2, action: 'reactivate', at: nextAt.toISOString() },
      })
      const reactivated = (await getEventService().schedules.get(id))!
      expect(reactivated.input).toHaveProperty('withdrawalScope', 'document')
      expect((reactivated.input as Record<string, unknown>).revision).not.toEqual(
        (original.input as Record<string, unknown>).revision
      )
      await Bun.sleep(550)
      for (let attempt = 0; attempt < 10; attempt++)
        if (!(await getEventService().processPending({ limit: 200 })).processed) break
      expect((await db.events.listJobs({ scheduleId: id }))[0]).toMatchObject({
        state: 'completed',
        result: { withdrawn: true },
      })
      expect((await db.get(Article, documentId))._visibility).toBe('draft')
    })
    it('keeps linked windows protected after their cancelled partner is deleted', async () => {
      const pair = await saveScheduleHandler({
        ctx: admin,
        input: {
          action: 'publish',
          target: { contentType: Article.name, documentId },
          trigger: { at: at.toISOString() },
          withdrawAt: new Date(at.getTime() + 60_000).toISOString(),
        },
      })
      for (const id of pair.ids)
        await changeScheduleHandler({ ctx: admin, input: { id, revision: 1, action: 'cancel' } })
      expect((await list()).items.every((item) => !item.reactivatable)).toBe(true)
      await changeScheduleHandler({
        ctx: admin,
        input: { id: pair.ids[1], revision: 2, action: 'delete' },
      })
      expect((await list()).items[0].reactivatable).toBe(false)
      await expect(
        changeScheduleHandler({
          ctx: admin,
          input: { id: pair.ids[0], revision: 2, action: 'reactivate' },
        })
      ).rejects.toMatchObject({ appError: { key: 'FEATURE_UNSUPPORTED' } })
    })
    it('captures independent withdrawal identity when creating and replacing schedules', async () => {
      await db.update(Article, documentId, { _visibility: 'published' })
      const {
        ids: [id],
      } = await saveScheduleHandler({
        ctx: admin,
        input: {
          action: 'withdraw',
          target: { contentType: Article.name, documentId },
          trigger: { at: at.toISOString() },
        },
      })
      const first = (await getEventService().schedules.get(id))!
      expect(first.input).toHaveProperty('revision')
      await saveScheduleHandler({
        ctx: admin,
        input: {
          id,
          revision: 1,
          action: 'withdraw',
          target: { contentType: Article.name, documentId },
          trigger: { at: '2027-03-29T01:30:00Z' },
        },
      })
      expect((await getEventService().schedules.get(id))?.revision).toBe(2)
      const page = await list()
      expect(page.items[0].target).toEqual({ contentType: Article.name, documentId })
      expect(page.items[0]).not.toHaveProperty('input')
    })
  }
)
