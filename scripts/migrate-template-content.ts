import { MongoClient } from 'mongodb'
import type { Document } from 'mongodb'

import { parsePreviewData, serializePreviewData } from '../core/src/api/utils/previewData'
import { createMongoEventLogAdapter } from '../core/src/eventLog/mongo'
import { createEventLogServiceFromAdapter } from '../core/src/eventLog/service'
import { planTemplateContentMigration } from './template-content-migration'

const args = process.argv.slice(2)
const option = (name: string) => {
  const index = args.indexOf(name)
  return index < 0 ? undefined : args[index + 1]
}
const write = args.includes('--write')
if (args.includes('--help')) {
  console.log(
    'MONGO_URI=... bun scripts/migrate-template-content.ts [--db name] [--content-type Page] [--write]\nDry-run by default. Stop Rakun and save working changes first. Backups: _rakunTemplateContentBackup. Nested containers become page-owned modules to preserve their layout; configure their blocks fields to accept the migrated children. Rebuild route caches and reset collaboration caches before restarting.'
  )
  process.exit(0)
}
if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required')
const client = new MongoClient(process.env.MONGO_URI)
const marker = '_templateContentMigration'
const migration = 'template-content-v2'

try {
  await client.connect()
  const db = client.db(option('--db'))
  const eventLog = createEventLogServiceFromAdapter({ adapter: createMongoEventLogAdapter(db) })
  const backup = db.collection('_rakunTemplateContentBackup')
  const templates = await db
    .collection('ContentTemplate')
    .find(option('--content-type') ? { contentType: option('--content-type') } : {})
    .toArray()
  // Validate every template before the first write.
  const plans = templates.flatMap((record) => {
    const plan = planTemplateContentMigration(parsePreviewData(record.payload))
    return plan ? [{ record, plan }] : []
  })
  const save = async (collection: string, document: Document, set: Document) => {
    if (!write || document[marker] === migration) return
    await backup.updateOne(
      { migration, collection, documentId: document._id },
      {
        $setOnInsert: {
          migration,
          collection,
          documentId: document._id,
          original: document,
          createdAt: new Date(),
        },
      },
      { upsert: true }
    )
    await db
      .collection(collection)
      .updateOne({ _id: document._id }, { $set: { ...set, [marker]: migration } })
  }

  for (const { record, plan } of plans) {
    const correlationId = crypto.randomUUID()
    const log = async (
      phase: 'attempted' | 'succeeded' | 'failed',
      documents = 0,
      versions = 0
    ) => {
      if (!write) return
      await eventLog.record({
        type: `migration.templateContent.${phase}`,
        category: 'migration',
        outcome: phase === 'attempted' ? 'pending' : phase === 'succeeded' ? 'success' : 'failure',
        source: 'migrate-template-content',
        actor: { type: 'system' },
        resource: { type: record.contentType },
        correlationId,
        data: { documents, versions, nested: plan.nested },
      })
    }
    await log('attempted')
    try {
      let documents = 0
      let versions = 0
      // Includes drafts, locale variants and trash, which live in the same collection.
      for await (const document of db.collection(record.contentType).find({})) {
        if (document[marker] === migration) continue
        const modules = plan.migrateContent(document._iterator)
        await save(record.contentType, document, { _iterator: modules })
        documents++
      }
      for await (const version of db
        .collection('ContentVersion')
        .find({ contentType: record.contentType })) {
        if (version[marker] === migration || !version.snapshot) continue
        // Version snapshots are BSON objects, not preview payload strings.
        const snapshot = {
          ...version.snapshot,
          _iterator: plan.migrateContent(version.snapshot._iterator),
        }
        await save('ContentVersion', version, { snapshot })
        versions++
      }
      // Replace the template last; interrupted runs safely resume using document markers.
      await save('ContentTemplate', record, {
        payload: serializePreviewData(plan.template),
        revision: record.revision + 1,
      })
      await log('succeeded', documents, versions)
      console.log(
        `${write ? 'Migrated' : 'Would migrate'} ${record.contentType}: ${documents} documents, ${versions} snapshots${plan.nested ? ' (nested container becomes page-owned)' : ''}`
      )
    } catch (error) {
      await log('failed')
      throw error
    }
  }
  console.log(`${write ? 'Completed' : 'Dry-run completed'}: ${plans.length} templates`)
} finally {
  await client.close()
}
