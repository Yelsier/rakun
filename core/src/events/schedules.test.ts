import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { ObjectId, type Db } from 'mongodb'
import { z } from 'zod'
import { nextScheduleInstant } from './schedules'
import { defineTask } from './definitions'
import { createEventService } from './service'
import { getEventService } from './index'
import {
  PublishContentTask,
  WithdrawContentTask,
  CreateBackupTask,
  schedulePublicationWindow,
  scheduleContentWithdrawal,
} from './builtinTasks'
import { SCHEDULES_COLLECTION, TASK_JOBS_COLLECTION } from './mongo'
import { rakunBootstrap, ensureRakunInitialized, shutdownRakun } from '../index'
import { createPlatform } from '../platform'
import ContentType from '../lib/ContentType'
import { Fields } from '../lib/fields'
import { getMongoService } from '../orm'
import type { DBService } from '../orm/dbService'
import type { RakunRequestContext } from '../api/context'
import type { ManagerUserSchema } from '../internal-content-types/ManagerUser'
import {
  Language,
  ManagerRole,
  ManagerUser,
  RouteLocaleVariant,
  RouteMap,
  BackupDocument,
  ContentReviewPolicy,
  Page,
} from '../internal-content-types'
import { getPage, NotFoundResponse } from '../api/routes/web/page'
import {
  createContent,
  updateContent,
  createContentVersion,
  promoteContentVersion,
  assignContentLocales,
} from '../commands'
import { mongoTestUri } from '../../test-utils/mongo'

describe('schedule calendar calculations', () => {
  it('keeps one-off instants independent of timezone', () => {
    const at = new Date('2027-01-01T10:00:00+02:00')
    expect(
      nextScheduleInstant({ at }, 'Europe/Madrid', new Date('2027-01-01'))?.toISOString()
    ).toBe('2027-01-01T08:00:00.000Z')
    expect(nextScheduleInstant({ at }, 'UTC', at)).toBeUndefined()
  })
  it('handles the spring DST gap explicitly', () => {
    const trigger = { cron: '30 2 * * *' }
    const first = nextScheduleInstant(trigger, 'Europe/Madrid', new Date('2027-03-27T02:00:00Z'))!
    expect(first.toISOString()).toBe('2027-03-28T01:30:00.000Z')
    expect(nextScheduleInstant(trigger, 'Europe/Madrid', first)?.toISOString()).toBe(
      '2027-03-29T00:30:00.000Z'
    )
  })
  it('does not duplicate the autumn repeated wall-clock hour', () => {
    const trigger = { cron: '30 2 * * *' }
    const first = nextScheduleInstant(trigger, 'Europe/Madrid', new Date('2027-10-30T01:00:00Z'))!
    expect(first.toISOString()).toBe('2027-10-31T00:30:00.000Z')
    expect(nextScheduleInstant(trigger, 'Europe/Madrid', first)?.toISOString()).toBe(
      '2027-11-01T01:30:00.000Z'
    )
  })
  it('honors inclusive starts, exclusive ends and deterministic hashed cron', () => {
    const startAt = new Date('2027-01-01T10:00:00Z')
    const trigger = { cron: '0 * * * *', startAt, endAt: new Date('2027-01-01T11:00:00Z') }
    expect(nextScheduleInstant(trigger, 'UTC', new Date('2027-01-01'))).toEqual(startAt)
    expect(nextScheduleInstant(trigger, 'UTC', startAt)).toBeUndefined()
    expect(nextScheduleInstant({ cron: 'H * * * *' }, 'UTC', startAt, 'stable')).toEqual(
      nextScheduleInstant({ cron: 'H * * * *' }, 'UTC', startAt, 'stable')
    )
    expect(() => nextScheduleInstant({ cron: 'bad' }, 'UTC', startAt)).toThrow()
    expect(() => nextScheduleInstant(trigger, 'Invalid/Zone', startAt)).toThrow()
  })
})

const Article = new ContentType({
  name: 'ScheduledArticle',
  documentVisibility: true,
  versioning: true,
  fields: { title: Fields.string(), slug: Fields.string() },
})
const executed: string[] = []
const Custom = defineTask({
  type: 'schedule.test',
  version: 1,
  schema: z.object({ id: z.string() }),
  run: async (input) => {
    executed.push(input.id)
    return { id: input.id }
  },
})

