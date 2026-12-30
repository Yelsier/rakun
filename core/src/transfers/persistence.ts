import { getRakunBootstrapOptions } from '../bootstrapState'
import { recordEvent, type EventLogInput } from '../eventLog'
import { getContentTypeByName } from '../lib/Registry'
import { transformStringToObjectIds } from '../orm/utils/transformStringToObjectIds'
import type { Db, Document } from 'mongodb'
import type ContentType from '../lib/ContentType'
import type { MongoOperationContext } from '../orm/mongoContext'
import { supportsOwnership } from '../lib/ownership'
import { throwAppError } from '../lib/errors'
import { EVENT_LOG_COLLECTION } from '../eventLog/mongo'

export const TRANSFERS = 'ContentTransfer'
export const TRANSFER_FENCES = 'RakunOwnershipWriteFence'

// The local event is the atomic record. An application-supplied log adapter
// receives a retryable projection after commit, using its deduplication contract.
export const flushTransferAudits = async (db: Db) => {
  if (!getRakunBootstrapOptions()?.eventLog) return
  const pending = await db
    .collection(EVENT_LOG_COLLECTION)
    .find({ _transferAuditPending: true })
    .sort({ occurredAt: 1 })
    .limit(100)
    .toArray()
  for (const event of pending) {
    try {
      const { _id, _transferAuditPending, ...input } = event
      await recordEvent(input as EventLogInput)
      await db
        .collection(EVENT_LOG_COLLECTION)
        .updateOne({ _id }, { $unset: { _transferAuditPending: '' } })
    } catch {
      break
    } // Leave the committed record for a later projection retry.
  }
}

export const transferAudit = async (
  db: Db,
  type: string,
  proposal: Document,
  actorId?: string,
  context?: MongoOperationContext
) => {
  await db.collection(EVENT_LOG_COLLECTION).updateOne(
    { deduplicationKey: `ownership-transfer:${String(proposal._id)}:${type}` },
    {
      $setOnInsert: {
        ...(getRakunBootstrapOptions()?.eventLog ? { _transferAuditPending: true } : {}),
        type: `ownership.transfer.${type}`,
        category: 'content',
        severity: 'info',
        outcome: type.endsWith('.failed')
          ? 'failure'
          : type.endsWith('.attempted')
            ? 'pending'
            : 'success',
        occurredAt: new Date(),
        tags: [],
        ...(actorId ? { actor: { type: 'manager-user', id: actorId } } : {}),
        resource: { type: TRANSFERS, id: String(proposal._id) },
        data: {
          contentType: proposal.contentType,
          familyId: String(proposal.familyId),
          ...(proposal.tenantId ? { tenantId: String(proposal.tenantId) } : {}),
          ...(proposal.destinationTenantId !== undefined
            ? {
                destinationTenantId: proposal.destinationTenantId
                  ? String(proposal.destinationTenantId)
                  : null,
                documentCount: proposal.manifest?.length ?? 0,
                fileCount: proposal.files?.length ?? 0,
              }
            : {}),
        },
      },
    },
    { ...context, upsert: true }
  )
  if (!context?.session) await flushTransferAudits(db)
}

export const invalidateTransfers = async (
  db: Db,
  filter: Document,
  context?: MongoOperationContext
) => {
  // Claim individually so concurrent writers record each transition once.
  for (;;) {
    const proposal = await db
      .collection(TRANSFERS)
      .findOneAndUpdate(
        { ...filter, status: 'pending' },
        { $set: { status: 'invalidated', resolvedAt: new Date() } },
        { ...context, returnDocument: 'after' }
      )
    if (!proposal) break
    await transferAudit(db, 'invalidated', proposal, undefined, context)
  }
}

