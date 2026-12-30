import { inManagerSpace, withManagerSpace, withoutSpace } from '../tenants/context'
import { getContentTypeByName } from '../lib/Registry'
import { initializePrimaryLocaleVariantAssignments } from '../api/utils/localeVariants'
import type ContentType from '../lib/ContentType'
import { ContentComment, ContentReview, Media, RouteMap } from '../internal-content-types'
import { getEventService } from '../events'
import type { DBTransaction } from '../orm/dbService'
import type { RakunRequestContext } from '../api/context'
import { commandMetadata, commandStorage, getCommandScope, type CommandScope } from './context'
import {
  ContentChanged,
  CommentsCreated,
  ReviewsChanged,
  NotificationsRequested,
  NotificationsChanged,
  RealtimeInvalidated,
  MediaChanged,
  SecurityChanged,
} from './events'
import { setApiCorrelationId } from '../api/operations/apiEventLog'
import { throwAppError } from '../lib/errors'

const mutations = new Set(['create', 'update', 'updateMany', 'delete', 'clear', 'upsert'])
type Document = Record<string, unknown> & { _id: string }
type Change = {
  contentType: string
  id: string
  operation: 'created' | 'saved' | 'restored' | 'published' | 'withdrawn' | 'deleted'
}

const storageObjects = (document: Document) => {
  const related = [document.sizes, document.sources].flatMap((items) =>
    Array.isArray(items) ? items.map((item) => item?.key) : []
  )
  return [...new Set([document.key, document.previewKey, ...related])]
    .filter((key): key is string => typeof key === 'string' && key.length > 0)
    .map((key) => ({ key, access: document.access as 'public' | 'private' }))
}

/** A command-scoped facade tracks committed ORM writes, including bulk writes.
 * Subscriber writes use the original transaction so reactions cannot recurse.
 */
