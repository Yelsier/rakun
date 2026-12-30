import { defineSubscription } from '../events/definitions'
import { getEventService } from '../events'
import { getEventLogService } from '../eventLog'
import { ManagerNotification, ManagerUser, Media, RouteMap } from '../internal-content-types'
import type { ManagerUserSchema } from '../internal-content-types/ManagerUser'
import { getContentTypeByName } from '../lib/Registry'
import {
  getPlatform,
  managerNotificationsRealtimeTopic,
  localeVariantsRealtimeTopic,
  contentVersionsRealtimeTopic,
} from '../platform'
import { regenerateAllRoutesMap } from '../api/utils/routes/updateRoutesMap'
import { revalidatePath } from '../api/utils/routes/revalidatePath'
import { createSlugChangeRedirects } from '../api/utils/redirects/createSlugChangeRedirects'
import { loadUserWithRole, relation } from '../api/utils/reviews'
import { getCollaborationService } from '../collaboration'
import { getContentCollaborationRoomId } from '../collaboration/rooms'
import { deleteMediaStorage } from '../api/routes/manager/media/deleteMediaStorage'
import { commandStorage, getCommandScope, type CommandScope } from './context'
import {
  ContentChanged,
  RoutesChanged,
  CommentsCreated,
  ReviewsChanged,
  NotificationsRequested,
  NotificationsChanged,
  RealtimeInvalidated,
  MediaChanged,
  OperationLifecycle,
  builtinEvents,
} from './events'
import type { DomainEvent, EventTransaction, EventDefinition, JsonValue } from '../events/types'
import type { NotificationRequest } from './context'

const bindReaction = async <T>(
  transaction: EventTransaction,
  event: DomainEvent,
  run: () => Promise<T>
) => {
  const scope: CommandScope = {
    db: transaction.db,
    transaction,
    metadata: event,
    reacting: true,
    topics: new Set(),
    notifications: [],
    afterPrepare: [],
  }
  return commandStorage.run(scope, run)
}

const auditSummary = (event: DomainEvent): Record<string, JsonValue> => {
  const base = { eventId: event.id, version: event.version }
  if (event.type === ContentChanged.type)
    return { ...base, changes: ContentChanged.schema.parse(event.data).changes }
  if (event.type === MediaChanged.type) {
    const data = MediaChanged.schema.parse(event.data)
    return {
      ...base,
      mediaIds: data.ids,
      obsoleteObjectCount: data.obsoleteObjects.length,
      dependencyCount: data.dependencies.length,
    }
  }
  if (event.type === RoutesChanged.type)
    return { ...base, pathCount: RoutesChanged.schema.parse(event.data).paths.length }
  return base
}

const routeIdentity = (route: {
  routeId: string
  languageId: string
  variantGroupId?: string
  tenantMappingId?: string
  contentTypeId: string
}) => `${route.routeId}:${route.languageId}:${route.variantGroupId ?? route.contentTypeId}:${route.tenantMappingId ?? ""}`

const prepareRoutes = defineSubscription({
  id: 'rakun.content.prepare-routes',
  event: ContentChanged,
  mode: 'transactional',
  async handle(event, transaction) {
    await bindReaction(transaction, event, async () => {
      // Rebuild as one batch so bulk edits, deleted assignments and child routes
      // are evaluated together, with URL conflicts aborting the business command.
      await regenerateAllRoutesMap()
      const next = await transaction.db.getAll(RouteMap)
      const nextByIdentity = new Map(next.map((route) => [routeIdentity(route), route]))
      const livePaths = new Set(next.map((route) => route.path))
      const actorId = event.actor?.id
      const actor = actorId ? await loadUserWithRole(actorId) : null
      if (actor) {
        for (const previous of event.data.previousRoutes) {
          const route = nextByIdentity.get(routeIdentity(previous))
          if (!route || route.path === previous.path || livePaths.has(previous.path)) continue
          const contentType = getContentTypeByName(route.contentType)
          if (!contentType) continue
          const document = await transaction.db.get(contentType, route.contentTypeId)
          // Hidden routes must not be discoverable through their former public URL.
          if (document._visibility === 'hidden') continue
          await createSlugChangeRedirects({
            changes: [{ from: previous.path, to: route.path, languageId: route.languageId }],
            user: actor as ManagerUserSchema,
            sourceContentType: route.contentType,
            sourceDocumentId: route.contentTypeId,
          })
        }
      }
      const notifications = getCommandScope()!.notifications
      if (notifications.length) await transaction.emit(NotificationsRequested, { notifications })
      const paths = [...new Set([...event.data.previousRoutes, ...next].map((route) => route.path))]
      if (paths.length) await transaction.emit(RoutesChanged, { paths })
      const contentTypes = new Set(
        [...event.data.changes, ...event.data.previousRoutes, ...next].map(
          (item) => item.contentType
        )
      )
      await transaction.emit(RealtimeInvalidated, {
        topics: [...contentTypes].flatMap((ct) => [
          localeVariantsRealtimeTopic(ct),
          contentVersionsRealtimeTopic(ct),
        ]),
      })
    })
  },
})

