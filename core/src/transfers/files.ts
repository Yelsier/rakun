import { createHash } from 'node:crypto'
import type { Db, Document } from 'mongodb'
import { getMediaService } from '../media'
import { throwAppError } from '../lib/errors'
import { transferAudit } from './persistence'
import { digest, type DependencyPackage } from './package'

export const PREPARATIONS = 'RakunTransferPreparation'
const MAX_FILE_BYTES = 32 * 1024 * 1024
const MAX_PACKAGE_BYTES = 128 * 1024 * 1024
export type PackageFile = {
  sourceKey: string
  sourceAccess: 'public' | 'private'
  key: string
  access: 'private'
  mime: string
  size: number
  hash: string
  url?: string
  destinationKey: string
  destinationAccess: 'public' | 'private'
  destinationUrl?: string
}
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const mediaKeys = (d: Document) =>
  [
    ...new Set([
      d.key,
      d.previewKey,
      ...[d.sizes, d.sources].flatMap((items) =>
        Array.isArray(items) ? items.map((item) => item.key) : []
      ),
    ]),
  ].filter((key): key is string => typeof key === 'string' && Boolean(key))

const read = async (key: string, access: 'public' | 'private') => {
  const service = getMediaService()
  const head = await service.rawAdapter.headObject({ key, access })
  if (!Number.isSafeInteger(head.size) || head.size < 0 || head.size > MAX_FILE_BYTES)
    throwAppError('CONFLICT', { key: 'TRANSFER_FILE_LIMIT' })
  const bytes = await service.readMedia({ key, access })
  if (bytes.length !== head.size || bytes.length > MAX_FILE_BYTES)
    throwAppError('CONFLICT', { key: 'TRANSFER_FILE_CHANGED' })
  return { bytes, mime: head.mime ?? 'application/octet-stream' }
}

// The journal exists before the first put. Content-addressed private keys make
// simultaneous preparation retries safe: they can only write identical bytes.
// Tokens prevent cleanup from racing an in-flight put/proposal insert. A crashed
// token fails closed and is recovered by the same quiescence procedure as ORM
// ownership writers, never by expiring an active writer's lease.
export const prepareFiles = async (
  db: Db,
  p: Document,
  pack: DependencyPackage,
  save: (files: PackageFile[]) => Promise<Document>
) => {
  const token = crypto.randomUUID()
  const journals = db.collection(PREPARATIONS)
  const signature = digest({
    requestedBy: p.requestedBy,
    contentType: p.contentType,
    familyId: p.familyId,
    tenantId: p.tenantId,
    destinationTenantId: p.destinationTenantId,
    recipient: p.recipient,
    packageVersion: pack.version,
  })
  await journals.updateOne(
    { _id: p._id },
    {
      $setOnInsert: {
        signature,
        requestedBy: p.requestedBy,
        activeWrites: [],
        files: [],
        state: 'preparing',
        namespace: crypto.randomUUID(),
      },
    },
    { upsert: true }
  )
  const claim = await journals.updateOne(
    { _id: p._id, signature, state: { $in: ['preparing', 'ready', 'cleaned'] } },
    { $addToSet: { activeWrites: token }, $set: { state: 'preparing' } }
  )
  if (!claim.matchedCount) throwAppError('CONFLICT', { key: 'TRANSFER_PREPARATION_UNAVAILABLE' })
  const journal = await journals.findOne({ _id: p._id })
  await transferAudit(db, 'files.attempted', p, String(p.requestedBy))
  try {
    const files: PackageFile[] = []
    let total = 0
    for (const entry of pack.entries) {
      if (entry.contentType !== 'Media') continue
      const d = entry.document
      for (const sourceKey of mediaKeys(d)) {
        const sourceAccess = d.access as 'public' | 'private'
        if (files.some((f) => f.sourceKey === sourceKey && f.sourceAccess === sourceAccess))
          continue
        if (files.length >= 100) throwAppError('CONFLICT', { key: 'TRANSFER_FILE_LIMIT' })
        const { bytes, mime } = await read(sourceKey, sourceAccess)
        total += bytes.length
        if (total > MAX_PACKAGE_BYTES) throwAppError('CONFLICT', { key: 'TRANSFER_FILE_LIMIT' })
        const file: PackageFile = {
          sourceKey,
          sourceAccess,
          access: 'private',
          mime,
          size: bytes.length,
          hash: hash(bytes),
          key: `private/transfers/${String(p._id)}/${digest([sourceAccess, sourceKey])}/${hash(bytes)}`,
          destinationKey: sourceAccess === 'public'
            ? `public/transfers/${journal!.namespace}/${digest([sourceAccess, sourceKey])}/${hash(bytes)}`
            : `private/transfers/${String(p._id)}/${digest([sourceAccess, sourceKey])}/${hash(bytes)}`,
          destinationAccess: sourceAccess,
        }
        await journals.updateOne({ _id: p._id }, { $addToSet: { files: file } })
        await getMediaService().rawAdapter.putObject({ ...file, content: bytes })
        // Resolve preview handles during external preparation, never in the
        // acceptance transaction. RichText image nodes also need a remapped src.
        file.url = (await getMediaService().getMediaUrl({ key: file.key, access: 'private' })).url
        file.destinationUrl = sourceAccess === 'private' ? file.url : (
          await getMediaService().getMediaUrl({ key: file.destinationKey, access: sourceAccess })
        ).url
        files.push(file)
      }
    }
    const saved = await save(files)
    await journals.updateOne({ _id: p._id }, { $set: { state: 'ready' } })
    await transferAudit(db, 'files.succeeded', p, String(p.requestedBy))
    return saved
  } catch (error) {
    await transferAudit(db, 'files.failed', p, String(p.requestedBy))
    throw error
  } finally {
    await journals.updateOne({ _id: p._id }, { $pull: { activeWrites: token } } as never)
  }
}

