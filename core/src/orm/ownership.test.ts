import { afterAll, beforeAll, beforeEach, describe, expect, it, spyOn } from 'bun:test'
import { ObjectId } from 'mongodb'
import type { Db } from 'mongodb'
import { mongoTestUri } from '../../test-utils/mongo'
import { ensureRakunInitialized, rakunBootstrap, shutdownRakun } from '../index'
import ContentType from '../lib/ContentType'
import { Fields } from '../lib/fields'
import { createPlatform } from '../platform'
import { getMongoService } from './index'
import type { DBService } from './dbService'
import { ManagerRole, ManagerUser, MediaFolder, Session } from '../internal-content-types'
import type { ManagerUserSchema } from '../internal-content-types/ManagerUser'
import { queryEvents } from '../eventLog'
import { hasPermissions } from '../lib/Permissions'
import { getLocaleVariantGroupId } from '../lib/localeVariants'
import {
  OwnerSchema,
  getUserOwnerId,
  isUserOwner,
  UNKNOWN_ROLE_ID,
  UNKNOWN_USER_ID,
  userOwner,
} from '../lib/ownership'
import { runOwnershipMigration } from './ownershipMigration'
import { createContent, createContentVersion, duplicateContent, updateContent } from '../commands'
import { listHandler } from '../api/routes/manager/list'
import { checkOwnership } from '../api/utils/checkOwnership'
import { canReadReviewDocument, canWriteReviewDocument } from '../api/utils/reviews'
import { fallbackMentionUser } from '../api/routes/manager/users'
import { toEditableContentSnapshot } from '../api/routes/manager/contentCollaboration'
import { completePrimaryAuthentication } from '../auth/completePrimaryAuthentication'
import { getUser } from '../api/utils/getUser'
import { createFolderHandler } from '../api/routes/manager/media/createFolder'
import { listFoldersHandler } from '../api/routes/manager/media/listFolders'
import { deleteFolderHandler } from '../api/routes/manager/media/deleteFolder'
import type { RakunRequestContext } from '../api/context'

const Article = new ContentType({
  name: 'OwnershipArticle',
  fields: { title: Fields.string().required(), slug: Fields.string().required() },
  versioning: true,
})

describe('ownership contract', () => {
  it('distinguishes ownership from authorship and fails closed for missing or tenant owners', () => {
    expect(OwnerSchema.parse({ type: 'user', id: 'user-id' })).toEqual(userOwner('user-id'))
    expect(OwnerSchema.parse({ type: 'tenant', id: 'tenant-id' }).type).toBe('tenant')
    expect(OwnerSchema.safeParse({ type: 'other', id: 'user-id' }).success).toBe(false)
    expect(isUserOwner({ createdBy: 'user-id' } as never, 'user-id')).toBe(false)
    expect(isUserOwner({ owner: { type: 'tenant', id: 'user-id' } }, 'user-id')).toBe(false)
    expect(isUserOwner({ owner: userOwner(UNKNOWN_USER_ID) }, UNKNOWN_USER_ID)).toBe(false)
  })

  it('reserves the metadata field and preserves its contract in content schemas', () => {
    expect(
      () => new ContentType({ name: 'ReservedOwner', fields: { owner: Fields.string() } })
    ).toThrow('reserved')
    const data = {
      _type: Article.name,
      _id: 'document-id',
      title: 'Title',
      slug: 'slug',
      owner: userOwner('user-id'),
    }
    expect(Article.getInputSchema().parse(data).owner).toEqual(userOwner('user-id'))
    expect(Article.getOutputSchema().parse(data).owner).toEqual(userOwner('user-id'))
    expect(Article.getPopulatedSchema().parse(data).owner).toEqual(userOwner('user-id'))
  })
})

