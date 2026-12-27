import type { Db, Document } from 'mongodb'
import type { MongoOperationContext } from '../orm/mongoContext'
import { getContentPermission, hasPermissions } from '../lib/Permissions'
import { throwAppError } from '../lib/errors'
import { getLocaleVariantGroupId } from '../lib/localeVariants'
import { getPersistedUniqueGroups } from '../lib/routeableContent'
import { composeTemplateModules } from '../lib/templateComposition'
import { parsePreviewData } from '../api/utils/previewData'
import { sanitizeManagerOutput } from '../api/utils/sanitizeManagerOutput'
import { parseId } from '../orm/utils/parseId'
import { transformObjectIdsToStrings as decode } from '../orm/utils/transformObjectIdsToStrings'
import { recordContentVersion } from '../orm/versions'
import { createMongoEventRepository } from '../events/mongo'
import { getEventService } from '../events'
import { RoutesChanged, RealtimeInvalidated } from '../commands/events'
import { collaborationRealtimeTopic, localeVariantsRealtimeTopic } from '../platform'
import { spaceFilter } from '../tenants/context'
import { actor, canEdit, requireTransfer } from './authority'
import { encode, typeFor } from './proposal'
import {
  digest,
  destinationSpace,
  identity,
  mapReferences,
  type DependencyPackage,
  type PackageDocument,
} from './package'
import { remapMedia, deliverPreparedFiles, type PackageFile } from './files'
import { invalidateTransfers, transferAudit } from './persistence'

export const SOURCE_ARCHIVE = 'RakunMovedContent'
export const destinationId = (p: Document, contentType: string, id: unknown) =>
  digest([String(p._id), contentType, String(id)]).slice(0, 24)

export const authorizeSourcePackage = async (
  db: Db,
  p: Document,
  pack: DependencyPackage,
  context?: MongoOperationContext,
  preview = false
) => {
  const tenantId = p.tenantId?.toString()
  const sender = await actor(db, String(p.requestedBy), tenantId, context)
  for (const entry of pack.entries) {
    const ct = typeFor(entry.contentType)
    requireTransfer(sender, ct)
    if (!canEdit(sender, ct, entry.document, tenantId)) throwAppError('FORBIDDEN')
  }
}

export const destinationDocument = async (
  db: Db,
  p: Document,
  pack: DependencyPackage,
  entry: PackageDocument,
  roleId?: string,
  actorId?: string,
  context?: MongoOperationContext
) => {
  const ct = typeFor(entry.contentType)
  const original = decode(entry.document)
  const source: Document = { ...original }
  const template = pack.templates.find((t) => t.contentType === ct.name)
  if (template?.payload) {
    source._iterator = composeTemplateModules(
      parsePreviewData(template.payload) as unknown[],
      source._iterator ?? [],
      source._templateOrder
    ).map(({ module }) => {
      const { templateBefore: _, ...value } = module as Document
      return value
    })
  }
  const remapped = await mapReferences(
    db,
    ct,
    source,
    (ref) => {
      const entry = p.manifest.find(
        (e: Document) => e.contentType === ref.contentType && String(e.sourceId) === ref.id
      )
      if (!entry) throwAppError('CONFLICT', { key: 'TRANSFER_REFERENCE_UNAVAILABLE' })
      return String(entry.destinationId)
    },
    context
  )
  const imageUrls = (value: any): any => {
    if (!value || typeof value !== 'object' || value instanceof Date) return value
    if (Array.isArray(value)) return value.map(imageUrls)
    const result = Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, imageUrls(item)])
    )
    if (value.type === 'image' && value.mediaId) {
      const entry = p.manifest.find(
        (e: Document) => e.contentType === 'Media' && String(e.destinationId) === value.mediaId
      )
      const media = pack.entries.find(
        (e) => e.contentType === 'Media' && String(e.document._id) === String(entry?.sourceId)
      )
      const file = (p.files as PackageFile[]).find(
        (f) => f.sourceKey === media?.document.key && f.sourceAccess === media?.document.access
      )
      if (!file?.url) throwAppError('CONFLICT', { key: 'TRANSFER_FILE_UNAVAILABLE' })
      result.src = preview ? file.url : file.destinationUrl
    }
    return result
  }
  const portable = imageUrls(remapped) as Document
  // Only consumer fields and portable content metadata cross the boundary.
  // Editorial decisions, revision tokens, history and comments keep source IDs.
  const result: Document = {
    ...Object.fromEntries(Object.keys(ct.fields).map((key) => [key, portable[key]])),
    _id: destinationId(p, ct.name, original._id),
    _type: ct.name,
    _schemaVersion: ct.schemaVersion,
    // Media/folders have no editorial publication workflow. Their original
    // access mode is preserved; public binaries are delivered only after commit.
    ...(!['Media', 'MediaFolder'].includes(ct.name) ? { _visibility: 'draft' } : {}),
    _revision: 1,
    _trashed: false,
    owner: decode(p.recipient),
    ...(destinationSpace(p) ? { tenantId: destinationSpace(p) } : {}),
    createdBy: original.createdBy,
    createdAt: original.createdAt,
    updatedBy: actorId,
    updatedAt: new Date(p.createdAt),
    ...(roleId ? { _editorialRoleId: roleId } : {}),
    ...(original._localeVariantGroupId
      ? {
          _localeVariantGroupId: destinationId(p, ct.name, original._localeVariantGroupId),
          _localeVariantRole: original._localeVariantRole,
          _localeVariantName: original._localeVariantName,
        }
      : {}),
    ...(remapped._bindings ? { _bindings: remapped._bindings } : {}),
  }
  if (ct.name === 'MediaFolder') {
    // Copies live below a transfer-specific namespace, preserving the relative
    // source hierarchy while avoiding collisions with existing gallery folders.
    result.path = `transfers/${String(p._id)}/${String(original.path).replace(/^\/+/, '')}`
  }
  return sanitizeManagerOutput(
    ct.name === 'Media' ? remapMedia(result, p.files as PackageFile[]) : result,
    ct
  )
}

