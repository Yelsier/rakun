export type CollaborationRoomReference = {
  roomId: string
  resource: 'content' | 'template'
  contentType: string
  documentId?: string
  tenantId?: string
}

export const getContentCollaborationRoomId = (
  contentType: string,
  documentId: string,
) => `content:${encodeURIComponent(contentType)}:${encodeURIComponent(documentId)}`

export const getTemplateCollaborationRoomId = (contentType: string, tenantId?: string) =>
  `${tenantId ? `tenant:${encodeURIComponent(tenantId)}:` : ''}template:${encodeURIComponent(contentType)}`

export const getCollaborationRoomReferenceFromTopic = (
  topic: string,
): CollaborationRoomReference | null => {
  try {
    let value: unknown = JSON.parse(topic)
    let tenantId: string | undefined
    if (Array.isArray(value) && value[0] === 'tenant' && typeof value[1] === 'string') {
      tenantId = value[1]
      value = value.slice(2)
    }
    if (
      !Array.isArray(value) ||
      value[0] !== 'collaboration' ||
      (value[1] !== 'content' && value[1] !== 'template') ||
      typeof value[2] !== 'string' ||
      !value[2]
    ) {
      return null
    }

    if (value[1] === 'content') {
      if (typeof value[3] !== 'string' || !value[3]) return null
      return {
        roomId: getContentCollaborationRoomId(value[2], value[3]),
        resource: 'content',
        tenantId,
        contentType: value[2],
        documentId: value[3],
      }
    }

    return {
      roomId: getTemplateCollaborationRoomId(value[2], tenantId),
      resource: 'template',
      tenantId,
      contentType: value[2],
    }
  } catch {
    return null
  }
}
