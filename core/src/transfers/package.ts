import { createHash } from 'node:crypto'
import type { Db, Document } from 'mongodb'
import type ContentType from '../lib/ContentType'
import type { AnyFieldLike } from '../lib/fields/Field'
import type { MongoOperationContext } from '../orm/mongoContext'
import { getContentTypeByName, getContentTypes } from '../lib/Registry'
import { supportsOwnership } from '../lib/ownership'
import { getAppErrorShape, throwAppError } from '../lib/errors'
import { getLocaleVariantGroupId } from '../lib/localeVariants'
import { composeTemplateModules } from '../lib/templateComposition'
import { parsePreviewData } from '../api/utils/previewData'
import { spaceFilter } from '../tenants/context'
import { parseId } from '../orm/utils/parseId'
import { transformObjectIdsToStrings as decode } from '../orm/utils/transformObjectIdsToStrings'
import { encode, family, stable, typeFor } from './proposal'

export const MAX_PACKAGE_DOCUMENTS = 100
export const referenceTypes = new Set([
  'ContentTemplate',
  'TemplateContent',
  'RouteLayoutModule',
  'RouteLayoutModuleOverride',
  'TenantRouteMapping',
])
export const packageTypes = () =>
  getContentTypes().filter((ct) => supportsOwnership(ct) || referenceTypes.has(ct.name))
export const identity = (name: string, id: unknown) => `${name}:${String(id)}`
export const digest = (value: unknown) =>
  createHash('sha256')
    .update(JSON.stringify(stable(decode(value))))
    .digest('hex')
export const isMove = (p: Document) =>
  p.destinationTenantId !== undefined &&
  String(p.destinationTenantId ?? '') !== String(p.tenantId ?? '')
export const destinationSpace = (p: Document): string | undefined =>
  (isMove(p) ? p.destinationTenantId : p.tenantId)?.toString()

type Reference = { contentType: string; id: string }
// Use the schema for bare ContentReference IDs, and inspect persisted relation,
// module and link shapes for references inside embedded and translated values.
// Rewriting uses the same traversal as discovery; metadata/ordinary text is never
// globally replaced merely because it looks like an identifier.
export const mapReferences = async (
  db: Db,
  ct: ContentType,
  raw: Document,
  map: (reference: Reference) => string,
  context?: MongoOperationContext
): Promise<Document> => {
  const document = decode(raw)
  const target = (contentType: string, id: unknown) => {
    if (typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id))
      throwAppError('CONFLICT', { key: 'TRANSFER_REFERENCE_UNAVAILABLE' })
    return map({ contentType, id })
  }
  const walk = async (value: any, current: ContentType, field?: AnyFieldLike): Promise<any> => {
    if (value == null || value instanceof Date) return value
    if (value?._tag === 'Translatable') {
      const result: Document = { _tag: 'Translatable' }
      for (const [key, nested] of Object.entries(value))
        if (key !== '_tag') result[key] = await walk(nested, current, field)
      return result
    }
    if (field?.meta.type === 'ContentReference') {
      const name = (field.meta as unknown as { contentType: string }).contentType
      return Array.isArray(value) ? value.map((id) => target(name, id)) : target(name, value)
    }
    if (Array.isArray(value)) {
      const result = []
      for (const entry of value) {
        const list = field as AnyFieldLike & {
          field?: AnyFieldLike
          fields?: { name: string; field: AnyFieldLike }[]
        }
        if (list?.fields && entry?.name) {
          const entryField = list.fields.find((item) => item.name === entry.name)?.field
          if (!entryField) throwAppError('CONFLICT', { key: 'TRANSFER_MODULE_UNAVAILABLE' })
          result.push({ ...entry, value: await walk(entry.value, current, entryField) })
        } else result.push(await walk(entry, current, list?.field))
      }
      return result
    }
    if (typeof value !== 'object') return value
    const result = { ...value }
    const relationName =
      value.contentType ??
      (field?.meta as { contentType?: string } | undefined)?.contentType ??
      current.name
    if (value.type === 'existing' || value.type === 'self')
      result._id = target(relationName, value._id)
    if (value.moduleId) result.moduleId = target(relationName, value.moduleId)
    if (value.type === 'image' && value.mediaId) result.mediaId = target('Media', value.mediaId)
    if (value.routeId && value.contentTypeId) {
      const route = await db.collection('Route').findOne({ _id: parseId(value.routeId) }, context)
      if (!route) throwAppError('CONFLICT', { key: 'TRANSFER_REFERENCE_UNAVAILABLE' })
      result.contentTypeId = target(route.contentType, value.contentTypeId)
    }
    if (value.type === 'new') {
      const embedded =
        (field as AnyFieldLike & { contentType?: ContentType })?.contentType ??
        getContentTypeByName(value.data?._type ?? relationName)
      if (!embedded) throwAppError('CONFLICT', { key: 'TRANSFER_MODULE_UNAVAILABLE' })
      result.data = await walk(value.data, embedded)
    }
    for (const [key, nested] of Object.entries(value)) {
      if (
        [
          'owner',
          'tenantId',
          '_editorialRoleId',
          'createdBy',
          'updatedBy',
          '_id',
          '_localeVariantGroupId',
          'contentTypeId',
          'moduleId',
        ].includes(key)
      )
        continue
      if (key === 'data' && value.type === 'new') continue
      if (key === 'mediaId' && value.type === 'image') continue
      if (key === 'posterMediaId' && nested) result[key] = target('Media', nested)
      else if (
        (key === 'folderId' || (key === 'parentId' && current.name === 'MediaFolder')) &&
        nested
      )
        result[key] = target('MediaFolder', nested)
      else if (key === 'pageId' && current.name === 'TenantRouteMapping' && nested)
        result[key] = target('Page', nested)
      else result[key] = await walk(nested, current, current.fields[key])
    }
    return result
  }
  return walk(document, ct)
}