export const commitMove = async (
  db: Db,
  p: Document,
  pack: DependencyPackage,
  userId: string,
  roleId: string,
  context: MongoOperationContext
) => {
  await authorizeSourcePackage(db, p, pack, context)
  const destination = await actor(
    db,
    userId,
    destinationSpace(p),
    context,
    Boolean(destinationSpace(p))
  )
  const results: { entry: PackageDocument; document: Document }[] = []
  for (const entry of pack.entries) {
    const ct = typeFor(entry.contentType)
    requireTransfer(destination, ct)
    const own = getContentPermission(ct, 'own')
    if (!own || !hasPermissions(destination, [own])) throwAppError('FORBIDDEN')
    const document = await destinationDocument(db, p, pack, entry, roleId, userId, context)
    ct.getInputSchema().parse(document)
    for (const fields of getPersistedUniqueGroups(ct.name, ct.uniques)) {
      const filter = Object.fromEntries(fields.map((key) => [key, document[key] ?? null]))
      if (
        await db
          .collection(ct.name)
          .findOne(encode({ ...filter, ...spaceFilter(destinationSpace(p)) }), context)
      )
        throwAppError('CONFLICT', { key: 'TRANSFER_DESTINATION_CONFLICT' })
    }
    results.push({ entry, document })
  }
  for (const { entry, document } of results) {
    const ct = typeFor(entry.contentType)
    const encoded = encode(
      Object.fromEntries(Object.entries(document).filter(([, v]) => v !== undefined))
    )
    await db.collection(ct.name).insertOne(encoded as never, context)
    if (ct.versioning)
      await recordContentVersion(
        db,
        ct,
        {
          operation: 'create',
          actorId: userId,
          before: null,
          after: encoded,
          revision: 1,
        },
        context
      )
  }
  // Locale identities are copied, but no public assignment is activated while
  // the result is a draft. Publishing uses the ordinary destination workflow.
  for (const a of pack.assignments) {
    await db.collection('RouteLocaleVariant').insertOne(
      {
        ...a,
        _id: parseId(destinationId(p, 'RouteLocaleVariant', a._id)),
        tenantId: destinationSpace(p) ? parseId(destinationSpace(p)!) : null,
        groupId: parseId(destinationId(p, a.contentType, a.groupId)),
        documentId: parseId(destinationId(p, a.contentType, a.documentId)),
        assignmentToken: crypto.randomUUID(),
      },
      context
    )
  }
  const events = createMongoEventRepository(db, context)
  const paths = new Set<string>()
  for (const entry of pack.entries.filter((e) => e.action === 'move')) {
    const document = entry.document
    const id = String(document._id)
    await events.lockScheduleResource({ type: entry.contentType, id })
    const schedules = await db
      .collection('_rakun_schedules')
      .find({ 'resource.type': entry.contentType, 'resource.id': id }, context)
      .toArray()
    for (const schedule of schedules) {
      await db.collection('_rakun_schedules').updateOne(
        { _id: schedule._id },
        {
          $set: { state: 'cancelled', updatedAt: new Date() },
          $inc: { revision: 1 },
          $unset: { nextAt: '' },
        },
        context
      )
      await db.collection('_rakun_task_jobs').updateMany(
        { scheduleId: schedule._id, state: 'pending' },
        {
          $set: { state: 'cancelled', finishedAt: new Date() },
        },
        context
      )
    }
    const routes = await db
      .collection('RouteMap')
      .find({ contentType: entry.contentType, contentTypeId: document._id }, context)
      .toArray()
    routes.forEach((route) => paths.add(route.path))
    await db
      .collection('RouteMap')
      .deleteMany({ contentType: entry.contentType, contentTypeId: document._id }, context)
    await db
      .collection('RouteLocaleVariant')
      .deleteMany({ contentType: entry.contentType, documentId: document._id }, context)
    await db
      .collection('RouteLayoutModuleOverride')
      .deleteMany({ contentTypeId: document._id }, context)
    // The archive is a private operational collection, never a generic manager
    // content type. Original versions/comments/reviews retain source identities.
    await db.collection(SOURCE_ARCHIVE).insertOne(
      {
        _id: identity(entry.contentType, id) as never,
        contentType: entry.contentType,
        documentId: document._id,
        tenantId: p.tenantId ?? null,
        transferId: p._id,
        document,
      },
      context
    )
    await db.collection(entry.contentType).deleteOne({ _id: document._id }, context)
    await invalidateTransfers(
      db,
      {
        _id: { $ne: p._id },
        contentType: entry.contentType,
        familyId: parseId(getLocaleVariantGroupId(decode(document) as { _id: string })),
      },
      context
    )
  }
  await db.collection('ContentTransfer').updateOne(
    { _id: p._id },
    {
      $set: { _moveEffectsPending: true, paths: [...paths] },
    },
    context
  )
}

