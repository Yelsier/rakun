import { getContentTypes } from '../lib/Registry'
import {
  getContentPermission,
  getOwnershipTransferPermission,
  hasPermissions,
} from '../lib/Permissions'
import { actor, requireTransfer, canEdit, receiver, mayReceive } from './authority'
import {
  encode,
  typeFor,
  sameOwner,
  summary,
  family,
  stable,
  versionOf,
  currentProposal,
} from './proposal'
import { getPlatform, collaborationRealtimeTopic, localeVariantsRealtimeTopic } from '../platform'
import { resolveMediaRecordUrls } from '../api/routes/manager/media/resolveMediaRecordUrls'
import type { Db, Document } from 'mongodb'
import type { RakunRequestContext } from '../api/context'
import type { RakunOperationImplementationMap } from '../api/operations/types'
import type { transferOperationContracts } from './contracts'
import { getRakunBootstrapOptions } from '../bootstrapState'
import { connectDatabase } from '../orm/database'
import { getLocaleVariantGroupId } from '../lib/localeVariants'
import { OwnerSchema } from '../lib/ownership'
import { throwAppError } from '../lib/errors'
import { parseId } from '../orm/utils/parseId'
import { transformObjectIdsToStrings as decode } from '../orm/utils/transformObjectIdsToStrings'
import { getSpaceContext, spaceFilter, withoutSpace } from '../tenants/context'
import { sanitizeManagerOutput } from '../api/utils/sanitizeManagerOutput'
import {
  TRANSFERS,
  lockOwnershipWrites,
  transferAudit,
  invalidateTransfers,
  flushTransferAudits,
} from './persistence'

const connection = async () => {
  const config = getRakunBootstrapOptions()?.mongo
  if (!config) throw new Error('MongoDB is unavailable')
  const connection = await connectDatabase(config)
  await flushTransferAudits(connection.db)
  return connection
}
const supportsTransactions = async (db: Db) => {
  const hello = await db.admin().command({ hello: 1 })
  return Boolean(hello.setName || hello.msg === 'isdbgrid')
}
const scopeId = () => getSpaceContext()?.tenantId

export const transferOperationImplementations = (): RakunOperationImplementationMap<
  ReturnType<typeof transferOperationContracts>
