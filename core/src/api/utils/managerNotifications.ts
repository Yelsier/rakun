import { getSpaceContext } from '../../tenants/context'
import { getCommandScope } from '../../commands/context'
import { ManagerNotification, ManagerUser } from '../../internal-content-types'
import { getCommandDatabase as getMongoService } from '../../commands/context'
import { getPlatform, managerNotificationsRealtimeTopic } from '../../platform'
import { relation } from './reviews'

export type ManagerNotificationKind =
  | 'comment_mention'
  | 'review_requested'
  | 'review_approved'
  | 'review_changes_requested'
  | 'review_feedback'
  | 'redirect_enable_requested'

export const createManagerNotification = async ({
  userId,
  authorId,
  eventId,
  kind,
  reviewId,
  contentType,
  documentId,
  text,
}: {
  userId: string
  authorId: string
  eventId: string
  kind: ManagerNotificationKind
  reviewId?: string
  contentType: string
  documentId: string
  text: string
}) => {
  if (userId === authorId) return null

  const scope = getCommandScope()
  if (scope) {
    scope.notifications.push({
      ...(getSpaceContext()?.tenantId ? { tenantId: getSpaceContext()!.tenantId! } : {}),
      userId,
      authorId,
      eventId,
      kind,
      ...(reviewId ? { reviewId } : {}),
      contentType,
      documentId,
      text,
    })
    return null
  }
  const db = await getMongoService()
  const notification = await db.create(
    ManagerNotification,
    {
      _type: ManagerNotification.name,
      user: relation(ManagerUser.name, userId),
      author: relation(ManagerUser.name, authorId),
      commentId: eventId,
      sourceEventId: `legacy:${eventId}`,
      kind,
      reviewId,
      contentType,
      documentId,
      text,
      read: false,
      createdBy: authorId,
      updatedBy: authorId,
    },
    { actorId: authorId }
  )
  getPlatform().realtime.publish(managerNotificationsRealtimeTopic())
  return notification
}
