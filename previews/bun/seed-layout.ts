import { MongoClient } from 'mongodb'
import type { Db, Document } from 'mongodb'
import {
  ensureRakunBootstrap,
  ensureRakunInitialized,
  getPermissionList,
  ITERATOR_FIELD_NAME,
  recordEvent,
  shutdownRakun,
  TEMPLATE_ORDER_FIELD_NAME,
} from '@rakun-kit/core'

import { bootstrap } from './rakun.config'
import { Footer, Header, Page } from './src/rakun'

export const seedPreviewLayout = async (db: Db) => {
  const correlationId = crypto.randomUUID()
  const log = (phase: 'attempted' | 'succeeded' | 'failed', data = {}) =>
    recordEvent({
      type: `preview.bun.layout.${phase}`,
      category: 'content',
      outcome: phase === 'attempted' ? 'pending' : phase === 'succeeded' ? 'success' : 'failure',
      actor: { type: 'system' },
      resource: { type: Page.name },
      correlationId,
      data,
    })

  await log('attempted')
  try {
    const route = await db.collection('Route').findOne({ contentType: Page.name, field: 'slug' })
    if (!route) throw new Error('Failed to find the configured page route')

    const current = await db.collection('ContentTemplate').findOne({ contentType: Page.name })
    const template: Document[] = current ? JSON.parse(current.payload) : []
    if (!Array.isArray(template)) throw new Error('Invalid preview template')
    if (template.some((module) => module?.name === 'TemplateContent')) {
      throw new Error('Run migrate:template-content for the preview database first')
    }

    for (const { key, contentType, order, data } of [
      {
        key: 'header',
        contentType: Header.name,
        order: 0,
        data: {
          brand: 'Forma Studio',
          navigation: [
            { href: '/services', title: 'Services' },
            { href: '/about', title: 'Studio' },
            { href: '/contact', title: 'Let’s talk' },
          ],
        },
      },
      {
        key: 'footer',
        contentType: Footer.name,
        order: 2,
        data: {
          title: 'Good things start with a conversation.',
          body: 'Design, development and a little clarity. Working everywhere, from Madrid.',
          links: [
            { href: '/contact', title: 'Let’s talk' },
            { href: '/manager', title: 'Manager' },
          ],
        },
      },
    ]) {
      const selection = await db
        .collection('RouteLayoutModule')
        .findOne({ routeId: route._id, key })
      if (selection?.moduleId) continue
      const module = await db.collection(contentType).findOneAndUpdate(
        { _type: contentType },
        {
          $setOnInsert: {
            ...data,
            _type: contentType,
            _revision: 1,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        },
        { upsert: true, returnDocument: 'after' }
      )
      if (!module) throw new Error(`Failed to seed ${contentType}`)
      await db.collection('RouteLayoutModule').updateOne(
        { routeId: route._id, key },
        {
          $set: { moduleId: module._id.toString(), updatedAt: new Date() },
          $setOnInsert: {
            _type: 'RouteLayoutModule',
            routeId: route._id,
            routeKey: 'pages',
            routeContentType: Page.name,
            key,
            contentType,
            order,
            createdAt: new Date(),
          },
        },
        { upsert: true }
      )
    }

    // Keep other shared modules and their page-specific ordering intact.
    const templateKeys = template.map((module, index) => module.uid ?? `template-${index}`)
    const removedKeys = new Set(
      templateKeys.filter((_, index) => template[index].name === 'TemplateSection')
    )
    const remaining = template
      .map((module, index) => ({ ...module, uid: templateKeys[index] }))
      .filter((module) => !removedKeys.has(module.uid))
    let documents = 0
    for await (const page of db.collection(Page.name).find({})) {
      const iterator = page[ITERATOR_FIELD_NAME]
      if (!Array.isArray(iterator)) continue
      const order = page[TEMPLATE_ORDER_FIELD_NAME]
      const positions = new Map(Array.isArray(order) ? order.map((key, index) => [key, index]) : [])
      const orderedKeys = [...templateKeys].sort(
        (a, b) => (positions.get(a) ?? positions.size) - (positions.get(b) ?? positions.size)
      )
      const modules = iterator
        .filter((module) => module.name !== 'TemplateSection')
        .map((module) => {
          if (!removedKeys.has(module.templateBefore)) return module
          const next = orderedKeys
            .slice(orderedKeys.indexOf(module.templateBefore) + 1)
            .find((key) => !removedKeys.has(key))
          const { templateBefore: _, ...data } = module
          return next ? { ...data, templateBefore: next } : data
        })
      const nextOrder = Array.isArray(order) ? order.filter((key) => !removedKeys.has(key)) : order
      if (
        JSON.stringify(iterator) === JSON.stringify(modules) &&
        JSON.stringify(order) === JSON.stringify(nextOrder)
      )
        continue
      await db.collection(Page.name).updateOne(
        { _id: page._id },
        {
          $set: {
            [ITERATOR_FIELD_NAME]: modules,
            ...(Array.isArray(order) ? { [TEMPLATE_ORDER_FIELD_NAME]: nextOrder } : {}),
            updatedAt: new Date(),
          },
          $inc: { _revision: 1 },
        }
      )
      documents++
    }
    if (removedKeys.size && current) {
      await db
        .collection('ContentTemplate')
        .updateOne(
          { _id: current._id },
          {
            $set: { payload: JSON.stringify(remaining), updatedAt: new Date() },
            $inc: { revision: 1 },
          }
        )
    }
    await db
      .collection('ManagerRole')
      .updateOne(
        { name: 'Bun Preview Admin' },
        { $set: { permissions: getPermissionList(), updatedAt: new Date() } }
      )
    const result = { documents, removedTemplateModules: removedKeys.size }
    await log('succeeded', result)
    console.log(`Seeded header and footer layout slots; preserved content on ${documents} pages`)
    return result
  } catch (error) {
    await log('failed')
    throw error
  }
}

if (import.meta.main) {
  const mongoUri = bootstrap.mongo?.MONGO_URI
  if (!mongoUri) throw new Error('preview-bun requires bootstrap.mongo.MONGO_URI')
  const client = new MongoClient(mongoUri)
  try {
    ensureRakunBootstrap(bootstrap)
    await ensureRakunInitialized()
    await client.connect()
    await seedPreviewLayout(client.db())
  } finally {
    await client.close()
    await shutdownRakun()
  }
}