describe.skipIf(!process.env.RAKUN_TEST_MONGO_URI)('explicit ownership', () => {
  let db: DBService
  let raw: Db
  let author: ManagerUserSchema
  let editor: ManagerUserSchema
  const context = (user: ManagerUserSchema): RakunRequestContext => ({ user, getUser: () => user })
  const article = (user = author) =>
    createContent({
      ctx: context(user),
      input: {
        contentType: Article.name,
        data: { _type: Article.name, title: 'Title', slug: crypto.randomUUID() },
      },
    }) as Promise<{ _id: string; owner: unknown; createdBy?: string }>

  beforeAll(async () => {
    rakunBootstrap({
      literals: {},
      contentTypes: [Article],
      routes: [
        {
          key: 'articles',
          contentType: Article.name,
          field: 'slug',
          hasPage: true,
          dynamic: false,
          defaultBasePath: 'articles',
        },
      ],
      mongo: {
        MONGO_URI: mongoTestUri(`cms_test_ownership_${crypto.randomUUID().replaceAll('-', '')}`),
        ENVIRONMENT: 'test',
      },
      logger: { level: 'fatal' },
      platform: createPlatform({ deployment: 'serverless' }),
      syncRoutes: true,
    })
    await ensureRakunInitialized()
    db = await getMongoService()
    raw = db.rawDB as Db
  })
  beforeEach(async () => {
    for (const name of [Article.name, MediaFolder.name, Session.name])
      await raw.collection(name).deleteMany({})
    await raw
      .collection(ManagerUser.name)
      .deleteMany({ _id: { $ne: new ObjectId(UNKNOWN_USER_ID) } })
    const role = await db.create(ManagerRole, {
      _type: ManagerRole.name,
      name: crypto.randomUUID(),
      permissions: [`content.${Article.name}.own`, 'content.Media.own'],
    })
    const makeUser = async () => {
      const email = `${crypto.randomUUID()}@example.test`
      const user = await db.create(ManagerUser, {
        _type: ManagerUser.name,
        user: email,
        email,
        password: 'a-test-password',
        twoFactorEnabled: false,
        role: { _id: role._id, contentType: ManagerRole.name, type: 'existing' },
      })
      return { ...user, role } as unknown as ManagerUserSchema
    }
    author = await makeUser()
    editor = await makeUser()
  })
  afterAll(async () => {
    try {
      if (raw?.databaseName.startsWith('cms_test_ownership_')) await raw.dropDatabase()
    } finally {
      await shutdownRakun()
    }
  })

  it('uses the owner for core checks, listings, reviews and manager helpers after authorship changes', async () => {
    const document = await article()
    await db.update(Article, document._id, { createdBy: editor._id })
    const saved = await db.get(Article, document._id)
    expect(saved.owner).toEqual(userOwner(author._id))
    expect(saved.createdBy).toBe(editor._id)
    await checkOwnership({
      ctx: context(author),
      contentType: Article,
      id: saved._id,
      permission: 'updateAny',
    })
    await expect(
      checkOwnership({
        ctx: context(editor),
        contentType: Article,
        id: saved._id,
        permission: 'readAny',
      })
    ).rejects.toThrow('FORBIDDEN')
    expect(isUserOwner(saved, author._id)).toBe(true)
    expect(getUserOwnerId(saved)).toBe(author._id)
    expect(canReadReviewDocument(Article, saved, author)).toBe(true)
    expect(canWriteReviewDocument(Article, saved, editor)).toBe(false)
    for (const [user, expected] of [
      [author, 1],
      [editor, 0],
    ] as const) {
      const result = await listHandler({
        ctx: context(user),
        input: {
          contentType: Article.name,
          query: { options: { fields: ['title', 'createdBy'] } },
        },
      })
      expect(result.totalItems).toBe(expected)
      if (expected) expect(result.items[0]?.owner).toEqual(userOwner(author._id))
    }
  })

  it('assigns the acting creator and ignores forged owner and family metadata on ordinary creation', async () => {
    const source = await article()
    const created = (await createContent({
      ctx: context(editor),
      input: {
        contentType: Article.name,
        data: {
          _type: Article.name,
          title: 'Forged',
          slug: 'forged',
          owner: userOwner(author._id),
          createdBy: author._id,
          _localeVariantGroupId: source._id,
          _localeVariantRole: 'variant',
        },
      },
    })) as Record<string, unknown>
    expect(created.owner).toEqual(userOwner(editor._id))
    expect(created.createdBy).toBe(editor._id)
    expect(getLocaleVariantGroupId(created as never)).toBe(created._id)
  })

  it('rejects direct, dotted, bulk and generic owner changes and excludes them from collaborative saves', async () => {
    const document = await article()
    for (const owner of [userOwner(editor._id), { type: 'tenant', id: editor._id }, null]) {
      await expect(db.update(Article, document._id, { owner } as never)).rejects.toThrow(
        'FORBIDDEN'
      )
      await expect(
        updateContent({
          ctx: context(author),
          input: { contentType: Article.name, id: document._id, data: { owner } },
        })
      ).rejects.toThrow('FORBIDDEN')
    }
    await expect(db.updateMany(Article, {}, { owner: userOwner(editor._id) })).rejects.toThrow(
      'FORBIDDEN'
    )
    await expect(
      db.update(Article, document._id, { 'owner.id': editor._id } as never)
    ).rejects.toThrow('FORBIDDEN')
    await expect(db.updateMany(Article, {}, { owner: undefined })).rejects.toThrow('FORBIDDEN')
    expect(
      toEditableContentSnapshot(Article, {
        ...document,
        owner: userOwner(editor._id),
        createdBy: editor._id,
      })
    ).not.toHaveProperty('owner')
    expect((await db.get(Article, document._id)).owner).toEqual(userOwner(author._id))
  })

  it('creates independent duplicates for the duplicating user and preserves family ownership for draft variants', async () => {
    const source = await article()
    const privilegedEditor = {
      ...editor,
      role: {
        ...editor.role,
        permissions: [...editor.role.permissions, `content.${Article.name}.readAny`],
      },
    }
    const copy = (await duplicateContent({
      ctx: context(privilegedEditor),
      input: { contentType: Article.name, id: source._id },
    })) as Record<string, unknown>
    expect(copy.owner).toEqual(userOwner(editor._id))
    expect(copy.createdBy).toBe(editor._id)
    expect(getLocaleVariantGroupId(copy as never)).toBe(copy._id)
    await expect(
      createContentVersion({
        ctx: context(privilegedEditor),
        input: { contentType: Article.name, documentId: source._id, name: 'Unauthorized draft' },
      })
    ).rejects.toThrow('FORBIDDEN')
    const editingUser = {
      ...privilegedEditor,
      role: {
        ...privilegedEditor.role,
        permissions: [...privilegedEditor.role.permissions, `content.${Article.name}.updateAny`],
      },
    }
    const variant = await createContentVersion({
      ctx: context(editingUser),
      input: {
        contentType: Article.name,
        documentId: source._id,
        name: 'Draft',
        data: { owner: userOwner(editor._id) },
      },
    })
    expect(variant.document.owner).toEqual(userOwner(author._id))
    expect(variant.document.createdBy).toBe(author._id)
  })

  it('preserves current ownership and original authorship when restoring historical metadata', async () => {
    const document = await article()
    const [version] = await db.versions.list({
      contentType: Article.name,
      documentId: document._id,
    })
    await raw.collection('ContentVersion').updateOne(
      { _id: new ObjectId(version!._id) },
      {
        $set: {
          'snapshot.owner': { type: 'user', id: new ObjectId(editor._id) },
          'snapshot.createdBy': new ObjectId(editor._id),
        },
      }
    )
    await db.versions.restore({ versionId: version!._id })
    const restored = await db.get(Article, document._id)
    expect(restored.owner).toEqual(userOwner(author._id))
    expect(restored.createdBy).toBe(author._id)
  })

  it('preserves historical variant authorship when it differs from the primary author', async () => {
    const primary = await article()
    const variant = await db.create(Article, {
      _type: Article.name,
      title: 'Variant',
      slug: 'variant',
      _localeVariantGroupId: primary._id,
      _localeVariantRole: 'variant',
    })
    const [version] = await db.versions.list({ contentType: Article.name, documentId: variant._id })
    // Legacy variants may have different original creators; migration does not rewrite them.
    await raw
      .collection(Article.name)
      .updateOne(
        { _id: new ObjectId(variant._id) },
        { $set: { createdBy: new ObjectId(editor._id) } }
      )
    await db.versions.restore({ versionId: version!._id })
    const restored = await db.get(Article, variant._id)
    expect(restored.createdBy).toBe(editor._id)
    expect(restored.owner).toEqual(userOwner(author._id))
  })

  it('restores deleted documents with a deleted owner to Unknown while retaining their author', async () => {
    const document = await article()
    const [version] = await db.versions.list({
      contentType: Article.name,
      documentId: document._id,
    })
    await db.delete(Article, { _id: document._id })
    await db.delete(ManagerUser, { _id: author._id })
    await db.versions.restore({ versionId: version!._id })
    const restored = await db.get(Article, document._id)
    expect(restored.owner).toEqual(userOwner(UNKNOWN_USER_ID))
    expect(restored.createdBy).toBe(author._id)
  })

  it('preserves current ownership when restoring an older administrative backup', async () => {
    const document = await article()
    const backup = await db.backups.create({ contentTypes: [Article.name] })
    // Simulate a later accepted transfer without coupling this regression to it.
    await raw
      .collection(Article.name)
      .updateOne(
        { _id: new ObjectId(document._id) },
        { $set: { owner: { type: 'user', id: new ObjectId(editor._id) } } }
      )
    await db.backups.restore({ backupId: backup._id })
    expect((await db.get(Article, document._id)).owner).toEqual(userOwner(editor._id))
    expect((await db.get(Article, document._id)).createdBy).toBe(author._id)
    await db.update(Article, document._id, { title: 'Editable after restore' })
    const restored = await db.get(Article, document._id)
    expect(restored.title).toBe('Editable after restore')
    const versions = await db.versions.list({ contentType: Article.name, documentId: document._id })
    expect(versions[0]!.revision).toBe(restored._revision)
  })

  it('rejects a user backup that removes a current owner before changing live records', async () => {
    const document = await article()
    const backup = await db.backups.create({ contentTypes: [ManagerUser.name] })
    await raw
      .collection('BackupDocument')
      .deleteOne({ backupId: backup._id, documentId: author._id })
    await expect(db.backups.restore({ backupId: backup._id })).rejects.toThrow('CONFLICT')
    expect(await db.find(ManagerUser, { _id: author._id })).not.toBeNull()
    expect((await db.get(Article, document._id)).owner).toEqual(userOwner(author._id))
  })

  it('backfills valid, deleted and absent authors and resumes after a partial failure', async () => {
    const valid = new ObjectId(),
      deleted = new ObjectId(),
      missing = new ObjectId()
    const deletedAuthor = new ObjectId()
    await raw.collection(Article.name).insertMany([
      { _id: valid, _type: Article.name, title: 'Valid', createdBy: new ObjectId(author._id) },
      { _id: deleted, _type: Article.name, title: 'Deleted', createdBy: deletedAuthor },
      { _id: missing, _type: Article.name, title: 'Missing' },
    ])
    const collection = raw.collection(Article.name)
    const original = collection.updateOne.bind(collection)
    let writes = 0
    const write = spyOn(collection, 'updateOne').mockImplementation(
      (...args: Parameters<typeof original>) => {
        if (++writes === 2) throw new Error('injected failure')
        return original(...args)
      }
    )
    // Keep driver collection identity stable while injecting the second write failure.
    const originalCollection = raw.collection.bind(raw)
    const collections = spyOn(raw, 'collection').mockImplementation(
      (name: string, ...args: never[]) =>
        name === Article.name ? collection : originalCollection(name, ...args)
    )
    try {
      await expect(runOwnershipMigration(db)).rejects.toThrow('injected failure')
    } finally {
      write.mockRestore()
      collections.mockRestore()
    }
    expect(await raw.collection(Article.name).countDocuments({ owner: { $exists: true } })).toBe(1)
    await runOwnershipMigration(db)
    await runOwnershipMigration(db)
    expect((await db.get(Article, String(valid))).owner).toEqual(userOwner(author._id))
    expect((await db.get(Article, String(deleted))).owner).toEqual(userOwner(UNKNOWN_USER_ID))
    expect((await db.get(Article, String(deleted))).createdBy).toBe(String(deletedAuthor))
    expect((await db.get(Article, String(missing))).createdBy).toBeUndefined()
    expect((await db.get(Article, String(missing))).owner).toEqual(userOwner(UNKNOWN_USER_ID))
    const events = await queryEvents({
      types: [
        'ownership.migrate.attempted',
        'ownership.migrate.failed',
        'ownership.migrate.succeeded',
      ],
      limit: 100,
    })
    const phases = events.items.map((event) => event.type)
    expect(phases).toContain('ownership.migrate.failed')
    expect(phases).toContain('ownership.migrate.succeeded')
    expect(JSON.stringify(events.items)).not.toContain('injected failure')
    expect(JSON.stringify(events.items)).not.toContain('Valid')
  })

  it('backfills variants from the primary owner even when creators differ', async () => {
    const primary = new ObjectId(),
      variant = new ObjectId()
    await raw.collection(Article.name).insertMany([
      {
        _id: variant,
        _type: Article.name,
        _localeVariantRole: 'variant',
        _localeVariantGroupId: primary,
        createdBy: new ObjectId(editor._id),
      },
      {
        _id: primary,
        _type: Article.name,
        _localeVariantRole: 'primary',
        _localeVariantGroupId: primary,
        createdBy: new ObjectId(author._id),
      },
    ])
    await runOwnershipMigration(db)
    expect((await db.get(Article, String(variant))).owner).toEqual(userOwner(author._id))
    expect((await db.get(Article, String(variant))).createdBy).toBe(editor._id)
  })

  it('rejects new explicit ownership by a deleted user and upserts without reassigning the owner', async () => {
    const document = await article()
    await db.delete(ManagerUser, { _id: editor._id })
    await expect(
      db.create(Article, {
        _type: Article.name,
        title: 'Deleted owner',
        slug: 'deleted-owner',
        owner: userOwner(editor._id),
      })
    ).rejects.toThrow('FORBIDDEN')
    await db.upsert(
      Article,
      { _id: document._id },
      { _type: Article.name, title: 'Updated', slug: 'upsert', owner: userOwner(editor._id) }
    )
    expect((await db.get(Article, document._id)).owner).toEqual(userOwner(author._id))
  })

  it('prevents technical-user authentication, own access, grants, deletion and role updates', async () => {
    const technical = {
      ...author,
      _id: UNKNOWN_USER_ID,
      role: { ...author.role, name: 'admin', permissions: ['*'] },
    }
    expect(hasPermissions(technical, [`content.${Article.name}.own`])).toBe(false)
    expect(isUserOwner({ owner: userOwner(UNKNOWN_USER_ID) }, UNKNOWN_USER_ID)).toBe(false)
    await expect(completePrimaryAuthentication(UNKNOWN_USER_ID)).rejects.toThrow('FORBIDDEN')
    await expect(
      db.create(Session, {
        _type: Session.name,
        token: 'forbidden',
        user: { _id: UNKNOWN_USER_ID, type: 'existing', contentType: ManagerUser.name },
        expiresAt: new Date(Date.now() + 60000),
      })
    ).rejects.toThrow('FORBIDDEN')
    await raw.collection(Session.name).insertOne({
      token: 'legacy-technical',
      user: { _id: new ObjectId(UNKNOWN_USER_ID) },
      expiresAt: new Date(Date.now() + 60000),
    })
    const ctx = { ...context(author), req: { cookies: { session: 'legacy-technical' } } }
    expect(await getUser(ctx)).toBeNull()
    await expect(
      db.update(ManagerUser, UNKNOWN_USER_ID, {
        role: { _id: author.role._id, contentType: ManagerRole.name, type: 'existing' },
      })
    ).rejects.toThrow('FORBIDDEN')
    await expect(db.updateMany(ManagerUser, {}, { password: 'a-new-password' })).rejects.toThrow(
      'FORBIDDEN'
    )
    await expect(
      db.update(ManagerRole, UNKNOWN_ROLE_ID, { name: 'admin', permissions: ['*'] })
    ).rejects.toThrow('FORBIDDEN')
    await expect(db.delete(ManagerUser, { _id: UNKNOWN_USER_ID })).rejects.toThrow('FORBIDDEN')
  })

  it('blocks deletion while content is owned and retains deleted author identifiers afterwards', async () => {
    const document = await article()
    await db.update(Article, document._id, { createdBy: editor._id })
    await expect(db.delete(ManagerUser, { _id: author._id })).rejects.toThrow('CONFLICT')
    await db.delete(ManagerUser, { _id: editor._id })
    expect((await db.get(Article, document._id)).createdBy).toBe(editor._id)
    expect(fallbackMentionUser(editor._id)).toMatchObject({
      _id: editor._id,
      missing: true,
      user: '',
    })
    await db.delete(Article, { _id: document._id })
    await db.delete(ManagerUser, { _id: author._id })
  })

  it('applies ownership to folders and preserves global Any permissions without tenants', async () => {
    const folder = await createFolderHandler({
      ctx: context(author),
      input: { name: 'Owned folder' },
    })
    await db.update(MediaFolder, folder._id, { createdBy: editor._id })
    expect((await listFoldersHandler({ ctx: context(editor), input: {} })).items).toHaveLength(0)
    await expect(
      deleteFolderHandler({ ctx: context(editor), input: { id: folder._id } })
    ).rejects.toThrow('FORBIDDEN')
    const privilegedEditor = {
      ...editor,
      role: {
        ...editor.role,
        permissions: [
          ...editor.role.permissions,
          'content.Media.readAny',
          'content.Media.deleteAny',
          `content.${Article.name}.readAny`,
          `content.${Article.name}.updateAny`,
        ],
      },
    }
    expect(
      (await listFoldersHandler({ ctx: context(privilegedEditor), input: {} })).items
    ).toHaveLength(1)
    await deleteFolderHandler({ ctx: context(privilegedEditor), input: { id: folder._id } })
    const document = await article()
    await checkOwnership({
      ctx: context(privilegedEditor),
      contentType: Article,
      id: document._id,
      permission: 'updateAny',
    })
    await expect(
      db.create(Article, {
        _type: Article.name,
        title: 'Tenant',
        slug: 'tenant',
        owner: { type: 'tenant', id: author._id },
      })
    ).rejects.toThrow('FORBIDDEN')
  })
})
