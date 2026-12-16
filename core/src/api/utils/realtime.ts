import { publishCommandTopic } from '../../commands/realtime'
import {
  collaborationRealtimeTopic,
  contentCommentsRealtimeTopic,
  contentVersionsRealtimeTopic,
  localeVariantsRealtimeTopic,
  managerNotificationsRealtimeTopic,
} from '../../platform'

export const publishLocaleVariantChanges = (contentType: string): void => {
  publishCommandTopic(localeVariantsRealtimeTopic(contentType))
  publishCommandTopic(contentVersionsRealtimeTopic(contentType))
}

export const publishDeletedContentChanges = (
  contentType: string,
  documentIds: readonly string[]
): void => {

  for (const documentId of documentIds) {
    publishCommandTopic(collaborationRealtimeTopic('content', contentType, documentId))
    publishCommandTopic(contentCommentsRealtimeTopic(contentType, documentId))
  }

  publishCommandTopic(managerNotificationsRealtimeTopic())
}