> => ({
  'manager.transfers.capabilities': {
    resolve: async ({ ctx }) =>
      withoutSpace(async () => {
        const { db } = await connection()
        const user = await actor(db, ctx.getUser()._id, ctx.tenantId)
        const types = getContentTypes()
          .filter((ct) => {
            const transfer = getOwnershipTransferPermission(ct)
            const editable = [
              getContentPermission(ct, 'own'),
              getContentPermission(ct, 'updateAny'),
            ].filter((p): p is string => Boolean(p))
            return (
              transfer &&
              hasPermissions(user, [transfer]) &&
              editable.some((p) => hasPermissions(user, [p]))
            )
          })
          .map((ct) => ct.name)
          .sort()
        return { acceptance: await supportsTransactions(db), types }
      }),
  },
  'manager.transfers.request': {
    resolve: async ({ ctx, input }) =>
      withoutSpace(async () => {
        const { db } = await connection()
        const tenantId = ctx.tenantId
        const ct = typeFor(input.contentType)
        const sender = await actor(db, ctx.getUser()._id, tenantId)
        requireTransfer(sender, ct)
        const existing = await db.collection(TRANSFERS).findOne({ _id: parseId(input.id) })
        if (existing) {
          if (
            String(existing.requestedBy) !== sender._id ||
            String(existing.tenantId ?? '') !== String(tenantId ?? '') ||
            existing.contentType !== ct.name ||
            !existing.documentIds.map(String).includes(input.documentId) ||
            !sameOwner(decode(existing.recipient), input.recipient)
          )
            throwAppError('CONFLICT', { key: 'TRANSFER_ID_REUSED' })
          return summary(existing)
        }
        const root = await db
          .collection(ct.name)
          .findOne(encode({ _id: input.documentId, ...spaceFilter(tenantId) }))
        if (!root || !canEdit(sender, ct, root, tenantId)) throwAppError('FORBIDDEN')
        const familyId = getLocaleVariantGroupId(decode(root) as unknown as { _id: string })
        const documents = await family(db, ct, familyId, tenantId)
        if (documents.some((d) => !canEdit(sender, ct, d, tenantId))) throwAppError('FORBIDDEN')
        const target = OwnerSchema.parse(input.recipient)
        if (sameOwner(decode(root.owner), target))
          throwAppError('CONFLICT', { key: 'TRANSFER_OWNER_UNCHANGED' })
        if (target.type === 'tenant') {
          if (!tenantId || target.id !== tenantId) throwAppError('FORBIDDEN')
        } else await actor(db, target.id, tenantId, undefined, Boolean(tenantId))
        const proposal: Document = encode({
          _id: input.id,
          _type: TRANSFERS,
          contentType: ct.name,
          familyId,
          tenantId: tenantId ?? null,
          requestedBy: sender._id,
          sourceOwner: decode(root.owner),
          recipient: target,
          documentIds: documents.map((d) => String(d._id)),
          status: 'pending',
          version: await versionOf(db, documents, ct, familyId),
          createdAt: new Date(),
        })
        // The fingerprint is verified again at preview/acceptance even when a write
        // overlaps proposal insertion on standalone MongoDB.
        const saved = await db
          .collection(TRANSFERS)
          .findOneAndUpdate(
            { _id: proposal._id },
            { $setOnInsert: proposal },
            { upsert: true, returnDocument: 'after' }
          )
        if (JSON.stringify(stable(decode(saved))) !== JSON.stringify(stable(decode(proposal)))) {
          if (
            String(saved!.requestedBy) !== sender._id ||
            saved!.version !== proposal.version ||
            !sameOwner(saved!.recipient, proposal.recipient)
          )
            throwAppError('CONFLICT', { key: 'TRANSFER_ID_REUSED' })
        }
        await transferAudit(db, 'requested', saved!, sender._id)
        return summary(saved!)
      }),
  },
  'manager.transfers.list': {
    resolve: async ({ ctx, input }) => {
      const tenantId = scopeId()
      return withoutSpace(async () => {
        const { db } = await connection()
        const userId = ctx.getUser()._id
        // Query a bounded page first; never return another account's outbox.
        const filter = encode({
          ...spaceFilter(tenantId),
          ...(input.before ? { _id: { $lt: input.before } } : {}),
          $or: [
            { requestedBy: userId },
            { 'recipient.type': 'user', 'recipient.id': userId },
            ...(tenantId ? [{ 'recipient.type': 'tenant', 'recipient.id': tenantId }] : []),
          ],
        })
        const records = await db
          .collection(TRANSFERS)
          .find(filter)
          .sort({ _id: -1 })
          .limit(input.limit + 1)
          .toArray()
        const page = records.slice(0, input.limit)
        const items = []
        for (const p of page) {
          if (String(p.requestedBy) !== userId && !(await mayReceive(db, p, userId))) continue
          items.push(summary((await currentProposal(db, p)).p))
        }
        return {
          items,
          nextCursor: records.length > input.limit ? String(page[page.length - 1]!._id) : undefined,
        }
      })
    },
  },
  'manager.transfers.get': {
    resolve: async ({ ctx, input }) => {
      const tenantId = scopeId()
      return withoutSpace(async () => {
        const { db } = await connection()
        // authorizedProposal uses the captured manager space even though raw
        // proposal access intentionally bypasses ordinary content ownership.
        const raw = await db
          .collection(TRANSFERS)
          .findOne({ _id: parseId(input.id), ...encode(spaceFilter(tenantId)) })
        if (!raw) throwAppError('NOT_FOUND', { resource: TRANSFERS, id: input.id })
        const id = ctx.getUser()._id
        const incoming = await mayReceive(db, raw, id)
        if (String(raw.requestedBy) !== id && !incoming) throwAppError('FORBIDDEN')
        const current = await currentProposal(db, raw)
        if (String(raw.requestedBy) === id && !incoming) {
          const sender = await actor(db, id, tenantId)
          requireTransfer(sender, typeFor(raw.contentType))
          if (
            current.documents.some((d) => !canEdit(sender, typeFor(raw.contentType), d, tenantId))
          )
            throwAppError('FORBIDDEN')
        }
        const pending = current.p.status === 'pending'
        return {
          proposal: summary(current.p),
          documents: pending
            ? await Promise.all(
                current.documents.map(async (d) => {
                  const document = decode(d) as unknown as Record<string, unknown>
                  // Referenced posters/files are not part of this proposal. Resolve only
                  // the media record's own objects, never follow guessed dependencies.
                  const preview =
                    raw.contentType === 'Media'
                      ? await resolveMediaRecordUrls({ ...document, posterMediaId: undefined })
                      : document
                  return sanitizeManagerOutput(preview, typeFor(raw.contentType))
                })
              )
            : [],
          canAccept: pending && incoming && (await supportsTransactions(db)),
          canCancel: pending && String(raw.requestedBy) === id,
          canDecline: pending && incoming,
        }
      })
    },
  },
  'manager.transfers.accept': {
    resolve: async ({ ctx, input }) => {
      const tenantId = scopeId()
      return withoutSpace(async () => {
        const { db, client } = await connection()
        if (!(await supportsTransactions(db)))
          throwAppError('FEATURE_UNSUPPORTED', { feature: 'ownership-transfer-transactions' })
        const session = client.startSession()
        let result: Document
        try {
          result = (await session.withTransaction(
            async () => {
              const context = { session }
              let p: Document | null = await db
                .collection(TRANSFERS)
                .findOne({ _id: parseId(input.id), ...encode(spaceFilter(tenantId)) }, context)
              if (!p) throwAppError('NOT_FOUND', { resource: TRANSFERS, id: input.id })
              await receiver(db, p, ctx.getUser()._id, context)
              if (p.version !== input.version)
                throwAppError('CONFLICT', { key: 'TRANSFER_VERSION_CHANGED' })
              if (p.status === 'accepted') return p
              if (p.status !== 'pending') throwAppError('CONFLICT', { key: 'TRANSFER_NOT_PENDING' })
              await lockOwnershipWrites(db, p.contentType, context)
              const current = await currentProposal(db, p, context)
              p = current.p
              // Commit invalidation before reporting the conflict to the client.
              if (p.status !== 'pending') return p
              const ct = typeFor(p.contentType)
              const sender = await actor(db, String(p.requestedBy), tenantId, context)
              requireTransfer(sender, ct)
              if (current.documents.some((d) => !canEdit(sender, ct, d, tenantId)))
                throwAppError('FORBIDDEN')
              for (const document of current.documents) {
                await db
                  .collection(ct.name)
                  .updateOne({ _id: document._id }, { $set: { owner: p.recipient } }, context)
              }
              const resolvedAt = new Date()
              await db.collection(TRANSFERS).updateOne(
                { _id: p._id, status: 'pending' },
                {
                  $set: {
                    status: 'accepted',
                    acceptedBy: parseId(ctx.getUser()._id),
                    resolvedAt,
                  },
                },
                context
              )
              await transferAudit(db, 'accepted', p, ctx.getUser()._id, context)
              await invalidateTransfers(
                db,
                { _id: { $ne: p._id }, contentType: ct.name, familyId: p.familyId },
                context
              )
              return { ...p, status: 'accepted', acceptedBy: ctx.getUser()._id, resolvedAt }
            },
            {
              readConcern: { level: 'snapshot' },
              writeConcern: { w: 'majority' },
              readPreference: 'primary',
            }
          ))!
        } finally {
          await session.endSession()
        }
        if (result!.status === 'invalidated')
          throwAppError('CONFLICT', { key: 'TRANSFER_VERSION_CHANGED' })
        await flushTransferAudits(db)
        // Realtime delivery is advisory. Retried acceptances republish these
        // identities; publication/routes/history need no reaction to an owner change.
        try {
          const realtime = getPlatform().realtime
          for (const id of result!.documentIds)
            realtime.publish(
              collaborationRealtimeTopic('content', result!.contentType, String(id), tenantId)
            )
          realtime.publish(localeVariantsRealtimeTopic(result!.contentType, tenantId))
        } catch {
          /* The committed transfer remains successful. */
        }
        return summary(result!)
      })
    },
  },
  'manager.transfers.cancel': {
    resolve: async ({ ctx, input }) => resolveOutcome(ctx, input.id, 'cancelled'),
  },
  'manager.transfers.decline': {
    resolve: async ({ ctx, input }) => resolveOutcome(ctx, input.id, 'declined'),
  },
})

const resolveOutcome = async (
  ctx: RakunRequestContext,
  id: string,
  status: 'cancelled' | 'declined'
) => {
  const tenantId = scopeId()
  return withoutSpace(async () => {
    const { db } = await connection()
    const p = await db
      .collection(TRANSFERS)
      .findOne({ _id: parseId(id), ...encode(spaceFilter(tenantId)) })
    if (!p) throwAppError('NOT_FOUND', { resource: TRANSFERS, id })
    if (status === 'cancelled') {
      if (String(p.requestedBy) !== ctx.getUser()._id) throwAppError('FORBIDDEN')
    } else await receiver(db, p, ctx.getUser()._id)
    if (p.status === status) return summary(p)
    const updated = await db
      .collection(TRANSFERS)
      .findOneAndUpdate(
        { _id: p._id, status: 'pending' },
        { $set: { status, resolvedAt: new Date() } },
        { returnDocument: 'after' }
      )
    if (!updated) throwAppError('CONFLICT', { key: 'TRANSFER_NOT_PENDING' })
    await transferAudit(db, status, updated, ctx.getUser()._id)
    return summary(updated)
  })
}