export const verifyFiles = async (p: Document) => {
  for (const file of (p.files ?? []) as PackageFile[]) {
    const source = await read(file.sourceKey, file.sourceAccess)
    const prepared = await read(file.key, 'private')
    if (hash(source.bytes) !== file.hash || hash(prepared.bytes) !== file.hash)
      throwAppError('CONFLICT', { key: 'TRANSFER_FILE_CHANGED' })
  }
}

// Invoked by transfer operations. Accepted files belong to the destination and
// are never garbage-collected here. Cleanup failures retain the journal for a
// later retry; source keys are never deletion targets.
export const cleanupPreparations = async (db: Db) => {
  const journals = db.collection(PREPARATIONS)
  const pending = await journals
    .aggregate([
      {
        $match: { state: { $nin: ['cleaned', 'retained'] }, 'activeWrites.0': { $exists: false } },
      },
      {
        $lookup: {
          from: 'ContentTransfer',
          localField: '_id',
          foreignField: '_id',
          as: 'proposal',
        },
      },
      // Apply the bound after excluding live/accepted packages: a backlog of
      // pending proposals must not starve cleanup of later terminal proposals.
      { $match: { 'proposal.status': { $nin: ['pending', 'accepted'] } } },
      { $limit: 100 },
    ])
    .toArray()
  for (const journal of pending) {
    const p = await db.collection('ContentTransfer').findOne({ _id: journal._id })
    if (p?.status === 'accepted') {
      await journals.updateOne({ _id: journal._id }, { $set: { state: 'retained' } })
      continue
    }
    if (p?.status === 'pending') continue
    const claim = await journals.updateOne(
      { _id: journal._id, 'activeWrites.0': { $exists: false } },
      { $set: { state: 'cleaning' } }
    )
    if (!claim.matchedCount) continue
    // A preparation can finish between the earlier read and the cleanup claim.
    // Recheck after excluding all preparers, before deleting any object.
    const live = await db.collection('ContentTransfer').findOne({ _id: journal._id })
    if (live?.status === 'pending' || live?.status === 'accepted') {
      await journals.updateOne(
        { _id: journal._id },
        {
          $set: { state: live.status === 'accepted' ? 'retained' : 'ready' },
        }
      )
      continue
    }
    try {
      for (const file of journal.files as PackageFile[]) {
        // Defend against an interrupted/ambiguous commit or unexpected reuse.
        const used = await db.collection('Media').findOne({
          $or: [
            { key: file.key },
            { previewKey: file.key },
            { 'sizes.key': file.key },
            { 'sources.key': file.key },
          ],
        })
        if (!used)
          await getMediaService().rawAdapter.deleteObject({ key: file.key, access: 'private' })
      }
      await journals.updateOne({ _id: journal._id }, { $set: { state: 'cleaned' } })
      await transferAudit(
        db,
        'files.cleaned',
        p ?? {
          _id: journal._id,
          contentType: 'ContentTransfer',
          familyId: journal._id,
        }
      )
    } catch {
      /* Retry cleanup without undoing a committed outcome. */
    }
  }
}

export const remapMedia = (d: Document, files: PackageFile[], staged = false): Document => {
  const keyFor = (key: string) => {
    const file = files.find((f) => f.sourceKey === key && f.sourceAccess === d.access)
    if (!file) throwAppError('CONFLICT', { key: 'TRANSFER_FILE_UNAVAILABLE' })
    return staged ? file.key : file.destinationKey
  }
  return {
    ...d,
    access: staged ? 'private' : d.access,
    key: keyFor(d.key),
    ...(d.previewKey ? { previewKey: keyFor(d.previewKey) } : {}),
    url: undefined,
    previewUrl: undefined,
    etag: undefined,
    ...Object.fromEntries(
      ['sizes', 'sources'].flatMap((name) =>
        Array.isArray(d[name])
          ? [
              [
                name,
                d[name].map((item: Document) => ({
                  ...item,
                  key: keyFor(item.key),
                  url: undefined,
                })),
              ],
            ]
          : []
      )
    ),
  }
}

/** Deliver public objects only after the accepted MongoDB commit. Until then
 * only private staging objects exist. Repeated deliveries put the pinned bytes
 * under the same exclusive key, without changing or reading source objects. */
export const deliverPreparedFiles = async (db: Db, p: Document) => {
  for (const file of (p.files ?? []) as PackageFile[]) {
    if (file.destinationAccess !== 'public') continue
    const referenced = await db.collection('Media').findOne({ $or: [
      { key: file.destinationKey }, { previewKey: file.destinationKey },
      { 'sizes.key': file.destinationKey }, { 'sources.key': file.destinationKey },
    ] })
    if (!referenced) continue
    const { bytes } = await read(file.key, 'private')
    if (hash(bytes) !== file.hash) throwAppError('CONFLICT', { key: 'TRANSFER_FILE_CHANGED' })
    await getMediaService().rawAdapter.putObject({ key: file.destinationKey,
      access: 'public', mime: file.mime, content: bytes })
  }
}