export type PackageDocument = { contentType: string; document: Document; action: 'move' | 'copy' }
export type DependencyPackage = {
  entries: PackageDocument[]
  assignments: Document[]
  templates: Document[]
  version: string
}

export const buildPackage = async (
  db: Db,
  p: Document,
  context?: MongoOperationContext
): Promise<DependencyPackage> => {
  const tenantId = p.tenantId?.toString()
  const rootType = typeFor(p.contentType)
  const roots = await family(db, rootType, String(p.familyId), tenantId, context)
  const rootIds = new Set(roots.map((d) => identity(rootType.name, d._id)))
  const entries = new Map<string, PackageDocument>()
  const assignments: Document[] = []
  const templates = new Map<string, Document>()
  const queue = roots.map((document) => ({
    contentType: rootType.name,
    document,
    action: 'move' as const,
  })) as PackageDocument[]
  while (queue.length) {
    const entry = queue.shift()!
    const key = identity(entry.contentType, entry.document._id)
    if (entries.has(key)) continue
    entries.set(key, entry)
    if (entries.size > MAX_PACKAGE_DOCUMENTS)
      throwAppError('CONFLICT', { key: 'TRANSFER_PACKAGE_LIMIT' })
    const ct = typeFor(entry.contentType)
    const d = decode(entry.document)
    const groupId = getLocaleVariantGroupId(d as { _id: string })
    const variants = await family(db, ct, groupId, tenantId, context)
    for (const variant of variants)
      if (!entries.has(identity(ct.name, variant._id)))
        queue.push({ contentType: ct.name, document: variant, action: entry.action })
    if (!assignments.some((a) => a.contentType === ct.name && String(a.groupId) === groupId))
      assignments.push(
        ...(await db
          .collection('RouteLocaleVariant')
          .find({ contentType: ct.name, groupId: parseId(groupId) }, context)
          .sort({ _id: 1 })
          .toArray())
      )
    // Materialize the source template in the copied content. The destination's
    // own shared template remains independently configured by that space.
    if (ct.hasTemplate && !templates.has(ct.name)) {
      const template = await db
        .collection('ContentTemplate')
        .findOne(encode({ contentType: ct.name, ...spaceFilter(tenantId) }), context)
      templates.set(ct.name, template ?? { contentType: ct.name, missing: true })
    }
    const template = templates.get(ct.name)
    if (template?.payload) {
      const modules = parsePreviewData(template.payload)
      if (!Array.isArray(modules)) throwAppError('CONFLICT', { key: 'TRANSFER_MODULE_UNAVAILABLE' })
      d._iterator = composeTemplateModules(modules, d._iterator ?? [], d._templateOrder).map(
        ({ module }) => module
      )
    }
    const refs: Reference[] = []
    await mapReferences(
      db,
      ct,
      d,
      (ref) => {
        refs.push(ref)
        return ref.id
      },
      context
    )
    for (const ref of refs) {
      // System/configuration records are never copied under a content grant.
      const target = typeFor(ref.contentType)
      if (entries.has(identity(target.name, ref.id))) continue
      const document = await db
        .collection(target.name)
        .findOne(encode({ _id: ref.id, ...spaceFilter(tenantId) }), context)
      if (!document) throwAppError('CONFLICT', { key: 'TRANSFER_REFERENCE_UNAVAILABLE' })
      queue.push({ contentType: target.name, document, action: 'copy' })
    }
  }
  // Copies stay at source, so even a copied dependency cannot retain a link to
  // a root that will disappear. Resolve those inbound references before moving.
  for (const ct of packageTypes()) {
    const cursor = db.collection(ct.name).find({}, context)
    for await (const document of cursor) {
      if (rootIds.has(identity(ct.name, document._id))) continue
      let broken = false
      const inspect = (ref: Reference) => {
        if (rootIds.has(identity(ref.contentType, ref.id))) broken = true
        return ref.id
      }
      if (ct.name === 'ContentTemplate' && document.payload) {
        const target = getContentTypeByName(document.contentType)
        if (target)
          await mapReferences(
            db,
            target,
            { _iterator: parsePreviewData(document.payload) },
            inspect,
            context
          )
      } else await mapReferences(db, ct, document, inspect, context)
      if (broken) throwAppError('CONFLICT', { key: 'TRANSFER_INBOUND_REFERENCES' })
    }
  }
  const result = [...entries.values()].sort((a, b) =>
    identity(a.contentType, a.document._id).localeCompare(identity(b.contentType, b.document._id))
  )
  const templateRecords = [...templates.values()].sort((a, b) =>
    a.contentType.localeCompare(b.contentType)
  )
  return {
    entries: result,
    assignments,
    templates: templateRecords,
    version: digest({ entries: result, assignments, templates: templateRecords }),
  }
}

export const currentPackage = async (db: Db, p: Document, context?: MongoOperationContext) => {
  try {
    const pack = await buildPackage(db, p, context)
    return pack.version === p.packageVersion ? pack : null
  } catch (error) {
    if (getAppErrorShape(error)?.key === 'CONFLICT') return null
    throw error
  }
}
