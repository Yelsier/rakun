import { scopedUniqueGroups, supportsSpace } from '../tenants/context'
import type { Db } from "mongodb";
import {
  Backup,
  BackupDocument,
  ContentComment,
  ContentReview,
  ContentReviewDecision,
  ContentReviewPolicy,
  ContentVersion,
  ManagerNotification,
  Migration,
  PreviewSnapshot,
  SchemaState,
  SeoAudit,
} from "../internal-content-types";
import { getContentTypes } from "../lib/Registry";
import { getPersistedUniqueGroups } from "../lib/routeableContent";
import { EVENT_LOG_COLLECTION } from "../eventLog/mongo";
import {
  MEMORY_PROFILER_SAMPLES_COLLECTION,
  MEMORY_PROFILER_SESSIONS_COLLECTION,
} from "../memoryProfiler/mongo";

const LEGACY_INTERNAL_COLLECTIONS = [
  ["_rakun_backups", Backup.name],
  ["_rakun_backup_documents", BackupDocument.name],
  ["_rakun_content_versions", ContentVersion.name],
  ["_rakun_migrations", Migration.name],
  ["_rakun_schema_state", SchemaState.name],
] as const;

async function copyLegacyInternalCollections(db: Db): Promise<void> {
  for (const [legacyName, nextName] of LEGACY_INTERNAL_COLLECTIONS) {
    const nextCount = await db.collection(nextName).estimatedDocumentCount();
    if (nextCount > 0) continue;

    const legacyExists = await db
      .listCollections({ name: legacyName }, { nameOnly: true })
      .hasNext();

    if (!legacyExists) continue;

    const documents = await db.collection(legacyName).find({}).toArray();
    if (documents.length === 0) continue;

    await db.collection(nextName).insertMany(documents, { ordered: false });
  }
}