// Persisted handoff closes the MongoDB/external-effects boundary in both modes.
// Durable mode enqueues normal retryable subscriptions; inline delivery failure
// keeps this marker for a later operation. A crash between delivery and clearing
// can repeat idempotent invalidations, never the move or file preparation.
export const flushMoveEffects = async (db: Db) => {
  const pending = await db
    .collection('ContentTransfer')
    .find({ status: 'accepted', _moveEffectsPending: true })
    .limit(100)
    .toArray()
  for (const p of pending) {
    try {
      await deliverPreparedFiles(db, p)
      await getEventService().transaction(async (tx) => {
        if (p.paths?.length) await tx.emit(RoutesChanged, { paths: p.paths })
        const topics = new Set<string>()
        for (const entry of p.manifest as Document[]) {
          topics.add(localeVariantsRealtimeTopic(entry.contentType, p.tenantId?.toString()))
          topics.add(localeVariantsRealtimeTopic(entry.contentType, destinationSpace(p)))
          topics.add(
            collaborationRealtimeTopic(
              'content',
              entry.contentType,
              String(entry.sourceId),
              p.tenantId?.toString()
            )
          )
          topics.add(
            collaborationRealtimeTopic(
              'content',
              entry.contentType,
              String(entry.destinationId),
              destinationSpace(p)
            )
          )
        }
        await tx.emit(RealtimeInvalidated, { topics: [...topics] })
      })
      await db
        .collection('ContentTransfer')
        .updateOne({ _id: p._id }, { $unset: { _moveEffectsPending: '' } })
      await transferAudit(db, 'effects.succeeded', p)
    } catch {
      await transferAudit(db, 'effects.failed', p)
    }
  }
}