const deliverNotifications = async (
  event: DomainEvent<{ notifications: NotificationRequest[] }>
): Promise<void> => {
  await getEventService().transaction(async (transaction) => {
    let changed = false
    for (const request of event.data.notifications) {
      if (request.userId === request.authorId) continue
      const ct = getContentTypeByName(request.contentType)
      if (!ct || !(await transaction.db.find(ct, { _id: request.documentId }))) continue
      if (
        !(await transaction.db.find(ManagerUser, { _id: request.userId })) ||
        !(await transaction.db.find(ManagerUser, { _id: request.authorId }))
      )
        continue
      const identity = { 'user._id': request.userId, sourceEventId: event.id, kind: request.kind }
      if (await transaction.db.find(ManagerNotification, identity as never)) continue
      await transaction.db.create(
        ManagerNotification,
        {
          _type: ManagerNotification.name,
          tenantId: request.tenantId,
          user: relation(ManagerUser.name, request.userId),
          author: relation(ManagerUser.name, request.authorId),
          commentId: request.eventId,
          sourceEventId: event.id,
          kind: request.kind,
          ...(request.reviewId ? { reviewId: request.reviewId } : {}),
          contentType: request.contentType,
          documentId: request.documentId,
          text: request.text,
          read: false,
          createdBy: request.authorId,
          updatedBy: request.authorId,
        },
        { actorId: request.authorId }
      )
      changed = true
    }
    if (changed)
      await transaction.emit(
        NotificationsChanged,
        {},
        {
          correlationId: event.correlationId,
          causationId: event.id,
        }
      )
  })
}

export const builtinSubscriptions = [
  prepareRoutes,
  defineSubscription({
    id: 'rakun.system.audit',
    event: OperationLifecycle,
    mode: 'durable',
    async handle(event) {
      await getEventLogService().record({
        type: `${event.data.operation}.${event.data.phase}`,
        category: 'system',
        outcome:
          event.data.phase === 'failed'
            ? 'failure'
            : event.data.phase === 'attempted'
              ? 'pending'
              : 'success',
        actor: event.actor,
        resource: event.resource,
        correlationId: event.correlationId,
        deduplicationKey: `domain:${event.id}`,
        data: { eventId: event.id },
      })
    },
  }),
  defineSubscription({
    id: 'rakun.routes.revalidate',
    event: RoutesChanged,
    mode: 'durable',
    async handle(event, { signal }) {
      for (const path of event.data.paths) {
        signal.throwIfAborted()
        await revalidatePath(path)
      }
    },
  }),
  ...[CommentsCreated, ReviewsChanged, NotificationsRequested].map((definition) =>
    defineSubscription({
      id: `rakun.${definition.type}.deliver`,
      event: definition,
      mode: 'durable',
      handle: deliverNotifications,
    })
  ),
  defineSubscription({
    id: 'rakun.notifications.invalidate',
    event: NotificationsChanged,
    mode: 'durable',
    async handle() {
      getPlatform().realtime.publish(managerNotificationsRealtimeTopic())
    },
  }),
  defineSubscription({
    id: 'rakun.realtime.invalidate',
    event: RealtimeInvalidated,
    mode: 'durable',
    async handle(event) {
      for (const topic of event.data.topics) getPlatform().realtime.publish(topic)
    },
  }),
  defineSubscription({
    id: 'rakun.content.cleanup',
    event: ContentChanged,
    mode: 'durable',
    async handle(event, { db, signal }) {
      for (const change of event.data.changes) {
        if (change.operation !== 'deleted') continue
        signal.throwIfAborted()
        const ct = getContentTypeByName(change.contentType)
        if (ct && (await db.find(ct, { _id: change.id }))) continue
        await getCollaborationService().delete(
          getContentCollaborationRoomId(change.contentType, change.id)
        )
      }
    },
  }),
  defineSubscription({
    id: 'rakun.media.cleanup',
    event: MediaChanged,
    mode: 'durable',
    async handle(event, { db, signal }) {
      for (const object of event.data.obsoleteObjects) {
        signal.throwIfAborted()
        const referenced = await db.find(Media, {
          $or: [
            { key: object.key },
            { previewKey: object.key },
            { 'sizes.key': object.key },
            { 'sources.key': object.key },
          ],
        } as never)
        if (!referenced)
          await deleteMediaStorage({ mediaItems: [object], traceName: 'media.cleanup' })
      }
    },
  }),
  defineSubscription({
    id: 'rakun.media.revalidate',
    event: MediaChanged,
    mode: 'durable',
    async handle(event, { db, signal }) {
      for (const dependency of event.data.dependencies) {
        signal.throwIfAborted()
        const ct = getContentTypeByName(dependency.contentType)
        if (!ct || !(await db.find(ct, { _id: dependency.id }))) continue
        const routes = await db.list(RouteMap, {
          filter: { contentType: dependency.contentType, contentTypeId: dependency.id },
          options: { limit: 'all' },
        })
        for (const route of routes.items) await revalidatePath(route.path)
      }
    },
  }),
  ...builtinEvents
    .filter((event) => event !== OperationLifecycle)
    .map((definition) =>
      defineSubscription({
        id: `rakun.audit.${definition.type}`,
        event: definition as EventDefinition,
        mode: 'durable',
        async handle(event) {
          await getEventLogService().record({
            type: event.type,
            category: 'domain',
            outcome: 'success',
            actor: event.actor,
            resource: event.resource,
            correlationId: event.correlationId,
            deduplicationKey: `domain:${event.id}`,
            data: auditSummary(event),
          })
        },
      })
    ),
]