const trackDatabase = (scope: CommandScope) => {
  const db = scope.db
  const changes: Change[] = []
  const security: Change[] = []
  const comments: string[] = []
  const reviews: string[] = []
  const mediaIds = new Set<string>()
  const obsoleteObjects: ReturnType<typeof storageObjects> = []
  const dependencies = new Map<string, { contentType: string; id: string }>()
  const confirmSchedules = async (ct: ContentType, documents: Document[]) => {
    if (
      scope.reacting ||
      getEventService().mode !== 'durable' ||
      (ct.isInternal && ct.name !== 'Page')
    )
      return
    for (const document of documents) {
      const resource = { type: ct.name, id: document._id }
      await db.events.lockScheduleResource(resource)
      let afterId: string | undefined
      for (;;) {
        const schedules = await db.events.listSchedules({ resource, afterId, limit: 200 })
        for (const schedule of schedules) {
          if (schedule.state === 'cancelled') continue
          const pending = await db.events.listJobs({
            scheduleId: schedule.id,
            states: ['pending'],
            limit: 1,
          })
          if (!['active', 'paused'].includes(schedule.state) && !pending.length) continue
          if (!scope.scheduleDecision)
            throwAppError('CONFLICT', { key: 'SCHEDULE_CONFIRMATION_REQUIRED' })
          if (scope.scheduleDecision === 'cancel') {
            await db.events.saveSchedule(
              {
                ...schedule,
                state: 'cancelled',
                revision: schedule.revision + 1,
                updatedAt: new Date(),
              },
              schedule.revision
            )
            for (;;) {
              const jobs = await db.events.listJobs({
                scheduleId: schedule.id,
                states: ['pending'],
                limit: 200,
              })
              if (!jobs.length) break
              for (const job of jobs) await db.events.cancel(job.id, new Date())
            }
          }
        }
        if (schedules.length < 200) break
        afterId = schedules[schedules.length - 1].id
      }
    }
  }
  const capture = async (
    ct: ContentType,
    before: Document[],
    after: Document[],
    operation: string
  ) => {
    if (ct.name === 'ManagerNotification') scope.topics.add('notifications')
    if (ct.name === ContentComment.name && operation === 'create')
      comments.push(...after.map((item) => item._id))
    if (ct.name === ContentReview.name) reviews.push(...after.map((item) => item._id))
    if (ct.name === Media.name) {
      for (const previous of before) {
        mediaIds.add(previous._id)
        const next = after.find((item) => item._id === previous._id)
        const retained = new Set(next ? storageObjects(next).map((item) => item.key) : [])
        obsoleteObjects.push(...storageObjects(previous).filter((item) => !retained.has(item.key)))
        for (const dependency of await db.findDependencies(ct, previous._id)) {
          dependencies.set(`${dependency.contentType}:${dependency._id}`, {
            contentType: dependency.contentType,
            id: dependency._id,
          })
        }
        const videos = await db.list(Media, {
          filter: { posterMediaId: previous._id },
          options: { limit: 'all' },
        })
        for (const video of videos.items) {
          for (const dependency of await db.findDependencies(ct, video._id)) {
            dependencies.set(`${dependency.contentType}:${dependency._id}`, {
              contentType: dependency.contentType,
              id: dependency._id,
            })
          }
        }
      }
    }
    if (['ManagerUser', 'ManagerRole'].includes(ct.name)) {
      for (const item of after.length ? after : before)
        security.push({
          contentType: ct.name,
          id: item._id,
          operation: ['delete', 'clear'].includes(operation)
            ? 'deleted'
            : operation === 'create'
              ? 'created'
              : 'saved',
        })
    }
    const routeTypes = [
      'TenantRouteMapping',
      'Page',
      'Route',
      'RouteSettings',
      'Language',
      'RouteLocaleVariant',
      'ContentTemplate',
      'TemplateContent',
      'RouteLayoutModule',
      'RouteLayoutModuleOverride',
    ]
    if (ct.isInternal && !routeTypes.includes(ct.name)) return
    const affected = operation === 'delete' || operation === 'clear' ? before : after
    for (const item of affected) {
      const previous = before.find((record) => record._id === item._id)
      changes.push({
        contentType: ct.name,
        id: item._id,
        operation:
          operation === 'delete' || operation === 'clear'
            ? 'deleted'
            : operation === 'restore'
              ? 'restored'
              : !previous
                ? 'created'
                : item._visibility === 'published' && previous._visibility !== 'published'
                  ? 'published'
                  : previous._visibility === 'published' && item._visibility !== 'published'
                    ? 'withdrawn'
                    : 'saved',
      })
    }
  }
  const facade = new Proxy(db, {
    get(target, property) {
      if (property === 'versions')
        return {
          ...db.versions,
          restore: async (...args: Parameters<typeof db.versions.restore>) => {
            const version = await db.versions.get(args[0].versionId)
            const ct = version ? getContentTypeByName(version.contentType) : undefined
            const previous = ct && version ? await db.find(ct, { _id: version.documentId }) : null
            if (ct && version)
              await confirmSchedules(ct, [
                previous ? (previous as Document) : { _id: version.documentId },
              ])
            const result = await db.versions.restore(...args)
            if (ct && !previous)
              await initializePrimaryLocaleVariantAssignments({
                contentType: ct,
                document: result.restored as Document,
              })
            changes.push({
              contentType: result.version.contentType,
              id: result.version.documentId,
              operation: 'restored',
            })
            return result
          },
        }
      const value = Reflect.get(target, property)
      if (typeof property !== 'string' || !mutations.has(property)) return value
      return async (ct: ContentType, ...args: unknown[]) => {
        if (scope.reacting) return Reflect.apply(value, target, [ct, ...args])
        const filter =
          property === 'update' ? { _id: args[0] } : property === 'clear' ? {} : args[0]
        const before =
          property === 'create'
            ? []
            : ((await db.list(ct, { filter: filter as never, options: { limit: 'all' } }))
                .items as Document[])
        const data = args[1] as Record<string, unknown> | undefined
        const workflowFields = new Set([
          'updatedBy',
          '_visibility',
          '_trashed',
          '_visibilityBeforeTrash',
          'trashedAt',
          'trashedBy',
        ])
        if (
          ['update', 'updateMany', 'upsert'].includes(property) &&
          data &&
          Object.keys(data).some((field) => !workflowFields.has(field))
        )
          await confirmSchedules(ct, before)
        const result = await Reflect.apply(value, target, [ct, ...args])
        const after = ['delete', 'clear'].includes(property)
          ? []
          : property === 'updateMany'
            ? ((
                await db.list(ct, {
                  filter: { _id: { $in: before.map((item) => item._id) } } as never,
                  options: { limit: 'all' },
                })
              ).items as Document[])
            : [result as Document]
        await capture(ct, before, after, property)
        return result
      }
    },
  })
  return {
    facade,
    async flush() {
      scope.db = db
      scope.reacting = true
      if (security.length)
        await scope.transaction.emit(SecurityChanged, { changes: security }, scope.metadata)
      if (changes.length || scope.rebuildRoutes) {
        const previousRoutes = (await db.getAll(RouteMap)).map((route) => ({
          path: route.path,
          contentType: route.contentType,
          contentTypeId: route.contentTypeId,
          routeId: route.routeId,
          languageId: route.languageId,
          ...(route.tenantMappingId ? { tenantMappingId: route.tenantMappingId } : {}),
          ...(route.variantGroupId ? { variantGroupId: route.variantGroupId } : {}),
        }))
        await scope.transaction.emit(
          ContentChanged,
          { changes, previousRoutes },
          {
            ...scope.metadata,
            resource:
              changes.length === 1
                ? { type: changes[0].contentType, id: changes[0].id }
                : { type: 'content-batch' },
          }
        )
      }
      const notifications = scope.notifications.splice(0)
      const commentNotifications = notifications.filter((request) =>
        comments.includes(request.eventId)
      )
      const reviewNotifications = notifications.filter(
        (request) => !commentNotifications.includes(request) && request.kind.startsWith('review_')
      )
      const otherNotifications = notifications.filter(
        (request) =>
          !commentNotifications.includes(request) && !reviewNotifications.includes(request)
      )
      if (comments.length)
        await scope.transaction.emit(
          CommentsCreated,
          { ids: comments, notifications: commentNotifications },
          scope.metadata
        )
      if (reviews.length)
        await scope.transaction.emit(
          ReviewsChanged,
          { ids: [...new Set(reviews)], notifications: reviewNotifications },
          scope.metadata
        )
      const remaining = [...otherNotifications, ...(reviews.length ? [] : reviewNotifications)]
      if (remaining.length)
        await scope.transaction.emit(
          NotificationsRequested,
          { notifications: remaining },
          scope.metadata
        )
      if (mediaIds.size)
        await scope.transaction.emit(
          MediaChanged,
          {
            ids: [...mediaIds],
            obsoleteObjects,
            dependencies: [...dependencies.values()],
          },
          {
            ...scope.metadata,
            resource: {
              type: Media.name,
              ...(mediaIds.size === 1 ? { id: [...mediaIds][0] } : {}),
            },
          }
        )
      if (scope.topics.delete('notifications'))
        await scope.transaction.emit(NotificationsChanged, {}, scope.metadata)
      if (scope.topics.size)
        await scope.transaction.emit(
          RealtimeInvalidated,
          { topics: [...scope.topics] },
          scope.metadata
        )
      for (const prepare of scope.afterPrepare) await prepare()
    },
  }
}

