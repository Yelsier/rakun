import { z } from 'zod'
import { defineEvent } from '../events/definitions'

const change = z.object({
  contentType: z.string(),
  id: z.string(),
  operation: z.enum(['created', 'saved', 'restored', 'published', 'withdrawn', 'deleted']),
})
const route = z.object({
  path: z.string(),
  contentType: z.string(),
  contentTypeId: z.string(),
  routeId: z.string(),
  languageId: z.string(),
  variantGroupId: z.string().optional(),
  tenantMappingId: z.string().optional(),
})
const notification = z.object({
  tenantId: z.string().optional(),
  userId: z.string(),
  authorId: z.string(),
  eventId: z.string(),
  kind: z.enum([
    'comment_mention',
    'review_requested',
    'review_approved',
    'review_changes_requested',
    'review_feedback',
    'redirect_enable_requested',
  ]),
  reviewId: z.string().optional(),
  contentType: z.string(),
  documentId: z.string(),
  text: z.string(),
})

export const ContentChanged = defineEvent({
  type: 'content.changed',
  version: 1,
  schema: z.object({ changes: z.array(change), previousRoutes: z.array(route) }),
})
export const RoutesChanged = defineEvent({
  type: 'routes.changed',
  version: 1,
  schema: z.object({ paths: z.array(z.string()) }),
})
export const CommentsCreated = defineEvent({
  type: 'comments.created',
  version: 1,
  schema: z.object({ ids: z.array(z.string()), notifications: z.array(notification) }),
})
export const ReviewsChanged = defineEvent({
  type: 'reviews.changed',
  version: 1,
  schema: z.object({ ids: z.array(z.string()), notifications: z.array(notification) }),
})
export const NotificationsRequested = defineEvent({
  type: 'manager.notifications.requested',
  version: 1,
  schema: z.object({ notifications: z.array(notification) }),
})
export const NotificationsChanged = defineEvent({
  type: 'manager.notifications.changed',
  version: 1,
  schema: z.object({}),
})
export const RealtimeInvalidated = defineEvent({
  type: 'manager.realtime.invalidated',
  version: 1,
  schema: z.object({ topics: z.array(z.string()) }),
})
export const MediaChanged = defineEvent({
  type: 'media.changed',
  version: 1,
  schema: z.object({
    ids: z.array(z.string()),
    // Private operational data, never projected into audit or API output.
    obsoleteObjects: z.array(z.object({ key: z.string(), access: z.enum(['public', 'private']) })),
    dependencies: z.array(z.object({ contentType: z.string(), id: z.string() })),
  }),
})
export const SecurityChanged = defineEvent({
  type: 'security.changed',
  version: 1,
  schema: z.object({ changes: z.array(change) }),
})
export const OperationLifecycle = defineEvent({
  type: 'system.operation',
  version: 1,
  schema: z.object({
    operation: z.string(),
    phase: z.enum(['attempted', 'succeeded', 'failed']),
  }),
})

export const builtinEvents = [
  ContentChanged,
  RoutesChanged,
  CommentsCreated,
  ReviewsChanged,
  NotificationsRequested,
  NotificationsChanged,
  RealtimeInvalidated,
  MediaChanged,
  SecurityChanged,
  OperationLifecycle,
] as const
