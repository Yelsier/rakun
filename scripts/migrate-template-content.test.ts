import { afterAll, describe, expect, it } from 'bun:test'
import { MongoClient } from 'mongodb'

const client = new MongoClient('mongodb://localhost:27017')
const db = client.db(`cms_test_template_migration_${crypto.randomUUID().replaceAll('-', '')}`)

afterAll(async () => {
  await db.dropDatabase()
  await client.close()
})

const run = async (write = false, expectedStatus = 0) => {
  const process = Bun.spawn(
    [
      Bun.which('bun')!,
      'scripts/migrate-template-content.ts',
      '--db',
      db.databaseName,
      ...(write ? ['--write'] : []),
    ],
    {
      env: { ...Bun.env, MONGO_URI: 'mongodb://localhost:27017' },
      stdout: 'pipe',
      stderr: 'pipe',
    }
  )
  const [stdout, stderr, status] = await Promise.all([
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
    process.exited,
  ])
  if (expectedStatus === 0) expect(stderr).toBe('')
  expect(status).toBe(expectedStatus)
  return stdout
}

describe('template content migration script', () => {
  it('dry-runs, backs up, migrates drafts and history, and safely reruns', async () => {
    const body = { name: 'Body', value: { type: 'new', data: { _type: 'Body', text: 'Original' } } }
    const hero = { name: 'Hero', value: { type: 'new', data: { _type: 'Hero', title: 'Shared' } } }
    const slot = {
      name: 'TemplateContent',
      value: { type: 'new', data: { _type: 'TemplateContent' } },
    }
    const template = { contentType: 'Page', payload: JSON.stringify([slot, hero]), revision: 1 }
    await db.collection('ContentTemplate').insertOne(template)
    const inserted = await db.collection('Page').insertMany([
      { _type: 'Page', _iterator: [body], _visibility: 'published' },
      { _type: 'Page', _iterator: [body], _visibility: 'draft', _variantRole: 'draft' },
      { _type: 'Page', _iterator: [], _trashed: true },
    ])
    await db
      .collection('ContentVersion')
      .insertOne({ contentType: 'Page', snapshot: { _type: 'Page', _iterator: [body] } })
    expect(await run()).toContain('Would migrate Page: 3 documents, 1 snapshots')
    expect((await db.collection('ContentTemplate').findOne({}))?.payload).toBe(template.payload)
    expect(await db.collection('_rakunTemplateContentBackup').countDocuments()).toBe(0)

    expect(await run(true)).toContain('Migrated Page: 3 documents, 1 snapshots')
    expect(
      (await db.collection('Page').findOne({ _id: inserted.insertedIds[0] }))?._iterator[0]
    ).toEqual({ ...body, templateBefore: 'template-1' })
    expect(
      (await db.collection('ContentVersion').findOne({}))?.snapshot._iterator[0].templateBefore
    ).toBe('template-1')
    expect(await db.collection('_rakunTemplateContentBackup').countDocuments()).toBe(5)
    expect(
      await db
        .collection('RakunEventLog')
        .countDocuments({ type: 'migration.templateContent.succeeded' })
    ).toBe(1)
    expect(await run(true)).toContain('0 templates')
    expect(await db.collection('_rakunTemplateContentBackup').countDocuments()).toBe(5)
  }, 30000)
  it('resumes an interrupted nested migration without wrapping content twice', async () => {
    const body = { name: 'Body', value: { type: 'new', data: { _type: 'Body', text: 'Keep' } } }
    const slot = {
      name: 'TemplateContent',
      value: { type: 'new', data: { _type: 'TemplateContent' } },
    }
    const wrapper = {
      name: 'Layout',
      value: { type: 'new', data: { _type: 'Layout', blocks: [slot] } },
    }
    await db
      .collection('ContentTemplate')
      .insertOne({ contentType: 'NestedPage', payload: JSON.stringify([wrapper]), revision: 1 })
    const first = await db.collection('NestedPage').insertOne({ _iterator: [body] })
    const invalid = await db.collection('NestedPage').insertOne({ _iterator: 'invalid' })
    await run(true, 1)
    const once = await db.collection('NestedPage').findOne({ _id: first.insertedId })
    expect(once?._iterator[0].value.data.blocks).toEqual([body])
    expect(once?._iterator[0]).not.toHaveProperty('templateBefore')
    expect(
      await db
        .collection('RakunEventLog')
        .countDocuments({ type: 'migration.templateContent.failed' })
    ).toBe(1)
    await db
      .collection('NestedPage')
      .updateOne({ _id: invalid.insertedId }, { $set: { _iterator: [body] } })
    await run(true)
    expect(
      (await db.collection('NestedPage').findOne({ _id: first.insertedId }))?._iterator
    ).toEqual(once?._iterator)
    expect(
      JSON.parse(
        (await db.collection('ContentTemplate').findOne({ contentType: 'NestedPage' }))!.payload
      )
    ).toEqual([])
  }, 30000)
})