// Every supported ORM writer touches this fence before reading ownership, and
// keeps its token until it finishes. Acceptance requires no active writers and
// writes the same fence inside its transaction. This closes phantom-variant and
// standalone-writer races without imposing transactions on ordinary CMS work.
export const withOwnershipWrite = async <T>(
  db: Db,
  ct: ContentType,
  context: MongoOperationContext | undefined,
  run: () => Promise<T>
): Promise<T> => {
  if (
    !supportsOwnership(ct) &&
    ![
      'ContentTemplate',
      'TemplateContent',
      'RouteLayoutModule',
      'RouteLayoutModuleOverride',
      'TenantRouteMapping',
    ].includes(ct.name)
  )
    return run()
  const token = crypto.randomUUID()
  const fences = db.collection<{ _id: string; activeWrites: string[]; revision: number }>(
    TRANSFER_FENCES
  )
  await fences.updateOne(
    { _id: ct.name },
    { $addToSet: { activeWrites: token }, $inc: { revision: 1 } },
    { ...context, upsert: true }
  )
  let completed = false
  try {
    const result = await run()
    completed = true
    return result
  } finally {
    // An aborted transaction must retain the original driver error rather than
    // attempting another command in the failed session.
    if (completed || !context?.session)
      await fences.updateOne({ _id: ct.name }, { $pull: { activeWrites: token } }, context)
  }
}

export const lockOwnershipWrites = async (db: Db, name: string, context: MongoOperationContext) => {
  const result = await db
    .collection<{ _id: string; activeWrites: string[]; revision: number }>(TRANSFER_FENCES)
    .updateOne(
      { _id: name, 'activeWrites.0': { $exists: false } },
      { $inc: { revision: 1 } },
      context
    )
  if (!result.matchedCount) throwAppError('CONFLICT', { key: 'TRANSFER_CONTENT_BUSY' })
}

export const ownershipMutation = async <T>(
  db: Db,
  ct: ContentType,
  context: MongoOperationContext | undefined,
  run: () => Promise<T>,
  filter?: Document,
  data?: Document
): Promise<T> => {
  if (ct.name === 'RouteLocaleVariant') {
    const before = filter ? await db.collection(ct.name).find(filter, context).toArray() : []
    const candidates = [...before, ...(data ? [transformStringToObjectIds(data)] : [])]
    const names = [
      ...new Set(
        candidates
          .map((item) => item.contentType)
          .filter((name): name is string => typeof name === 'string')
      ),
    ].sort()
    const write = async (index: number): Promise<T> => {
      const target = names[index] ? getContentTypeByName(names[index]!) : undefined
      if (target) return withOwnershipWrite(db, target, context, () => write(index + 1))
      const result = await run()
      for (const candidate of candidates) {
        if (candidate.contentType && candidate.groupId)
          await invalidateTransfers(
            db,
            { contentType: candidate.contentType, familyId: candidate.groupId },
            context
          )
      }
      return result
    }
    return write(0)
  }
  return withOwnershipWrite(db, ct, context, async () => {
    const before =
      filter && supportsOwnership(ct)
        ? await db
            .collection(ct.name)
            .find(filter, context)
            .project({ _id: 1, _localeVariantGroupId: 1 })
            .toArray()
        : []
    const result = await run()
    if (supportsOwnership(ct)) {
      const output = result as Document | undefined
      const effectiveResult = output?.restored ?? result
      const record =
        effectiveResult && typeof effectiveResult === 'object'
          ? (effectiveResult as Document)
          : undefined
      const documents = [...before, ...(record?._id ? [record] : [])]
      const familyIds = documents.map((d) => d._localeVariantGroupId ?? d._id)
      if (familyIds.length)
        await invalidateTransfers(
          db,
          {
            $or: [
              { contentType: ct.name, familyId: { $in: transformStringToObjectIds(familyIds) } },
              {
                manifest: {
                  $elemMatch: {
                    contentType: ct.name,
                    sourceId: { $in: documents.map((d) => d._id) },
                  },
                },
              },
            ],
          },
          context
        )
    }
    return result
  })
}
