import { getPermissionContextSpaceId } from '../lib/permissionContext'
export const createRealtimeTopic = (...parts: Array<string | number | null | undefined>): string =>
  JSON.stringify(parts)

const scopedTopic = (tenantId: string | undefined, ...parts: Array<string | number | null | undefined>) =>
  tenantId ? createRealtimeTopic('tenant', tenantId, ...parts) : createRealtimeTopic(...parts)

export const collaborationRealtimeTopic = (
  resource: 'content' | 'template',
  contentType: string,
  documentId?: string,
  tenantId = getPermissionContextSpaceId()
): string => scopedTopic(tenantId, 'collaboration', resource, contentType, documentId)

export const localeVariantsRealtimeTopic = (contentType: string, tenantId = getPermissionContextSpaceId()): string =>
  scopedTopic(tenantId, 'locale-variants', contentType)

export const contentVersionsRealtimeTopic = (contentType: string, tenantId = getPermissionContextSpaceId()): string =>
  scopedTopic(tenantId, 'content-versions', contentType)

export const contentCommentsRealtimeTopic = (contentType: string, documentId: string, tenantId = getPermissionContextSpaceId()): string =>
  scopedTopic(tenantId, 'content-comments', contentType, documentId)

export const managerNotificationsRealtimeTopic = (tenantId = getPermissionContextSpaceId()): string =>
  scopedTopic(tenantId, 'manager-notifications')
