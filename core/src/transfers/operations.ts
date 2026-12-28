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
import { getAppErrorShape, throwAppError } from '../lib/errors'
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
  TRANSFER_FENCES,
} from './persistence'
import { buildPackage, destinationSpace, digest, isMove, packageTypes } from './package'
import { cleanupPreparations, prepareFiles, verifyFiles, remapMedia } from './files'
import {
  authorizeSourcePackage,
  commitMove,
  destinationDocument,
  destinationId,
  flushMoveEffects,
} from './move'

const connection = async () => {
  const config = getRakunBootstrapOptions()?.mongo
  if (!config) throw new Error('MongoDB is unavailable')
  const connection = await connectDatabase(config)
  await flushTransferAudits(connection.db)
  await cleanupPreparations(connection.db)
  await flushMoveEffects(connection.db)
  return connection
}
const supportsTransactions = async (db: Db) => {
  const hello = await db.admin().command({ hello: 1 })
  return Boolean(hello.setName || hello.msg === 'isdbgrid')
}
const scopeId = () => getSpaceContext()?.tenantId
const atSource = (p: Document, tenantId?: string) =>
  String(p.tenantId ?? '') === String(tenantId ?? '')
const atDestination = (p: Document, tenantId?: string) =>
  String(destinationSpace(p) ?? '') === String(tenantId ?? '')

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
        const destinationTenantId =
          input.destinationTenantId === undefined
            ? tenantId
            : (input.destinationTenantId ?? undefined)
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
            String(destinationSpace(existing) ?? '') !== String(destinationTenantId ?? '') ||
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
        const moving = String(tenantId ?? '') !== String(destinationTenantId ?? '')
        if (!moving && sameOwner(decode(root.owner), target))
          throwAppError('CONFLICT', { key: 'TRANSFER_OWNER_UNCHANGED' })
        if (target.type === 'tenant') {
          if (!destinationTenantId || target.id !== destinationTenantId) throwAppError('FORBIDDEN')
          if (
            !(await db
              .collection('Tenant')
              .findOne({ _id: parseId(target.id), deleting: { $ne: true } }))
          )
            throwAppError('FORBIDDEN')
        } else {
          if (moving && destinationTenantId) throwAppError('FORBIDDEN')
          await actor(db, target.id, destinationTenantId, undefined, Boolean(destinationTenantId))
        }
        const proposal: Document = encode({
          _id: input.id,
          _type: TRANSFERS,
          contentType: ct.name,
          familyId,
          tenantId: tenantId ?? null,
          ...(input.destinationTenantId !== undefined
            ? { destinationTenantId: destinationTenantId ?? null }
            : {}),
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
        const save = async () => {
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
          return saved!
        }
        if (moving) {
          const pack = await buildPackage(db, proposal)
          await authorizeSourcePackage(db, proposal, pack)
          proposal.packageVersion = pack.version
          proposal.manifest = encode(
            pack.entries.map((entry) => ({
              contentType: entry.contentType,
              sourceId: String(entry.document._id),
              destinationId: destinationId(proposal, entry.contentType, entry.document._id),
              action: entry.action,
            }))
          )
          const saved = await prepareFiles(db, proposal, pack, async (files) => {
            proposal.files = files
            proposal.version = digest({
              packageVersion: pack.version,
              manifest: proposal.manifest,
              files: files.map(({ url: _, destinationUrl: __, ...file }) => file),
            })
            return save()
          })
          return summary(saved)
        }
        return summary(await save())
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
          ...(input.before ? { _id: { $lt: input.before } } : {}),
          $or: [
            { ...spaceFilter(tenantId), requestedBy: userId },
            {
              $and: [
                {
                  $or: [
                    {
                      destinationTenantId: tenantId ?? null,
                      // Exists distinguishes Personal moves from legacy same-space proposals.
                      $and: [{ destinationTenantId: { $exists: true } }],
                    },
                    { ...spaceFilter(tenantId), destinationTenantId: { $exists: false } },
                  ],
                },
                {
                  $or: [
                    { 'recipient.type': 'user', 'recipient.id': userId },
                    ...(tenantId ? [{ 'recipient.type': 'tenant', 'recipient.id': tenantId }] : []),
                  ],
                },
              ],
            },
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
          if (
            !(atSource(p, tenantId) && String(p.requestedBy) === userId) &&
            !(atDestination(p, tenantId) && (await mayReceive(db, p, userId)))
          )
            continue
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
        const raw = await db.collection(TRANSFERS).findOne({ _id: parseId(input.id) })
        if (!raw) throwAppError('NOT_FOUND', { resource: TRANSFERS, id: input.id })
        const id = ctx.getUser()._id
        const incoming = atDestination(raw, tenantId) && (await mayReceive(db, raw, id))
        if (!(atSource(raw, tenantId) && String(raw.requestedBy) === id) && !incoming)
          throwAppError('FORBIDDEN')
        if (isMove(raw) && raw.status === 'pending') {
          try {
            await verifyFiles(raw)
          } catch (error) {
            if (getAppErrorShape(error)?.key !== 'CONFLICT') throw error
            await invalidateTransfers(db, { _id: raw._id })
            raw.status = 'invalidated'
          }
        }
        const current = await currentProposal(db, raw)
        if (String(raw.requestedBy) === id && !incoming) {
          if (current.pack) await authorizeSourcePackage(db, raw, current.pack)
          const sender = await actor(db, id, raw.tenantId?.toString())
          requireTransfer(sender, typeFor(raw.contentType))
          if (
            !isMove(raw) &&
            current.documents.some((d) => !canEdit(sender, typeFor(raw.contentType), d, tenantId))
          )
            throwAppError('FORBIDDEN')
        }
        const pending = current.p.status === 'pending'
        return {
          proposal: summary(current.p),
          documents: pending
            ? await Promise.all(
                current.documents.map(async (d, index) => {
                  const document = current.pack
                    ? await destinationDocument(
                        db,
                        raw,
                        current.pack,
                        current.pack.entries[index]!,
                        undefined,
                        undefined,
                        undefined,
                        true
                      )
                    : (decode(d) as unknown as Record<string, unknown>)
                  // Referenced posters/files are not part of this proposal. Resolve only
                  // the media record's own objects, never follow guessed dependencies.
                  let preview =
                    document._type === 'Media'
                      ? await resolveMediaRecordUrls({ ...document, posterMediaId: undefined })
                      : document
                  if (document._type === 'Media' && current.pack) {
                    const staged = await resolveMediaRecordUrls<Document>({
                      ...remapMedia(decode(d), raw.files, true),
                      posterMediaId: undefined,
                    })
                    preview = {
                      ...document,
                      url: staged.url,
                      previewUrl: staged.previewUrl,
                      ...Object.fromEntries(
                        ['sizes', 'sources'].flatMap((key) =>
                          Array.isArray(document[key])
                            ? [
                                [
                                  key,
                                  document[key].map((item: Document, i: number) => ({
                                    ...item,
                                    url: (staged[key] as Document[] | undefined)?.[i]?.url,
                                  })),
                                ],
                              ]
                            : []
                        )
                      ),
                    }
                  }
                  return sanitizeManagerOutput(
                    preview,
                    typeFor(String(document._type ?? raw.contentType))
                  )
                })
              )
            : [],
          canAccept: pending && incoming && (await supportsTransactions(db)),
          canCancel: pending && atSource(raw, tenantId) && String(raw.requestedBy) === id,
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
        const proposed = await db.collection(TRANSFERS).findOne({ _id: parseId(input.id) })
        if (!proposed || !atDestination(proposed, tenantId)) throwAppError('FORBIDDEN')
        await receiver(db, proposed, ctx.getUser()._id)
        if (isMove(proposed) && proposed.status === 'pending') {
          try {
            await verifyFiles(proposed)
          } catch (error) {
            if (getAppErrorShape(error)?.key === 'CONFLICT')
              await invalidateTransfers(db, { _id: proposed._id })
            throw error
          }
          // Initialize every reference-writer fence before taking the snapshot.
          // Locking them all prevents phantom inbound references during commit.
          for (const ct of packageTypes())
            await db
              .collection(TRANSFER_FENCES)
              .updateOne(
                { _id: ct.name as never },
                { $setOnInsert: { activeWrites: [], revision: 0 } },
                { upsert: true }
              )
        }
        const session = client.startSession()
        let result: Document
        try {
          result = (await session.withTransaction(
            async () => {
              const context = { session }
              let p: Document | null = await db
                .collection(TRANSFERS)
                .findOne({ _id: parseId(input.id) }, context)
              if (!p) throwAppError('NOT_FOUND', { resource: TRANSFERS, id: input.id })
              if (!atDestination(p, tenantId)) throwAppError('FORBIDDEN')
              const receiving = await receiver(db, p, ctx.getUser()._id, context)
              if (p.version !== input.version)
                throwAppError('CONFLICT', { key: 'TRANSFER_VERSION_CHANGED' })
              if (p.status === 'accepted') return p
              if (p.status !== 'pending') throwAppError('CONFLICT', { key: 'TRANSFER_NOT_PENDING' })
              if (isMove(p)) {
                for (const ct of packageTypes().sort((a, b) => a.name.localeCompare(b.name)))
                  await lockOwnershipWrites(db, ct.name, context)
              } else await lockOwnershipWrites(db, p.contentType, context)
              const current = await currentProposal(db, p, context)
              p = current.p
              // Commit invalidation before reporting the conflict to the client.
              if (p.status !== 'pending') return p
              const ct = typeFor(p.contentType)
              const sender = await actor(db, String(p.requestedBy), p.tenantId?.toString(), context)
              requireTransfer(sender, ct)
              if (!isMove(p) && current.documents.some((d) => !canEdit(sender, ct, d, tenantId)))
                throwAppError('FORBIDDEN')
              if (current.pack) {
                await commitMove(
                  db,
                  p,
                  current.pack,
                  ctx.getUser()._id,
                  receiving.role._id,
                  context
                )
              } else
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
        await flushMoveEffects(db)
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
    const p = await db.collection(TRANSFERS).findOne({ _id: parseId(id) })
    if (!p) throwAppError('NOT_FOUND', { resource: TRANSFERS, id })
    if (status === 'cancelled') {
      if (!atSource(p, tenantId) || String(p.requestedBy) !== ctx.getUser()._id)
        throwAppError('FORBIDDEN')
    } else {
      if (!atDestination(p, tenantId)) throwAppError('FORBIDDEN')
      await receiver(db, p, ctx.getUser()._id)
    }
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