export async function createIndexes(db: Db): Promise<void> {
  const contentTypes = getContentTypes();

  await copyLegacyInternalCollections(db);
  await db.collection(ManagerNotification.name).updateMany(
    { sourceEventId: { $exists: false } },
    [{ $set: {
      sourceEventId: { $concat: ['legacy:', '$commentId'] },
      kind: { $ifNull: ['$kind', 'comment_mention'] },
    } }],
  );
  try {
    await db.collection(ManagerNotification.name).dropIndex('unique_user_commentId');
  } catch (error) {
    if ((error as { code?: number }).code !== 27 && (error as { code?: number }).code !== 26) throw error;
  }
  // Deduplication is a delivery guarantee: never swallow an index failure.
  await db.collection(ManagerNotification.name).createIndex(
    { user: 1, sourceEventId: 1, kind: 1 },
    { name: 'unique_user_sourceEventId_kind', unique: true },
  );

  try {
    await db
      .collection(ContentReviewPolicy.name)
      .dropIndex("unique_role_contentType");
  } catch {}

  await Promise.all([
    db.collection('TenantInvitation').createIndex({ userId: 1, status: 1, expiresAt: 1 }),
    db.collection('TenantMembership').createIndex({ tenantId: 1, active: 1, roleId: 1 }),
    db.collection(EVENT_LOG_COLLECTION).createIndex({ deduplicationKey: 1 }, {
      unique: true,
      partialFilterExpression: { deduplicationKey: { $type: "string" } },
    }),
    db
      .collection(EVENT_LOG_COLLECTION)
      .createIndex({ occurredAt: -1, _id: -1 }),
    db
      .collection(EVENT_LOG_COLLECTION)
      .createIndex({ category: 1, type: 1, occurredAt: -1 }),
    db
      .collection(EVENT_LOG_COLLECTION)
      .createIndex({ outcome: 1, severity: 1, occurredAt: -1 }),
    db
      .collection(EVENT_LOG_COLLECTION)
      .createIndex({ correlationId: 1, occurredAt: -1 }),
    db
      .collection(EVENT_LOG_COLLECTION)
      .createIndex({ tags: 1, occurredAt: -1 }),
    db
      .collection(MEMORY_PROFILER_SESSIONS_COLLECTION)
      .createIndex({ startedAt: -1, _id: -1 }),
    db
      .collection(MEMORY_PROFILER_SESSIONS_COLLECTION)
      .createIndex({ runtimeId: 1, status: 1 }),
    db
      .collection(MEMORY_PROFILER_SAMPLES_COLLECTION)
      .createIndex({ sessionId: 1, capturedAt: -1, _id: -1 }),
    db.collection(EVENT_LOG_COLLECTION).createIndex({ _transferAuditPending: 1, occurredAt: 1 }, { partialFilterExpression: { _transferAuditPending: true } }),
    db.collection('ContentTransfer').createIndex({ tenantId: 1, requestedBy: 1, _id: -1 }),
    db.collection('ContentTransfer').createIndex({ tenantId: 1, 'recipient.type': 1, 'recipient.id': 1, _id: -1 }),
    db.collection('ContentTransfer').createIndex({ contentType: 1, familyId: 1, status: 1 }),
    db.collection('ContentTransfer').createIndex({ destinationTenantId: 1, 'recipient.type': 1, 'recipient.id': 1, _id: -1 }),
    db.collection('ContentTransfer').createIndex({ 'manifest.contentType': 1, 'manifest.sourceId': 1, status: 1 }),
    db.collection('ContentTransfer').createIndex({ _moveEffectsPending: 1 }, { partialFilterExpression: { _moveEffectsPending: true } }),
    db.collection('RakunTransferPreparation').createIndex({ state: 1 }),
    db.collection(Backup.name).createIndex({ createdAt: -1 }),
    db
      .collection(BackupDocument.name)
      .createIndex({ backupId: 1, contentType: 1 }),
    db
      .collection(ContentVersion.name)
      .createIndex(
        { contentType: 1, documentId: 1, revision: -1 },
        { unique: true },
      ),
    db
      .collection(ContentComment.name)
      .createIndex({ contentType: 1, documentId: 1, createdAt: 1 }),
    db
      .collection(ContentReview.name)
      .createIndex({ contentType: 1, documentId: 1, createdAt: -1 }),
    db
      .collection(ContentReviewDecision.name)
      .createIndex({ reviewId: 1, createdAt: 1 }),
    db
      .collection(ContentReviewPolicy.name)
      .createIndex(
        { "role._id": 1, contentTypes: 1 },
        {
          unique: true,
          partialFilterExpression: { contentTypes: { $exists: true } },
        },
      ),
    db
      .collection(ManagerNotification.name)
      .createIndex({ "user._id": 1, createdAt: -1 }),
    db
      .collection(Migration.name)
      .createIndex({ contentType: 1, migrationId: 1 }),
    db
      .collection(PreviewSnapshot.name)
      .createIndex({ tokenHash: 1 }, { unique: true }),
    db
      .collection(PreviewSnapshot.name)
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection(SeoAudit.name).createIndex({ kind: 1, createdAt: -1 }),
    db
      .collection(SeoAudit.name)
      .createIndex({ contentType: 1, documentId: 1, createdAt: -1 }),
    db
      .collection(SchemaState.name)
      .createIndex({ contentType: 1 }, { unique: true }),
  ]);

  for (const contentType of contentTypes) {
    if (supportsSpace(contentType)) await db.collection(contentType.name).createIndex({ tenantId: 1, 'owner.type': 1, 'owner.id': 1 })
    if (contentType.uniques && contentType.uniques.length > 0) {
      const originalGroups = getPersistedUniqueGroups(contentType.name, contentType.uniques);
      const persistedUniqueGroups = scopedUniqueGroups(contentType, originalGroups);
      const skippedUniqueGroups = contentType.uniques.filter(
        (uniqueFields) => !originalGroups.includes(uniqueFields),
      );

      for (const uniqueFields of skippedUniqueGroups) {
        try {
          await db
            .collection(contentType.name)
            .dropIndex(`unique_${uniqueFields.join("_")}`);
        } catch {}
      }

      if (supportsSpace(contentType)) {
        for (const fields of originalGroups.filter((f) => !f.includes('tenantId'))) {
          try { await db.collection(contentType.name).dropIndex(`unique_${fields.join('_')}`) }
          catch (error) { if (![26, 27].includes((error as { code: number }).code)) throw error }
        }
      }
      const indexes = persistedUniqueGroups.map((uniqueFields) => ({
        key: uniqueFields.reduce(
          (acc, field) => {
            acc[field] = 1;
            return acc;
          },
          {} as Record<string, 1>,
        ),
        name: `unique_${uniqueFields.join("_")}`,
        unique: true,
      }));

      if (indexes.length > 0) {
        try {
          await db.collection(contentType.name).createIndexes(indexes);
        } catch (error) {
          if (supportsSpace(contentType)) throw error;
          // Legacy global indexes retain their diagnostic behavior.
          console.warn(
            `Failed to create indexes for ${contentType.name}:`,
            error,
          );
        }
      }
    }
  }
}