describe.skipIf(!process.env.RAKUN_TEST_MONGO_URI)(
  'schedules and integrated actions (replica set)',
  () => {
    let db: DBService
    let raw: Db
    let ctx: RakunRequestContext
    let userId: string
    let roleId: string
    const uri = mongoTestUri(`cms_test_scheduling_${crypto.randomUUID().replaceAll('-', '')}`)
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
          {
            key: 'articles',
            contentType: Article.name,
            field: 'slug',
            hasPage: true,
            dynamic: false,
            defaultBasePath: 'articles',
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
      executed.length = 0
      roleId = new ObjectId().toString()
      userId = new ObjectId().toString()
      await raw.collection(ManagerRole.name).insertOne({
        _id: new ObjectId(roleId),
        _type: ManagerRole.name,
        name: 'admin',
        permissions: [],
      })
      await raw.collection(ManagerUser.name).insertOne({
        _id: new ObjectId(userId),
        _type: ManagerUser.name,
        user: 'author',
        email: 'author@test.local',
        role: { _id: new ObjectId(roleId), type: 'existing', contentType: ManagerRole.name },
      })
      const user = {
        _id: userId,
        user: 'author',
        role: { _id: roleId, name: 'admin', permissions: [] },
      } as ManagerUserSchema
      ctx = { user, getUser: () => user }
      await db.create(Language, {
        _type: Language.name,
        code: 'en',
        name: 'English',
        default: true,
      })
    })
    afterAll(async () => {
      try {
        if (raw?.databaseName.startsWith('cms_test_scheduling_')) await raw.dropDatabase()
      } finally {
        await shutdownRakun()
      }
    })
    const service = () => getEventService()
    const past = () => new Date(Date.now() - 10_000)
    const future = () => new Date(Date.now() + 60_000)
    const actor = () => ({ type: 'manager-user', id: userId })
    const create = async (slug = 'article') =>
      (await createContent({
        ctx,
        input: {
          contentType: Article.name,
          data: { _type: Article.name, title: slug, slug, _visibility: 'draft' },
        },
      })) as { _id: string }
    const target = (id: string) => ({
      contentType: Article.name,
      documentId: id,
      routeKey: 'articles',
      languageCodes: ['en'],
    })
    const flush = async (persistent = false) => {
      for (let i = 0; i < 10; i++)
        if (!(await service().processPending({ limit: 200, persistent })).processed) break
    }
    const publish = async (id: string) => {
      const schedule = await service().schedules.create(PublishContentTask, target(id), {
        actor: actor(),
        trigger: { at: past() },
      })
      await flush()
      const job = (await db.events.listJobs({ scheduleId: schedule.id }))[0]
      expect(job.state).toBe('completed')
      return job
    }

    it('deduplicates one-off occurrences across competing executors and supports several per resource', async () => {
      const options = { trigger: { at: past() }, resource: { type: 'Article', id: 'same' } }
      const first = await service().schedules.create(Custom, { id: 'one' }, options)
      await service().schedules.create(Custom, { id: 'two' }, options)
      const competitor = createEventService(db, { tasks: [Custom] })
      await Promise.all([
        service().processPending({ limit: 100 }),
        competitor.processPending({ limit: 100 }),
      ])
      expect(executed.sort()).toEqual(['one', 'two'])
      expect(await db.events.listJobs({ scheduleId: first.id })).toHaveLength(1)
      expect((await service().schedules.get(first.id))?.timezone).toBe('Europe/Madrid')
      await flush()
      expect(executed).toHaveLength(2)
    })
    it('catches up cron occurrences in bounded batches without losing the cursor', async () => {
      const schedule = await service().schedules.create(
        Custom,
        { id: 'cron' },
        { trigger: { cron: '* * * * *' }, timezone: 'UTC' }
      )
      const start = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 120_000)
      await raw
        .collection(SCHEDULES_COLLECTION)
        .updateOne({ _id: schedule.id }, { $set: { nextAt: start } })
      await service().processPending({ limit: 2 })
      expect(await db.events.listJobs({ scheduleId: schedule.id })).toHaveLength(2)
      await service().processPending({ limit: 2 })
      const jobs = await db.events.listJobs({ scheduleId: schedule.id })
      expect(jobs).toHaveLength(3)
      expect(new Set(jobs.map((job) => job.id)).size).toBe(3)
      expect((await service().schedules.get(schedule.id))?.nextAt! > new Date()).toBe(true)
    })
    it('separates late execution from an expired execution window', async () => {
      const at = past()
      const late = await service().schedules.create(Custom, { id: 'late' }, { trigger: { at } })
      const expired = await service().schedules.create(
        Custom,
        { id: 'expired' },
        { trigger: { at }, timing: { mode: 'window', durationMs: 1 } }
      )
      await flush()
      expect(executed).toEqual(['late'])
      expect((await db.events.listJobs({ scheduleId: late.id }))[0].state).toBe('completed')
      expect((await db.events.listJobs({ scheduleId: expired.id }))[0]).toMatchObject({
        state: 'skipped',
        errorCode: 'window.expired',
      })
    })
    it('updates with optimistic concurrency, pauses, resumes and cancels pending work', async () => {
      const schedule = await service().schedules.create(
        Custom,
        { id: 'old' },
        { trigger: { at: future() } }
      )
      const updated = await service().schedules.update(
        schedule.id,
        1,
        Custom,
        { id: 'new' },
        { trigger: { at: future() } }
      )
      await expect(service().schedules.pause(schedule.id, 1)).rejects.toThrow('revision conflict')
      const paused = await service().schedules.pause(schedule.id, updated.revision)
      await raw
        .collection(SCHEDULES_COLLECTION)
        .updateOne({ _id: schedule.id }, { $set: { nextAt: past() } })
      await flush()
      expect(executed).toEqual([])
      const resumed = await service().schedules.resume(schedule.id, paused.revision)
      await service().schedules.cancel(schedule.id, resumed.revision)
      await flush()
      expect(executed).toEqual([])
    })
    it('removes cancelled definitions while retaining jobs and recoverable audit history', async () => {
      const schedule = await service().schedules.create(
        Custom,
        { id: 'history' },
        {
          trigger: { at: past() },
        }
      )
      await flush()
      const cancelled = await service().schedules.cancel(schedule.id, schedule.revision)
      await expect(service().schedules.delete(schedule.id, schedule.revision)).rejects.toThrow(
        'revision conflict'
      )
      const deleted = await service().schedules.delete(schedule.id, cancelled.revision)
      expect(deleted.deletedAt).toBeInstanceOf(Date)
      expect(await service().schedules.get(schedule.id)).toBeNull()
      expect(await service().schedules.list()).toEqual([])
      expect(await service().schedules.list({ includeDeleted: true })).toHaveLength(1)
      expect((await db.events.listJobs({ scheduleId: schedule.id }))[0].state).toBe('completed')
      expect(
        (await db.events.pendingAudit(200)).some(({ event }) => event.type === 'schedule.deleted')
      ).toBe(true)
      await flush()
      await flush()
      expect(
        await raw.collection('RakunEventLog').countDocuments({ type: 'schedule.deleted' })
      ).toBe(1)
      expect(executed).toEqual(['history'])
      await expect(
        service().schedules.reactivate(schedule.id, deleted.revision, { at: future() })
      ).rejects.toThrow('revision conflict')
    })
    it('reactivates a cancelled one-off with a future date without replaying its old job', async () => {
      const schedule = await service().schedules.create(
        Custom,
        { id: 'once' },
        {
          trigger: { at: past() },
        }
      )
      await expect(service().schedules.delete(schedule.id, 1)).rejects.toThrow('Only cancelled')
      await expect(service().schedules.reactivate(schedule.id, 1)).rejects.toThrow('Only cancelled')
      await flush()
      const cancelled = await service().schedules.cancel(schedule.id, 1)
      await expect(service().schedules.reactivate(schedule.id, cancelled.revision)).rejects.toThrow(
        'future schedule date'
      )
      const at = new Date(Date.now() + 500)
      const reactivated = await service().schedules.reactivate(schedule.id, cancelled.revision, {
        at,
      })
      expect(reactivated).toMatchObject({
        id: schedule.id,
        revision: 3,
        state: 'active',
        nextAt: at,
        createdAt: schedule.createdAt,
      })
      await Bun.sleep(550)
      await flush()
      expect(executed).toEqual(['once', 'once'])
      expect(await db.events.listJobs({ scheduleId: schedule.id })).toHaveLength(2)
      await flush()
      expect(executed).toHaveLength(2)
    })
    it('reactivates cron from the future instead of catching up cancelled dates', async () => {
      const schedule = await service().schedules.create(
        Custom,
        { id: 'cron' },
        {
          trigger: { cron: '* * * * *' },
        }
      )
      await raw
        .collection(SCHEDULES_COLLECTION)
        .updateOne({ _id: schedule.id }, { $set: { nextAt: past() } })
      const cancelled = await service().schedules.cancel(schedule.id, 1)
      await expect(
        service().schedules.reactivate(schedule.id, cancelled.revision, { at: future() })
      ).rejects.toThrow('future schedule date')
      const reactivated = await service().schedules.reactivate(schedule.id, cancelled.revision)
      expect(reactivated.nextAt! > new Date()).toBe(true)
      await flush()
      expect(await db.events.listJobs({ scheduleId: schedule.id })).toEqual([])
      expect(executed).toEqual([])
    })
    it('fences competing delete and reactivation requests', async () => {
      const schedule = await service().schedules.create(
        Custom,
        { id: 'race' },
        { trigger: { at: future() } }
      )
      const cancelled = await service().schedules.cancel(schedule.id, 1)
      const results = await Promise.allSettled([
        service().schedules.delete(schedule.id, cancelled.revision),
        service().schedules.reactivate(schedule.id, cancelled.revision),
      ])
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
      expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1)
    })
    it('rejects reactivating a recurrence whose end has elapsed', async () => {
      const schedule = await service().schedules.create(
        Custom,
        { id: 'expired-cron' },
        {
          trigger: { cron: '* * * * *', endAt: future() },
        }
      )
      await raw.collection(SCHEDULES_COLLECTION).updateOne(
        { _id: schedule.id },
        {
          $set: { 'trigger.endAt': past() },
        }
      )
      const cancelled = await service().schedules.cancel(schedule.id, 1)
      await expect(service().schedules.reactivate(schedule.id, cancelled.revision)).rejects.toThrow(
        'no future occurrences'
      )
      expect((await service().schedules.get(schedule.id))?.state).toBe('cancelled')
    })
    it('cancels materialized pending jobs but never reports a running job as cancelled', async () => {
      const schedule = await service().schedules.create(
        Custom,
        { id: 'cancel' },
        { trigger: { at: past() } }
      )
      // Block the group so the occurrence remains pending after materialization.
      await raw
        .collection(SCHEDULES_COLLECTION)
        .updateOne({ _id: schedule.id }, { $set: { group: 'busy' } })
      const blocker = await service().enqueue(Custom, { id: 'blocker' }, { group: 'busy' })
      await db.events.claim({
        now: new Date(),
        owner: 'test-owner',
        leaseMs: 60_000,
        persistent: false,
      })
      await service().processPending()
      expect(await service().cancel(blocker.id)).toBe(false)
      await service().schedules.cancel(schedule.id, 1)
      expect((await db.events.listJobs({ scheduleId: schedule.id }))[0].state).toBe('cancelled')
      expect((await db.events.getJob(blocker.id))?.state).toBe('running')
    })
    it('rejects invalid timezone, window, cron and disabled scheduling', async () => {
      await expect(
        service().schedules.create(Custom, { id: 'bad' }, { trigger: { cron: 'invalid' } })
      ).rejects.toThrow()
      await expect(
        service().schedules.create(
          Custom,
          { id: 'bad' },
          { trigger: { at: past() }, timezone: 'Bad/Zone' }
        )
      ).rejects.toThrow()
      await expect(
        service().schedules.create(
          Custom,
          { id: 'bad' },
          { trigger: { at: past() }, timing: { mode: 'window', durationMs: 0 } }
        )
      ).rejects.toThrow()
      const inline = createEventService(db, { tasks: [Custom] }, undefined, 'inline')
      await expect(
        inline.schedules.create(Custom, { id: 'bad' }, { trigger: { at: past() } })
      ).rejects.toThrow('enabled')
    })
    it('replaces an edited pending occurrence at the same instant without duplicating its identity', async () => {
      const at = past()
      const blocker = await service().enqueue(Custom, { id: 'blocker' }, { group: 'busy' })
      await db.events.claim({
        now: new Date(),
        owner: 'blocker',
        leaseMs: 60_000,
        persistent: false,
      })
      const schedule = await service().schedules.create(
        Custom,
        { id: 'old' },
        { trigger: { at }, group: 'busy' }
      )
      await service().processPending()
      const original = (await db.events.listJobs({ scheduleId: schedule.id }))[0]
      expect(original.state).toBe('pending')
      await service().schedules.update(schedule.id, 1, Custom, { id: 'new' }, { trigger: { at } })
      await db.events.settle({
        id: blocker.id,
        owner: 'blocker',
        now: new Date(),
        state: 'completed',
      })
      await flush()
      const jobs = await db.events.listJobs({ scheduleId: schedule.id })
      expect(jobs).toHaveLength(1)
      expect(jobs[0]).toMatchObject({
        id: original.id,
        state: 'completed',
        input: { id: 'new' },
        scheduleRevision: 2,
      })
      expect(executed).toEqual(['new'])
    })
    it('does not replay a completed occurrence when the schedule is edited', async () => {
      const at = past()
      const schedule = await service().schedules.create(Custom, { id: 'once' }, { trigger: { at } })
      await flush()
      await service().schedules.update(
        schedule.id,
        1,
        Custom,
        { id: 'edited' },
        { trigger: { at } }
      )
      await flush()
      expect(executed).toEqual(['once'])
      expect(await db.events.listJobs({ scheduleId: schedule.id })).toHaveLength(1)
    })
    it('skips overlap independently from expired windows, including wait groups', async () => {
      const blocker = await service().enqueue(Custom, { id: 'blocker' }, { group: 'busy' })
      await db.events.claim({
        now: new Date(),
        owner: 'blocker',
        leaseMs: 60_000,
        persistent: false,
      })
      const skipped = await service().schedules.create(
        Custom,
        { id: 'skip' },
        { trigger: { at: past() }, group: 'busy', overlap: 'skip' }
      )
      const expired = await service().schedules.create(
        Custom,
        { id: 'expired' },
        { trigger: { at: past() }, group: 'busy', timing: { mode: 'window', durationMs: 1 } }
      )
      const wait = await service().schedules.create(
        Custom,
        { id: 'wait' },
        { trigger: { at: past() }, group: 'busy' }
      )
      await service().processPending()
      expect((await db.events.listJobs({ scheduleId: skipped.id }))[0]).toMatchObject({
        state: 'skipped',
        errorCode: 'overlap.skipped',
      })
      expect((await db.events.listJobs({ scheduleId: expired.id }))[0]).toMatchObject({
        state: 'skipped',
        errorCode: 'window.expired',
      })
      expect((await db.events.listJobs({ scheduleId: wait.id }))[0].state).toBe('pending')
      await db.events.settle({
        id: blocker.id,
        owner: 'blocker',
        now: new Date(),
        state: 'completed',
      })
      await flush()
      expect(executed).toEqual(['wait'])
    })
    it('records a missing task as an actionable failure without blocking other schedules', async () => {
      const missing = await service().schedules.create(
        Custom,
        { id: 'missing' },
        { trigger: { at: past() } }
      )
      await raw
        .collection(SCHEDULES_COLLECTION)
        .updateOne({ _id: missing.id }, { $set: { type: 'removed.task' } })
      await service().schedules.create(Custom, { id: 'available' }, { trigger: { at: past() } })
      await flush()
      expect((await db.events.listJobs({ scheduleId: missing.id }))[0]).toMatchObject({
        state: 'failed',
        errorCode: 'task.missing',
      })
      expect(executed).toEqual(['available'])
    })
    it('requires explicit save confirmation and publishes the latest saved content', async () => {
      const article = await create()
      const schedule = await service().schedules.create(PublishContentTask, target(article._id), {
        actor: actor(),
        trigger: { at: past() },
      })
      const input = { contentType: Article.name, id: article._id, data: { title: 'latest' } }
      await expect(updateContent({ ctx, input })).rejects.toMatchObject({
        appError: { key: 'CONFLICT', cause: { key: 'SCHEDULE_CONFIRMATION_REQUIRED' } },
      })
      expect((await db.get(Article, article._id)).title).toBe('article')
      await updateContent({ ctx, input: { ...input, scheduleDecision: 'keep' } })
      await flush()
      expect(await db.get(Article, article._id)).toMatchObject({
        title: 'latest',
        _visibility: 'published',
      })
      expect((await db.events.listJobs({ scheduleId: schedule.id }))[0].state).toBe('completed')
      expect(await db.find(RouteMap, { contentTypeId: article._id })).toMatchObject({
        path: '/articles/article/',
      })
    })
    it('cancels scheduling atomically with a confirmed content save', async () => {
      const article = await create()
      const schedule = await service().schedules.create(PublishContentTask, target(article._id), {
        actor: actor(),
        trigger: { at: past() },
      })
      await updateContent({
        ctx,
        input: {
          contentType: Article.name,
          id: article._id,
          data: { title: 'cancelled' },
          scheduleDecision: 'cancel',
        },
      })
      await flush()
      expect((await service().schedules.get(schedule.id))?.state).toBe('cancelled')
      expect((await db.get(Article, article._id))._visibility).toBe('draft')
    })
    it('rechecks the actor permissions at execution and leaves conflicts for intervention', async () => {
      const article = await create()
      const schedule = await service().schedules.create(PublishContentTask, target(article._id), {
        actor: actor(),
        trigger: { at: past() },
      })
      await raw
        .collection(ManagerRole.name)
        .updateOne({ _id: new ObjectId(roleId) }, { $set: { name: 'restricted', permissions: [] } })
      await flush()
      expect((await db.events.listJobs({ scheduleId: schedule.id }))[0]).toMatchObject({
        state: 'failed',
        errorCode: 'schedule.forbidden',
      })
      expect((await db.get(Article, article._id))._visibility).toBe('draft')
    })
    it('requires current editorial approval when the scheduled publication runs', async () => {
      const article = await create()
      await db.create(ContentReviewPolicy, {
        _type: ContentReviewPolicy.name,
        contentType: Article.name,
        role: { _id: roleId, type: 'existing', contentType: ManagerRole.name },
        reviewerUsers: [],
        reviewerRoles: [],
        requiredApprovals: 1,
        blocking: true,
      })
      const schedule = await service().schedules.create(PublishContentTask, target(article._id), {
        actor: actor(),
        trigger: { at: past() },
      })
      await flush()
      expect((await db.events.listJobs({ scheduleId: schedule.id }))[0]).toMatchObject({
        state: 'failed',
        errorCode: 'schedule.forbidden',
      })
    })
    it('never publishes after the end of a linked publication window', async () => {
      const article = await create()
      const [publication] = await schedulePublicationWindow({
        ctx,
        input: target(article._id),
        startAt: new Date(Date.now() - 20_000),
        endAt: past(),
      })
      await flush()
      expect((await db.events.listJobs({ scheduleId: publication.id }))[0]).toMatchObject({
        state: 'skipped',
        errorCode: 'window.expired',
      })
      expect((await db.get(Article, article._id))._visibility).toBe('draft')
    })
    it('withdraws only the scheduled assignments and skips replaced variants', async () => {
      const article = await create()
      const publication = await publish(article._id)
      const version = await createContentVersion({
        ctx,
        input: { ...target(article._id), name: 'replacement' },
      })
      const replacementId = String(version.document._id)
      await promoteContentVersion({ ctx, input: target(replacementId) })
      const withdraw = await service().enqueue(
        WithdrawContentTask,
        { ...target(article._id), publicationJobId: publication.id },
        { actor: actor() }
      )
      await flush()
      expect(await db.events.getJob(withdraw.id)).toMatchObject({
        state: 'skipped',
        errorCode: 'assignment.replaced',
      })
      expect(await db.find(RouteLocaleVariant, { documentId: replacementId })).not.toBeNull()
    })
    it('does not withdraw a reassignment even when it returns to the same variant', async () => {
      const article = await create()
      const publication = await publish(article._id)
      await assignContentLocales({ ctx, input: target(article._id) })
      const withdraw = await service().enqueue(
        WithdrawContentTask,
        { ...target(article._id), publicationJobId: publication.id },
        { actor: actor() }
      )
      await flush()
      expect(await db.events.getJob(withdraw.id)).toMatchObject({
        state: 'skipped',
        errorCode: 'assignment.replaced',
      })
    })
    it('schedules independent withdrawals with legacy assignment identities and preserves other locales', async () => {
      const article = await create()
      await db.create(Language, {
        _type: Language.name,
        code: 'es',
        name: 'Spanish',
        default: false,
      })
      await promoteContentVersion({
        ctx,
        input: { ...target(article._id), languageCodes: ['en', 'es'] },
      })
      await raw
        .collection(RouteLocaleVariant.name)
        .updateMany({}, { $unset: { assignmentToken: '' } })
      const schedule = await scheduleContentWithdrawal({
        ctx,
        input: target(article._id),
        schedule: { trigger: { at: past() } },
      })
      await flush()
      expect((await db.events.listJobs({ scheduleId: schedule.id }))[0].state).toBe('completed')
      const assignments = (
        await db.list(RouteLocaleVariant, {
          filter: { documentId: article._id },
          options: { limit: 'all' },
        })
      ).items
      expect(assignments).toHaveLength(1)
      const spanish = await db.find(Language, { code: 'es' })
      expect(assignments[0].languageId).toBe(spanish?._id)
      expect((await db.get(Article, article._id))._visibility).toBe('published')
    })
    it('moves a whole scheduled document to draft across all languages after a confirmed content edit', async () => {
      await db.create(Language, {
        _type: Language.name,
        code: 'es',
        name: 'Spanish',
        default: false,
      })
      const article = await create()
      await publish(article._id)
      const schedule = await scheduleContentWithdrawal({
        ctx,
        input: { ...target(article._id), withdrawalScope: 'document' },
        schedule: { trigger: { at: past() } },
      })
      await updateContent({
        ctx,
        input: {
          contentType: Article.name,
          id: article._id,
          data: { title: 'Confirmed latest content' },
          scheduleDecision: 'keep',
        },
      })
      await flush()
      expect((await db.events.listJobs({ scheduleId: schedule.id }))[0]).toMatchObject({
        state: 'completed',
        result: { withdrawn: true },
      })
      expect(await db.get(Article, article._id)).toMatchObject({
        _visibility: 'draft',
        title: 'Confirmed latest content',
      })
      expect(await db.find(RouteMap, { contentTypeId: article._id })).toBeNull()
      expect(
        (
          await db.list(RouteLocaleVariant, {
            filter: { documentId: article._id },
            options: { limit: 'all' },
          })
        ).items
      ).toHaveLength(2)
    })
    it('unpublishes the built-in Page and stops serving its public URL', async () => {
      const page = (await createContent({
        ctx,
        input: {
          contentType: Page.name,
          data: {
            _type: Page.name,
            title: { _tag: 'Translatable', en: 'Scheduled page' },
            slug: { _tag: 'Translatable', en: 'scheduled-page' },
            _visibility: 'draft',
          },
        },
      })) as { _id: string }
      const input = {
        contentType: Page.name,
        documentId: page._id,
        routeKey: 'pages',
        languageCodes: ['en'],
        withdrawalScope: 'document' as const,
      }
      await service().schedules.create(PublishContentTask, input, {
        actor: actor(),
        trigger: { at: past() },
      })
      await flush()
      const route = await db.find(RouteMap, { contentTypeId: page._id })
      expect(route).not.toBeNull()
      expect((await db.get(Page, page._id))._visibility).toBe('published')
      const schedule = await scheduleContentWithdrawal({
        ctx,
        input,
        schedule: { trigger: { at: past() } },
      })
      await flush()
      expect((await db.events.listJobs({ scheduleId: schedule.id }))[0].state).toBe('completed')
      expect((await db.get(Page, page._id))._visibility).toBe('draft')
      expect(await getPage({ path: route!.path })).toEqual(NotFoundResponse)
    })
    it('does not withdraw a newer publication when withdrawing a whole document', async () => {
      const article = await create()
      await publish(article._id)
      const schedule = await scheduleContentWithdrawal({
        ctx,
        input: { ...target(article._id), withdrawalScope: 'document' },
        schedule: { trigger: { at: past() } },
      })
      await assignContentLocales({ ctx, input: target(article._id) })
      await flush()
      expect((await db.events.listJobs({ scheduleId: schedule.id }))[0]).toMatchObject({
        state: 'skipped',
        errorCode: 'content.replaced',
      })
      expect((await db.get(Article, article._id))._visibility).toBe('published')
      expect(await db.find(RouteMap, { contentTypeId: article._id })).not.toBeNull()
    })
    it('uses the publication receipt to move a whole linked-window document to draft', async () => {
      const article = await create()
      const input = { ...target(article._id), withdrawalScope: 'document' as const }
      const publication = await service().schedules.create(PublishContentTask, input, {
        actor: actor(),
        trigger: { at: past() },
      })
      await flush()
      const job = (await db.events.listJobs({ scheduleId: publication.id }))[0]
      const withdrawal = await service().enqueue(
        WithdrawContentTask,
        { ...input, publicationJobId: job.id },
        { actor: actor() }
      )
      await flush()
      expect((await db.events.getJob(withdrawal.id))?.state).toBe('completed')
      expect((await db.get(Article, article._id))._visibility).toBe('draft')
      expect(await db.find(RouteMap, { contentTypeId: article._id })).toBeNull()
    })
    it('makes a withdrawal without language codes nonpublic rather than hidden-but-routable', async () => {
      const article = await create()
      await publish(article._id)
      const schedule = await scheduleContentWithdrawal({
        ctx,
        input: { contentType: Article.name, documentId: article._id },
        schedule: { trigger: { at: past() } },
      })
      await flush()
      expect((await db.events.listJobs({ scheduleId: schedule.id }))[0].state).toBe('completed')
      expect((await db.get(Article, article._id))._visibility).toBe('draft')
      expect(await db.find(RouteMap, { contentTypeId: article._id })).toBeNull()
    })
    it('keeps schedule cancellation and content edits atomic when validation fails', async () => {
      const article = await create()
      const schedule = await service().schedules.create(PublishContentTask, target(article._id), {
        actor: actor(),
        trigger: { at: future() },
      })
      await expect(
        updateContent({
          ctx,
          input: {
            contentType: Article.name,
            id: article._id,
            data: { title: 99 },
            scheduleDecision: 'cancel',
          },
        })
      ).rejects.toThrow()
      expect((await service().schedules.get(schedule.id))?.state).toBe('active')
      expect((await db.get(Article, article._id)).title).toBe('article')
    })
    it('withdraws matching assignments and deduplicates replay after business commit', async () => {
      const article = await create()
      const publication = await publish(article._id)
      const revision = (await db.get(Article, article._id))._revision
      // Simulate lease recovery after the publication command committed but before acknowledgement.
      await raw
        .collection(TASK_JOBS_COLLECTION)
        .updateOne({ _id: publication.id }, { $set: { state: 'failed' } })
      await service().retry(publication.id)
      await flush()
      expect((await db.get(Article, article._id))._revision).toBe(revision)
      const withdraw = await service().enqueue(
        WithdrawContentTask,
        { ...target(article._id), publicationJobId: publication.id },
        { actor: actor() }
      )
      await flush()
      expect((await db.events.getJob(withdraw.id))?.state).toBe('completed')
      expect(await db.find(RouteLocaleVariant, { documentId: article._id })).toBeNull()
      expect((await db.get(Article, article._id))._visibility).toBe('draft')
      expect(await db.find(RouteMap, { contentTypeId: article._id })).toBeNull()
    })
    it('executes backups only in persistent workers and deduplicates by job across retries', async () => {
      await create()
      const schedule = await service().schedules.create(
        CreateBackupTask,
        { contentTypes: [Article.name] },
        { actor: actor(), trigger: { at: past() } }
      )
      await flush()
      const job = (await db.events.listJobs({ scheduleId: schedule.id }))[0]
      expect(job.state).toBe('pending')
      expect(job.persistent).toBe(true)
      await flush(true)
      const completed = await db.events.getJob(job.id)
      expect(completed?.state).toBe('completed')
      const backups = await db.backups.list()
      expect(backups).toHaveLength(1)
      expect(backups[0].documentCount).toBe(1)
      await raw
        .collection(TASK_JOBS_COLLECTION)
        .updateOne({ _id: job.id }, { $set: { state: 'failed' } })
      await service().retry(job.id)
      await flush(true)
      expect(await db.backups.list()).toHaveLength(1)
      expect(await raw.collection(BackupDocument.name).countDocuments()).toBe(1)
      expect((await db.events.getJob(job.id))?.result).toEqual(completed?.result)
    })
    it('recovers incomplete backup generations and restores only the completed snapshot', async () => {
      const article = await create()
      const input = {
        contentTypes: [Article.name],
        actorId: userId,
        idempotencyKey: 'recoverable-backup',
      }
      const original = await db.backups.create(input)
      await raw
        .collection('Backup')
        .updateOne(
          { _id: new ObjectId(original._id) },
          { $set: { status: 'failed', snapshotOwner: 'expired', snapshotLease: past() } }
        )
      // The failed generation remains on disk while recovery builds a replacement.
      const recovered = await db.backups.create(input)
      expect(recovered._id).toBe(original._id)
      expect(recovered.status).toBe('completed')
      expect(
        await raw.collection(BackupDocument.name).countDocuments({ backupId: original._id })
      ).toBe(2)
      await db.update(Article, article._id, { title: 'changed after snapshot' })
      const result = await db.backups.restore({ backupId: recovered._id, actorId: userId })
      expect(result.restoredCount).toBe(1)
      expect((await db.get(Article, article._id)).title).toBe('article')
    })
  }
)
