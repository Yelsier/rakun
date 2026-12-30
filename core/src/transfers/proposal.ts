import { createHash } from 'node:crypto'
import type { Db, Document } from 'mongodb'
import type ContentType from '../lib/ContentType'
import type { MongoOperationContext } from '../orm/mongoContext'
import { getContentTypeByName } from '../lib/Registry'
import { getOwnershipTransferPermission } from '../lib/Permissions'
import { supportsOwnership } from '../lib/ownership'
import { getAppErrorShape, throwAppError } from '../lib/errors'
import { spaceFilter } from '../tenants/context'
import { parseId } from '../orm/utils/parseId'
import { transformStringToObjectIds } from '../orm/utils/transformStringToObjectIds'
import { transformObjectIdsToStrings as decode } from '../orm/utils/transformObjectIdsToStrings'
import { invalidateTransfers } from './persistence'
import { currentPackage, isMove } from './package'

export const encode = (value: Document): Document => transformStringToObjectIds(value)

export const typeFor = (name: string) => {
  const ct = getContentTypeByName(name)
  if (!ct || !supportsOwnership(ct) || !getOwnershipTransferPermission(ct))
    throwAppError('FORBIDDEN')
  return ct
}
export const sameOwner = (a: Document, b: Document) =>
  a.type === b.type && String(a.id) === String(b.id)
export const summary = (raw: Document) => {
  const p = decode(raw)
  return {
    id: String(p._id),
    contentType: p.contentType,
    familyId: String(p.familyId),
    tenantId: p.tenantId ? String(p.tenantId) : undefined,
    destinationTenantId: p.destinationTenantId,
    manifest: p.manifest,
    requestedBy: String(p.requestedBy),
    recipient: p.recipient,
    sourceOwner: p.sourceOwner,
    status: p.status,
    version: p.version,
    documentIds: p.documentIds.map(String),
    createdAt: new Date(p.createdAt).toISOString(),
    resolvedAt: p.resolvedAt ? new Date(p.resolvedAt).toISOString() : undefined,
    acceptedBy: p.acceptedBy ? String(p.acceptedBy) : undefined,
  }
}
export const family = async (
  db: Db,
  ct: ContentType,
  id: string,
  tenantId?: string,
  context?: MongoOperationContext
) => {
  const documents = await db
    .collection(ct.name)
    .find(
      encode({ ...spaceFilter(tenantId), $or: [{ _id: id }, { _localeVariantGroupId: id }] }),
      context
    )
    .sort({ _id: 1 })
    .toArray()
  // Trashed and unpublished variants participate as well. A family must have
  // one space and one owner; malformed imports fail closed.
  if (
    !documents.length ||
    documents.some((d) => !sameOwner(d.owner ?? {}, documents[0]!.owner ?? {}))
  )
    throwAppError('CONFLICT', { key: 'TRANSFER_FAMILY_UNAVAILABLE' })
  return documents
}
export const stable = (value: any): any => {
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return value.map(stable)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, stable(value[key])])
    )
  return value
}
export const versionOf = async (
  db: Db,
  documents: Document[],
  ct: ContentType,
  familyId: string,
  context?: MongoOperationContext
) => {
  const assignments = await db
    .collection('RouteLocaleVariant')
    .find({ contentType: ct.name, groupId: parseId(familyId) }, context)
    .sort({ _id: 1 })
    .toArray()
  return createHash('sha256')
    .update(JSON.stringify(stable(decode({ documents, assignments }))))
    .digest('hex')
}
export const currentProposal = async (db: Db, p: Document, context?: MongoOperationContext) => {
  if (p.status !== 'pending') return { p, documents: [] as Document[] }
  if (isMove(p)) {
    const pack = await currentPackage(db, p, context)
    if (pack) return { p, documents: pack.entries.map((entry) => entry.document), pack }
    await invalidateTransfers(db, { _id: p._id }, context)
    return {
      p: { ...p, status: 'invalidated', resolvedAt: new Date() },
      documents: [] as Document[],
    }
  }
  const ct = typeFor(p.contentType)
  let documents: Document[] = []
  let version: string | undefined
  try {
    documents = await family(
      db,
      ct,
      String(p.familyId),
      p.tenantId ? String(p.tenantId) : undefined,
      context
    )
    version = await versionOf(db, documents, ct, String(p.familyId), context)
  } catch (error) {
    if (getAppErrorShape(error)?.key !== 'CONFLICT') throw error
  }
  if (version !== p.version) {
    await invalidateTransfers(db, { _id: p._id }, context)
    return {
      p: (await db.collection('ContentTransfer').findOne({ _id: p._id }, context)) ?? {
        ...p,
        status: 'invalidated',
        resolvedAt: new Date(),
      },
      documents: [] as Document[],
    }
  }
  return { p, documents }
}
