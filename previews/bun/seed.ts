import { MongoClient } from 'mongodb'

import {
  ensureRakunBootstrap,
  ensureRakunInitialized,
  getPermissionList,
  recordEvent,
  shutdownRakun,
} from '@rakun-kit/core'

import { bootstrap } from './rakun.config'
import { seedPreviewContent } from './seed-content'

const mongoUri = bootstrap.mongo?.MONGO_URI

if (!mongoUri) {
  throw new Error('preview-bun requires bootstrap.mongo.MONGO_URI')
}

const now = () => new Date()
const seed = async () => {
  ensureRakunBootstrap(bootstrap)
  await ensureRakunInitialized()

  const client = await MongoClient.connect(mongoUri)
  const db = client.db()
  const correlationId = crypto.randomUUID()
  const log = (phase: 'attempted' | 'succeeded' | 'failed', data = {}) =>
    recordEvent({
      type: `preview.bun.seed.${phase}`,
      category: 'content',
      outcome: phase === 'attempted' ? 'pending' : phase === 'succeeded' ? 'success' : 'failure',
      actor: { type: 'system' },
      correlationId,
      data,
    })

  try {
    await log('attempted')
    const language = await db.collection('Language').findOneAndUpdate(
      { code: 'en' },
      {
        $set: { name: 'English', default: true, updatedAt: now() },
        $setOnInsert: { code: 'en', _type: 'Language', createdAt: now() },
      },
      { upsert: true, returnDocument: 'after' }
    )

    if (!language) throw new Error('Failed to seed the English language')

    const role = await db.collection('ManagerRole').findOneAndUpdate(
      { name: 'Bun Preview Admin' },
      {
        $set: { permissions: getPermissionList(), updatedAt: now() },
        $setOnInsert: {
          name: 'Bun Preview Admin',
          _type: 'ManagerRole',
          createdAt: now(),
        },
      },
      { upsert: true, returnDocument: 'after' }
    )

    if (!role) throw new Error('Failed to seed the manager role')

    await db.collection('ManagerUser').updateOne(
      { email: 'admin@example.com' },
      {
        $setOnInsert: {
          user: 'Bun Preview Admin',
          email: 'admin@example.com',
          password: await Bun.password.hash('admin123', {
            algorithm: 'bcrypt',
            cost: 10,
          }),
          role: {
            type: 'existing',
            contentType: 'ManagerRole',
            _id: role._id,
          },
          twoFactorEnabled: false,
          _type: 'ManagerUser',
          createdAt: now(),
          updatedAt: now(),
        },
      },
      { upsert: true }
    )

    const counts = await seedPreviewContent(db, language)
    await log('succeeded', counts)
    console.log(
      `Seeded ${counts.pages} pages, ${counts.services} services and ${counts.categories} service categories`
    )
    console.log('Seeded preview-bun: admin@example.com / admin123')
  } catch (error) {
    await log('failed')
    throw error
  } finally {
    await client.close()
  }
}

try {
  await seed()
} finally {
  await shutdownRakun()
}
