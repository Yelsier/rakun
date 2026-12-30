import { withManagerSpace, getSpaceContext } from '../tenants/context'
import {
  getCollaborationRoomReferenceFromTopic,
  getCollaborationService,
  type CollaborationPresence,
  type CollaborationRoomReference,
} from '../collaboration'
import { throwAppError, getAppErrorStatusCode } from '../lib/errors'
import {
  getPlatform,
  parseRealtimePresenceBindings,
  parseRealtimeTopics,
  type RealtimeSubscriptionLifecycle,
} from '../platform'
import type { RakunRequestContext } from './context'
import { recordApiError } from './operations'
import { requireTemplateUpdate } from './routes/manager/template'
import { checkOwnership } from './utils/checkOwnership'
import { requireContentType } from './utils/requireContentType'

export type RealtimeSubscriptionAuthorization =
  | {
      ok: true
      topics: string[]
      lifecycle?: RealtimeSubscriptionLifecycle
    }
  | { ok: false; message: string; status: number }

const rejectRealtimeSubscription = async ({
  ctx,
  message,
  status,
}: {
  ctx: RakunRequestContext
  message: string
  status: number
}): Promise<RealtimeSubscriptionAuthorization> => {
  await recordApiError({
    name: 'manager.realtime.subscribe',
    ctx,
    error: new Error(message),
    statusCode: status,
    boundary: true,
  })

  return { ok: false, message, status }
}

const authorizeRealtimeSubscriptionImpl = async ({
  ctx,
  requestUrl,
}: {
  ctx: RakunRequestContext
  requestUrl: string | URL
}): Promise<RealtimeSubscriptionAuthorization> => {
  if (!ctx.user) {
    return await rejectRealtimeSubscription({
      ctx,
      message: 'Authentication required',
      status: 401,
    })
  }

  const topics = parseRealtimeTopics(requestUrl)
  if (!topics) {
    return await rejectRealtimeSubscription({
      ctx,
      message: 'Invalid realtime topic',
      status: 400,
    })
  }

  if (getPlatform().realtime.metadata.transport !== 'sse') {
    return await rejectRealtimeSubscription({
      ctx,
      message: 'SSE realtime is not configured',
      status: 409,
    })
  }

  const presenceBindings = parseRealtimePresenceBindings(requestUrl, topics)
  if (!presenceBindings) {
    return await rejectRealtimeSubscription({
      ctx,
      message: 'Invalid realtime presence binding',
      status: 400,
    })
  }

  try {
    for (const topic of topics) {
      const parts: unknown = JSON.parse(topic)
      const tenantId = Array.isArray(parts) && parts[0] === 'tenant' ? parts[1] : undefined
      if (tenantId !== getSpaceContext()?.tenantId) throwAppError('FORBIDDEN', { reason: 'Realtime topic belongs to another space' })
      const reference = getCollaborationRoomReferenceFromTopic(topic)
      if (!reference) continue
      const contentType = requireContentType(reference.contentType)
      if (reference.resource === 'content') await checkOwnership({ ctx, contentType, id: reference.documentId!, permission: 'readAny' })
      else requireTemplateUpdate(contentType, ctx)
    }
  } catch (error) {
    return rejectRealtimeSubscription({ ctx, message: 'Realtime subscription not authorized', status: getAppErrorStatusCode(error) ?? 403 })
  }
  if (!presenceBindings.length) return { ok: true, topics }

  const references = presenceBindings.map(({ topic, clientId }) => ({
    clientId,
    topic,
    reference: getCollaborationRoomReferenceFromTopic(topic),
  }))
  const resolvedReferences = references.filter(
    (
      value,
    ): value is typeof value & { reference: CollaborationRoomReference } =>
      value.reference !== null,
  )
  if (resolvedReferences.length !== references.length) {
    return await rejectRealtimeSubscription({
      ctx,
      message: 'Invalid collaboration presence topic',
      status: 400,
    })
  }

  try {
    for (const { reference } of resolvedReferences) {
      const contentType = requireContentType(reference.contentType)
      if (reference.resource === 'content') {
        await checkOwnership({
          ctx,
          contentType,
          id: reference.documentId ?? '',
          permission: 'updateAny',
        })
      } else {
        if (!contentType.hasTemplate) {
          throwAppError('FEATURE_UNSUPPORTED', { feature: 'template' })
        }
        requireTemplateUpdate(contentType, ctx)
      }
    }
  } catch (error) {
    return await rejectRealtimeSubscription({
      ctx,
      message: 'Collaboration presence subscription not authorized',
      status: getAppErrorStatusCode(error) ?? 500,
    })
  }

  const user = ctx.getUser()
  const connectionId = getPlatform().crypto.randomUUID()
  const updateConnections = async (active: boolean) => withManagerSpace(ctx, async (current) => {
    if (active) for (const { reference } of resolvedReferences) {
      const ct = requireContentType(reference.contentType)
      if (reference.resource === 'content') await checkOwnership({ ctx: current, contentType: ct, id: reference.documentId!, permission: 'updateAny' })
      else requireTemplateUpdate(ct, current)
    }
    const service = getCollaborationService()
    await Promise.all(
      resolvedReferences.map(async ({ clientId, topic, reference }) => {
        const participant: CollaborationPresence = {
          clientId,
          userId: user._id,
          user: user.user,
          name: user.name,
          avatar:
            user.avatarUrl || user.avatarPreviewUrl
              ? {
                  url: user.avatarUrl,
                  previewUrl: user.avatarPreviewUrl,
                }
              : null,
        }
        const changed = await service.setPresenceConnection({
          roomId: reference.roomId,
          connectionId,
          participant,
          active,
        })
        if (changed) getPlatform().realtime.publish(topic)
      }),
    )
  })

  await updateConnections(true)

  const updateConnectionsInBackground = (active: boolean) => {
    void updateConnections(active).catch((error) =>
      recordApiError({
        name: 'manager.realtime.subscribe',
        ctx,
        error,
        statusCode: 500,
        boundary: true,
      }).catch(() => undefined),
    )
  }

  return {
    ok: true,
    topics,
    lifecycle: {
      heartbeat: () => {
        updateConnectionsInBackground(true)
      },
      close: () => {
        updateConnectionsInBackground(false)
      },
    },
  }
}

export const authorizeRealtimeSubscription = async (args: {
  ctx: RakunRequestContext
  requestUrl: string | URL
}): Promise<RealtimeSubscriptionAuthorization> => {
  let context = args.ctx
  try {
    // Native EventSource cannot send the manager's tenant header. The query
    // selects a space only; withManagerSpace still resolves its current authority.
    const url = new URL(args.requestUrl, 'http://rakun.local')
    const header = args.ctx.req?.headers?.['x-rakun-tenant']
    const tenantId =
      args.ctx.tenantId ??
      (Array.isArray(header) ? header[0] : header) ??
      url.searchParams.get('tenantId') ??
      undefined
    context = { ...args.ctx, auditContext: args.ctx.auditContext ?? args.ctx, tenantId }
    return await withManagerSpace(context, (ctx) =>
      authorizeRealtimeSubscriptionImpl({ ...args, ctx })
    )
  } catch (error) {
    return rejectRealtimeSubscription({
      ctx: context,
      message: 'Realtime subscription not authorized',
      status: getAppErrorStatusCode(error) ?? 403,
    })
  }
}
