import type { Db } from 'mongodb'
import type ContentType from '../lib/ContentType'
import type { MongoOperationContext } from '../orm/mongoContext'
import { getContentTypeByName, getContentTypes } from '../lib/Registry'
import {
  getSpaceContext,
  supportsSpace,
  tenantsEnabled,
  spaceFilter,
  scopedFilter,
} from './context'
import { supportsOwnership } from '../lib/ownership'
import { throwAppError } from '../lib/errors'
import { parseId } from '../orm/utils/parseId'
import { transformStringToObjectIds } from '../orm/utils/transformStringToObjectIds'

export const prepareSpace = async (
  db: Db,
  ct: ContentType,
  data: Record<string, unknown>,
  context?: MongoOperationContext,
  restoring = false
): Promise<Record<string, unknown>> => {
  const scope = getSpaceContext()
  if (!supportsSpace(ct)) {
    if (data.tenantId !== undefined)
      throwAppError('FORBIDDEN', { reason: 'This resource cannot belong to a tenant' })
    return data
  }
  const tenantId = data.tenantId as string | undefined
  const space = scope?.tenantId ?? tenantId
  if (
    space &&
    (!tenantsEnabled() ||
      !(await db
        .collection('Tenant')
        .findOne({ _id: parseId(space), deleting: { $ne: true } }, context)))
  ) {
    throwAppError('FORBIDDEN', { reason: 'Tenant space is unavailable' })
  }
  if (scope && tenantId && tenantId !== scope.tenantId)
    throwAppError('FORBIDDEN', { reason: 'The destination differs from the active space' })
  if (['TenantRole', 'TenantMembership', 'TenantInvitation', 'TenantRouteMapping'].includes(ct.name) && !space)
    throwAppError('VALIDATION', {
      errors: [{ path: ['tenantId'], message: 'A tenant space is required' }],
    })
  const record: Record<string, unknown> = { ...data, ...(space ? { tenantId: space } : {}) }
  if (scope && supportsOwnership(ct) && !restoring) record._editorialRoleId = scope.user.role._id
  return record
}

// Validate references before persistence, including embedded modules and files.
// This also rejects guessed IDs which could otherwise become accessible through
// later population, private-media URLs or a publication task.
export const validateSpaceReferences = async (
  db: Db,
  ct: ContentType,
  data: Record<string, unknown>,
  tenantId?: string,
  context?: MongoOperationContext
) => {
  if (!getSpaceContext() && !tenantId) return
  const references = new Map<string, { ct: ContentType; id: string }>()
  const add = (name: unknown, id: unknown) => {
    const target = typeof name === 'string' ? getContentTypeByName(name) : undefined
    if (target && supportsSpace(target) && typeof id === 'string')
      references.set(`${name}:${id}`, { ct: target, id })
  }
  const walk = (value: unknown) => {
    if (!value || typeof value !== 'object' || value instanceof Date) return
    if (Array.isArray(value)) {
      value.forEach(walk)
      return
    }
    const item = value as Record<string, unknown>
    if (item.type === 'existing' || item.type === 'self') add(item.contentType ?? ct.name, item._id)
    if (item.moduleId) add(item.contentType, item.moduleId)
    for (const [key, nested] of Object.entries(item)) {
      if (['owner', 'tenantId', '_editorialRoleId'].includes(key)) continue
      if (key === 'posterMediaId') add('Media', nested)
      if (key === 'folderId' || (key === 'parentId' && ct.name === 'MediaFolder'))
        add('MediaFolder', nested)
      walk(nested)
    }
  }
  walk(data)
  const links: Record<string, unknown>[] = []
  const collectLinks = (v: unknown) => {
    if (!v || typeof v !== 'object' || v instanceof Date) return
    if (Array.isArray(v)) {
      v.forEach(collectLinks)
      return
    }
    const link = v as Record<string, unknown>
    if (typeof link.routeId === 'string' && typeof link.contentTypeId === 'string') links.push(link)
    Object.values(link).forEach(collectLinks)
  }
  collectLinks(data)
  for (const link of links) {
    const route = await db
      .collection('Route')
      .findOne({ _id: parseId(link.routeId as string) }, context)
    add(route?.contentType, link.contentTypeId)
  }
  for (const reference of references.values()) {
    const filter = scopedFilter(reference.ct, { _id: reference.id, ...spaceFilter(tenantId) })
    if (
      !(await db.collection(reference.ct.name).findOne(transformStringToObjectIds(filter), context))
    ) {
      throwAppError('FORBIDDEN', { reason: 'A related resource is unavailable in this space' })
    }
  }
}

export const guardTenantDeletion = async (
  db: Db,
  tenantId: string,
  context?: MongoOperationContext
) => {
  if (await db.collection('ContentTransfer').findOne({
    $or: [{ tenantId: parseId(tenantId) }, { destinationTenantId: parseId(tenantId) }],
    status: 'pending',
  }, context))
    throwAppError('CONFLICT', { key: 'TENANT_HAS_PENDING_TRANSFERS' })
  for (const ct of getContentTypes().filter(
    (ct) => supportsOwnership(ct) || ['ContentTemplate', 'TemplateContent'].includes(ct.name)
  )) {
    if (await db.collection(ct.name).findOne({ tenantId: parseId(tenantId) }, context)) {
      throwAppError('CONFLICT', { key: 'TENANT_HAS_CONTENT' })
    }
  }
}

export const assertTenantsCanDisable = async (db: Db) => {
  if (tenantsEnabled()) return
  if (await db.collection('ContentTransfer').findOne({
    $or: [{ tenantId: { $ne: null } }, { destinationTenantId: { $ne: null } }],
    status: 'pending',
  }))
    throwAppError('CONFLICT', { key: 'TENANT_TRANSFERS_PREVENT_DISABLE' })
  for (const ct of getContentTypes().filter(
    (ct) => supportsOwnership(ct) || ['ContentTemplate', 'TemplateContent'].includes(ct.name)
  )) {
    if (
      await db
        .collection(ct.name)
        .findOne({ $or: [{ tenantId: { $ne: null } }, { 'owner.type': 'tenant' }] })
    ) {
      throwAppError('CONFLICT', { key: 'TENANT_CONTENT_PREVENTS_DISABLE' })
    }
  }
}

export const validateManagerReferences = async (
  ct: ContentType,
  data: Record<string, unknown>,
  db: import('../orm/dbService').DBService
) => {
  const scope = getSpaceContext()
  if (!scope) return
  const walk = async (value: unknown): Promise<void> => {
    if (!value || typeof value !== 'object' || value instanceof Date) return
    if (Array.isArray(value)) {
      for (const item of value) await walk(item)
      return
    }
    const item = value as Record<string, unknown>
    const name = item.contentType ?? ct.name
    const target = typeof name === 'string' ? getContentTypeByName(name) : undefined
    const id = item.type === 'existing' || item.type === 'self' ? item._id : item.moduleId
    if (
      target &&
      supportsSpace(target) &&
      typeof id === 'string' &&
      !(await db.find(target, { _id: id }))
    )
      throwAppError('FORBIDDEN', { reason: 'A preview reference is unavailable in this space' })
    for (const nested of Object.values(item)) await walk(nested)
  }
  await walk(data)
}
