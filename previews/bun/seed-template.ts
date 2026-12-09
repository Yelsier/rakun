import { MongoClient } from 'mongodb'
import type { Db } from 'mongodb'
import {
  ensureRakunBootstrap,
  ensureRakunInitialized,
  recordEvent,
  shutdownRakun,
} from '@rakun-kit/core'

import { bootstrap } from './rakun.config'
import { Page, TemplateSection } from './src/rakun'

export const seedPreviewTemplate = async (db: Db) => {
  const current = await db.collection('ContentTemplate').findOne({ contentType: Page.name })
  const existing: unknown = current ? JSON.parse(current.payload) : []
  if (!Array.isArray(existing)) throw new Error('Invalid preview template')
  if (existing.some((module) => module?.name === 'TemplateContent')) {
    throw new Error('Run migrate:template-content for the preview database first')
  }
  const isDemo =
    existing.length === 2 &&
    existing[0]?.uid === 'bun-preview-template-header' &&
    existing[1]?.uid === 'bun-preview-template-footer'
  if (existing.length && !isDemo) {
    console.log('Kept the existing Bun preview template')
    return
  }

  const correlationId = crypto.randomUUID()
  const log = async (phase: 'attempted' | 'succeeded' | 'failed', documents = 0) =>
    recordEvent({
      type: `preview.bun.template.${phase}`,
      category: 'content',
      outcome: phase === 'attempted' ? 'pending' : phase === 'succeeded' ? 'success' : 'failure',
      actor: { type: 'system' },
      resource: { type: Page.name },
      correlationId,
      data: { documents },
    })

  await log('attempted')
  try {
    const footerUid = 'bun-preview-template-footer'
    const modules = [
      { uid: 'bun-preview-template-header', placement: 'header' },
      { uid: footerUid, placement: 'footer' },
    ].map(({ uid, placement }) => ({
      uid,
      name: TemplateSection.name,
      value: { type: 'new', data: { _type: TemplateSection.name, placement } },
    }))
    let documents = 0
    for await (const page of db.collection(Page.name).find({})) {
      if (!Array.isArray(page._iterator)) continue
      const needsAnchors = page._iterator.some(
        (module) => typeof module.templateBefore !== 'string'
      )
      if (!needsAnchors) continue
      await db.collection(Page.name).updateOne(
        { _id: page._id },
        {
          $set: {
            _iterator: page._iterator.map((module) => ({
              ...module,
              templateBefore: module.templateBefore ?? footerUid,
            })),
            updatedAt: new Date(),
          },
          $inc: { _revision: 1 },
        }
      )
      documents++
    }
    if (!existing.length)
      await db.collection('ContentTemplate').updateOne(
        { contentType: Page.name },
        {
          $set: { payload: JSON.stringify(modules), updatedAt: new Date() },
          $inc: { revision: 1 },
          $setOnInsert: { _type: 'ContentTemplate', createdAt: new Date() },
        },
        { upsert: true }
      )
    await log('succeeded', documents)
    console.log(`Seeded shared header and footer; preserved content on ${documents} pages`)
  } catch (error) {
    await log('failed')
    throw error
  }
}

if (import.meta.main) {
  ensureRakunBootstrap(bootstrap)
  await ensureRakunInitialized()
  const mongoUri = bootstrap.mongo?.MONGO_URI
  if (!mongoUri) throw new Error('preview-bun requires bootstrap.mongo.MONGO_URI')
  const client = new MongoClient(mongoUri)
  try {
    await client.connect()
    await seedPreviewTemplate(client.db())
  } finally {
    await client.close()
    await shutdownRakun()
  }
}