const runDomainCommandInSpace = async <T>(
  ctx: RakunRequestContext,
  command: (db: DBTransaction) => Promise<T>,
  options: { scheduleDecision?: 'keep' | 'cancel' } = {}
): Promise<T> => {
  const existing = getCommandScope()
  if (existing) return command(existing.db)
  const metadata = commandMetadata(ctx)
  setApiCorrelationId(ctx, metadata.correlationId!)
  return getEventService().transaction(async (transaction) => {
    const scope: CommandScope = {
      db: transaction.db,
      transaction,
      metadata,
      reacting: false,
      notifications: [],
      topics: new Set(),
      afterPrepare: [],
      scheduleDecision: options.scheduleDecision,
    }
    const tracked = trackDatabase(scope)
    scope.db = tracked.facade
    return commandStorage.run(scope, async () => {
      const result = await command(scope.db)
      await withoutSpace(() => tracked.flush())
      return result
    })
  })
}

export const runDomainCommand = <T>(ctx: RakunRequestContext, command: (db: DBTransaction) => Promise<T>, options: { scheduleDecision?: 'keep' | 'cancel' } = {}): Promise<T> =>
  withManagerSpace(ctx, (scoped) => runDomainCommandInSpace(scoped, command, options))

export const defineDomainCommand =
  <A extends { ctx: RakunRequestContext }, O>(command: (args: A) => Promise<O>) =>
  inManagerSpace((args: A): Promise<O> => {
    const decision = (args as A & { input?: { scheduleDecision?: 'keep' | 'cancel' } }).input
      ?.scheduleDecision
    return runDomainCommand(
      args.ctx,
      async () => {
        const scope = getCommandScope()!
        const previous = scope.scheduleDecision
        if (decision) scope.scheduleDecision = decision
        try {
          return await command(args)
        } finally {
          scope.scheduleDecision = previous
        }
      },
      { scheduleDecision: decision }
    )
  })
