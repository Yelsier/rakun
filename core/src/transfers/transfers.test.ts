import { Media, MediaFolder, ContentReviewPolicy } from '../internal-content-types'
import { getEventLogService } from '../eventLog'
import { getRakunBootstrapOptions } from '../bootstrapState'
import { UNKNOWN_USER_ID } from '../lib/ownership'
import { afterAll, beforeAll, beforeEach, describe, expect, it, spyOn } from 'bun:test'
import { ObjectId, type Db } from 'mongodb'
import { mongoTestUri } from '../../test-utils/mongo'
import { ensureRakunInitialized, rakunBootstrap, shutdownRakun } from '../index'
import ContentType from '../lib/ContentType'
import { Fields } from '../lib/fields'
import { createPlatform } from '../platform'
import { getMongoService } from '../orm'
import type { DBService } from '../orm/dbService'
import { ManagerUser, ManagerRole, TenantRole, RouteLocaleVariant } from '../internal-content-types'
import type { ManagerUserSchema } from '../internal-content-types/ManagerUser'
import type { RakunRequestContext } from '../api/context'
import { createManagerOperationDefinitions } from '../api/operations/manager'
import { getHandler } from '../api/routes/manager/get'
import { getAppErrorShape } from '../lib/errors'
import { getOwnershipTransferPermission } from '../lib/Permissions'
import { withOwnershipWrite } from './persistence'
import { getMediaService } from '../media'
import { getEventService } from '../events'
import { getDocumentReviewPolicy } from '../api/utils/reviews'
import { withManagerSpace } from '../tenants/context'
import { serializePreviewData } from '../api/utils/previewData'
import { prepareBackupOwnership } from '../orm/backupOwnership'

const Related = new ContentType({
  name: 'TransferRelated',
  fields: {
    title: Fields.string().required(),
    link: Fields.contentReference('TransferArticle').optional(),
  },
  documentVisibility: true,
})
const Embedded = new ContentType({
  name: 'TransferEmbedded',
  fields: { title: Fields.string(), media: Fields.file().type('Any').optional() },
})

const Article = new ContentType({
  name: 'TransferArticle',
  fields: {
    title: Fields.string().required(),
    password: Fields.string().optional(),
    media: Fields.file().type('Any').optional(),
    related: Fields.contentReference(Related.name).optional(),
    relation: Fields.relation(Related, 'existing').optional(),
    inbound: Fields.contentReference('TransferArticle').optional(),
    embedded: Fields.relation(Embedded, 'new').optional(),
    link: Fields.link().optional(),
    body: Fields.string().type('RichText').optional(),
  },
  iterator: [{ contentType: Embedded, type: 'new' }],
  versioning: true,
  documentVisibility: true,
})
const own = `content.${Article.name}.own`
const transfer = `content.${Article.name}.transfer`
const update = `content.${Article.name}.updateAny`
const read = `content.${Article.name}.readAny`
const ctx = (user: ManagerUserSchema, tenantId?: string): RakunRequestContext => ({
  user,
  tenantId,
  getUser: () => user,
})
const newId = () => new ObjectId().toHexString()

describe.skipIf(!process.env.RAKUN_TEST_MONGO_URI)('accepted ownership transfers and moves', () => {
  let db: DBService
  let raw: Db
  let operations: ReturnType<typeof createManagerOperationDefinitions>
  let ana: ManagerUserSchema
  let luis: ManagerUserSchema
  let other: ManagerUserSchema
  let admin: ManagerUserSchema
  let transactional = false
  let tenant: string
  let beta: string
  const objects = new Map<string, Uint8Array>()
  const call = async (
    name: keyof typeof operations,
    user = ana,
    input?: unknown,
    tenantId?: string
  ): Promise<any> => {
    const operation = operations[name]
    const parsed = operation.input ? operation.input.parse(input) : undefined
    const result = await operation.resolve({ ctx: ctx(user, tenantId), input: parsed } as never)
    const output = operation.output.parse(result)
    await operation.onSuccess?.({ ctx: ctx(user, tenantId), result: output } as never)
    return output
  }
  const account = async (name: string, permissions = [own, transfer]) => {
    const role = await db.create(ManagerRole, { _type: 'ManagerRole', name, permissions })
    const user = await db.create(ManagerUser, {
      _type: 'ManagerUser',
      user: name,
      email: `${name}@example.test`,
      password: 'TestTransfer123!',
      twoFactorEnabled: false,
      role: { type: 'existing', contentType: 'ManagerRole', _id: role._id },
    })
    return { ...user, role } as unknown as ManagerUserSchema
  }
  const article = (tenantId?: string, ownerId = ana._id) =>
    db.create(Article, {
      _type: Article.name,
      title: 'Source content',
      password: 'must-not-leak',
      createdBy: ownerId,
      _visibility: 'published',
      ...(tenantId ? { tenantId } : {}),
    } as never)
  const request = (
    documentId: string,
    recipient = { type: 'user', id: luis._id },
    user = ana,
    tenantId?: string,
    id = newId()
  ) =>
    call(
      'manager.transfers.request',
      user,
      { id, contentType: Article.name, documentId, recipient },
      tenantId
    )
  const accept = (p: any, user = luis, tenantId?: string) =>
    call('manager.transfers.accept', user, { id: p.id, version: p.version }, tenantId)
  const join = async (
    user: ManagerUserSchema,
    tenantId: string,
    permissions = [own, transfer, update, read]
  ) => {
    const role = await call(
      'manager.tenant.roles.save',
      admin,
      { name: newId(), permissions },
      tenantId
    )
    const invite = await call(
      'manager.tenant.invitations.create',
      admin,
      { userId: user._id, roleId: role.id },
      tenantId
    )
    await call('manager.invitations.accept', user, { id: invite.id })
    return role
  }
  beforeAll(async () => {
    rakunBootstrap({
      literals: {},
      contentTypes: [Article, Related, Embedded],
      media: {
        adapter: {
          putObject: async ({ key, content }) => {
            objects.set(key, content.slice())
          },
          readObject: async ({ key }) => {
            if (!objects.has(key))
              throw Object.assign(new Error('missing object'), { code: 'ENOENT' })
            return objects.get(key)!.slice()
          },
          headObject: async ({ key }) => {
            if (!objects.has(key)) throw new Error('missing object')
            return { size: objects.get(key)!.length, mime: 'application/octet-stream' }
          },
          deleteObject: async ({ key }) => {
            objects.delete(key)
          },
          publicUrl: () => null,
          createPresignedGet: async ({ key }) => ({
            url: `https://files.example.test/${key}`,
            expiresAt: new Date(Date.now() + 60_000),
          }),
          createPresignedPut: async ({ key }) => ({
            key,
            url: 'https://files.example.test/upload',
          }),
        },
      },
      tenants: { enabled: true },
      eventSystem: { enabled: process.env.RAKUN_TRANSFER_DURABLE_TESTS === '1' },
      mongo: { MONGO_URI: mongoTestUri(`cms_test_transfers_${newId()}`), ENVIRONMENT: 'test' },
      platform: createPlatform({ deployment: 'serverless' }),
      logger: { level: 'fatal' },
      syncRoutes: false,
    })
    await ensureRakunInitialized()
    db = await getMongoService()
    raw = db.rawDB as Db
    operations = createManagerOperationDefinitions()
    transactional = (await call('manager.transfers.capabilities', await account('capability')))
      .acceptance
  })
  beforeEach(async () => {
    for (const name of [
      Article.name,
      'ContentTransfer',
      'RakunOwnershipWriteFence',
      'Tenant',
      'TenantMembership',
      'TenantInvitation',
      'TenantRole',
      'ContentVersion',
      'RouteLocaleVariant',
      'RakunEventLog',
      Related.name,
      'Media',
      'MediaFolder',
      'ContentTemplate',
      'RakunMovedContent',
      'RakunTransferPreparation',
      '_rakun_schedules',
      '_rakun_task_jobs',
      'RouteMap',
      'ContentComment',
      'ContentReviewPolicy',
    ])
      await raw.collection(name).deleteMany({})
    objects.clear()
    const unique = newId()
    ana = await account(`ana-${unique}`)
    luis = await account(`luis-${unique}`)
    other = await account(`other-${unique}`)
    admin = await account(`admin-${unique}`, [
      own,
      read,
      update,
      transfer,
      'tenants.create',
      'tenants.accessAny',
      'tenants.ceiling.configure',
      'tenant.roles.manage',
      'tenant.members.manage',
    ])
    const ceiling = [
      own,
      read,
      update,
      transfer,
      'content.Media.own',
      'content.Media.transfer',
      'content.Media.updateAny',
      `content.${Related.name}.own`,
      `content.${Related.name}.transfer`,
      'tenant.roles.manage',
      'tenant.members.manage',
    ]
    tenant = (
      await call('manager.tenants.create', admin, {
        name: 'Acme',
        ceiling,
        initialRoleName: 'Local admin',
      })
    ).id
    beta = (
      await call('manager.tenants.create', admin, {
        name: 'Beta',
        ceiling,
        initialRoleName: 'Local admin',
      })
    ).id
  })
  afterAll(async () => {
    try {
      if (raw?.databaseName.startsWith('cms_test_transfers_')) await raw.dropDatabase()
    } finally {
      await shutdownRakun()
    }
  })
  it('requires a separate permission in addition to source editing', async () => {
    expect(getOwnershipTransferPermission(Article)).toBe(transfer)
    const d = await article()
    await db.update(ManagerRole, ana.role._id, { permissions: [own] })
    await expect(request(d._id)).rejects.toThrow('FORBIDDEN')
    await db.update(ManagerRole, ana.role._id, { permissions: [transfer] })
    await expect(request(d._id)).rejects.toThrow('FORBIDDEN')
    expect((await db.get(Article, d._id)).owner).toEqual({ type: 'user', id: ana._id })
  })
  it('previews only the proposed family without granting source reads or exposing secrets/history', async () => {
    const d = await article()
    const p = await request(d._id)
    await expect(
      getHandler({ ctx: ctx(luis), input: { contentType: Article.name, id: d._id } })
    ).rejects.toThrow()
    const preview = await call('manager.transfers.get', luis, { id: p.id })
    expect(preview.documents).toHaveLength(1)
    expect(preview.documents[0].title).toBe('Source content')
    expect(preview.documents[0].password).toBeUndefined()
    expect(preview.proposal.status).toBe('pending')
    expect(preview.canAccept).toBe(transactional)
    expect((await db.get(Article, d._id)).owner).toEqual({ type: 'user', id: ana._id })
    await expect(call('manager.transfers.get', other, { id: p.id })).rejects.toThrow('FORBIDDEN')
    expect((await call('manager.transfers.list', other, {})).items).toHaveLength(0)
  })
  it('rejects direct owner changes and hides internal proposal CRUD', async () => {
    const d = await article()
    await expect(
      db.update(Article, d._id, { owner: { type: 'user', id: luis._id } } as never)
    ).rejects.toThrow('FORBIDDEN')
    await expect(
      call('manager.get', ana, { contentType: 'ContentTransfer', id: newId() })
    ).rejects.toThrow('FORBIDDEN')
  })
  it('invalidates when a variant is edited, created, deleted or restored', async () => {
    const d = await article()
    const p = await request(d._id)
    await db.update(Article, d._id, { title: 'Edited' })
    expect((await call('manager.transfers.get', luis, { id: p.id })).proposal.status).toBe(
      'invalidated'
    )
    const p2 = await request(d._id)
    const variant = await db.create(Article, {
      _type: Article.name,
      title: 'Variant',
      createdBy: ana._id,
      _localeVariantGroupId: d._id,
      _localeVariantRole: 'variant',
    } as never)
    expect((await call('manager.transfers.get', luis, { id: p2.id })).documents).toHaveLength(0)
    const p3 = await request(d._id)
    await db.delete(Article, { _id: variant._id })
    expect((await call('manager.transfers.get', luis, { id: p3.id })).proposal.status).toBe(
      'invalidated'
    )
    const p4 = await request(d._id)
    const version = (await db.versions.list({ contentType: Article.name, documentId: d._id }))[0]!
    await db.versions.restore({ versionId: version._id })
    expect((await call('manager.transfers.get', luis, { id: p4.id })).proposal.status).toBe(
      'invalidated'
    )
  })
  it('detects raw document changes and locale assignment changes before preview', async () => {
    const d = await article()
    const p = await request(d._id)
    await raw
      .collection(Article.name)
      .updateOne({ _id: new ObjectId(d._id) }, { $set: { title: 'Changed outside ORM' } })
    expect((await call('manager.transfers.get', luis, { id: p.id })).documents).toHaveLength(0)
    const p2 = await request(d._id)
    await raw.collection(RouteLocaleVariant.name).insertOne({
      contentType: Article.name,
      groupId: new ObjectId(d._id),
      languageId: new ObjectId(),
    })
    expect((await call('manager.transfers.get', luis, { id: p2.id })).proposal.status).toBe(
      'invalidated'
    )
  })
  it('supports cancellation/decline and rejects third parties and reused request identities', async () => {
    const d = await article()
    const p = await request(d._id)
    expect((await request(d._id, undefined, ana, undefined, p.id)).id).toBe(p.id)
    await expect(
      request(d._id, { type: 'user', id: other._id }, ana, undefined, p.id)
    ).rejects.toThrow('CONFLICT')
    await expect(call('manager.transfers.cancel', other, { id: p.id })).rejects.toThrow('FORBIDDEN')
    expect((await call('manager.transfers.decline', luis, { id: p.id })).status).toBe('declined')
    const p2 = await request(d._id)
    expect((await call('manager.transfers.cancel', ana, { id: p2.id })).status).toBe('cancelled')
  })
  it('requires active recipient membership and rejects another space or tenant owner', async () => {
    await join(ana, tenant)
    const d = await article(tenant)
    await expect(request(d._id, undefined, ana, tenant)).rejects.toThrow('FORBIDDEN')
    await join(luis, tenant)
    await expect(request(d._id, { type: 'tenant', id: beta }, ana, tenant)).rejects.toThrow(
      'FORBIDDEN'
    )
    const p = await request(d._id, undefined, ana, tenant)
    await expect(call('manager.transfers.get', luis, { id: p.id }, beta)).rejects.toThrow()
    await call('manager.tenant.members.revoke', admin, { userId: luis._id }, tenant)
    await expect(call('manager.transfers.get', luis, { id: p.id }, tenant)).rejects.toThrow(
      'FORBIDDEN'
    )
  })
  it('records safe request/invalidation/outcome events without content payloads', async () => {
    const d = await article()
    const p = await request(d._id)
    await db.update(Article, d._id, { title: 'private updated text' })
    await call('manager.transfers.get', luis, { id: p.id })
    const events = await raw
      .collection('RakunEventLog')
      .find({ type: /^ownership.transfer/ })
      .toArray()
    expect(events.map((e) => e.type).sort()).toEqual([
      'ownership.transfer.invalidated',
      'ownership.transfer.requested',
    ])
    expect(JSON.stringify(events)).not.toContain('private updated text')
    expect(JSON.stringify(events)).not.toContain('must-not-leak')
    await expect(call('manager.transfers.get', other, { id: p.id })).rejects.toThrow()
    expect(
      await raw.collection('RakunEventLog').countDocuments({ type: 'api.operation.failed' })
    ).toBeGreaterThan(0)
  })
  it('does not partially accept on standalone MongoDB', async () => {
    if (transactional) return
    const d = await article()
    const p = await request(d._id)
    await expect(accept(p)).rejects.toThrow('FEATURE_UNSUPPORTED')
    expect((await db.get(Article, d._id)).owner).toEqual({ type: 'user', id: ana._id })
    expect((await call('manager.transfers.get', luis, { id: p.id })).proposal.status).toBe(
      'pending'
    )
  })
  it('atomically accepts all variants, retaining authorship, publication, revisions and history', async () => {
    if (!transactional) return
    const d = await article()
    const variant = await db.create(Article, {
      _type: Article.name,
      title: 'Translation variant',
      createdBy: ana._id,
      _localeVariantGroupId: d._id,
      _localeVariantRole: 'variant',
      _visibility: 'draft',
    } as never)
    const history = await raw
      .collection('ContentVersion')
      .countDocuments({ contentType: Article.name })
    const p = await request(variant._id)
    await expect(accept(p, other)).rejects.toThrow('FORBIDDEN')
    expect((await accept(p)).status).toBe('accepted')
    for (const original of [d, variant]) {
      const current = await db.get(Article, original._id)
      expect(current).toEqual({ ...original, owner: { type: 'user', id: luis._id } })
    }
    expect(
      await raw.collection('ContentVersion').countDocuments({ contentType: Article.name })
    ).toBe(history)
    expect((await accept(p)).status).toBe('accepted')
    expect(
      await raw.collection('RakunEventLog').countDocuments({ type: 'ownership.transfer.accepted' })
    ).toBe(1)
  })
  it('rechecks lost sender/destination grants even when sessions retain their old roles', async () => {
    if (!transactional) return
    const d = await article()
    const p = await request(d._id)
    await db.update(ManagerRole, ana.role._id, { permissions: [own] })
    await expect(accept(p)).rejects.toThrow('FORBIDDEN')
    await db.update(ManagerRole, ana.role._id, { permissions: [own, transfer] })
    await db.update(ManagerRole, luis.role._id, { permissions: [transfer] })
    await expect(accept(p)).rejects.toThrow('FORBIDDEN')
    expect((await db.get(Article, d._id)).owner).toEqual(d.owner)
  })
  it('commits invalidation on a stale acceptance and rejects a different reviewed version', async () => {
    if (!transactional) return
    const d = await article()
    const p = await request(d._id)
    await expect(accept({ ...p, version: 'different' })).rejects.toThrow('CONFLICT')
    await raw
      .collection(Article.name)
      .updateOne({ _id: new ObjectId(d._id) }, { $set: { title: 'Changed' } })
    await expect(accept(p)).rejects.toThrow('CONFLICT')
    expect(
      (await raw.collection('ContentTransfer').findOne({ _id: new ObjectId(p.id) }))?.status
    ).toBe('invalidated')
  })
  it('allows the sender to explicitly accept for the receiving tenant and preserves editorial state', async () => {
    if (!transactional) return
    await join(ana, tenant)
    const d = await db.create(Article, {
      _type: Article.name,
      title: 'User-owned in Acme',
      tenantId: tenant,
      createdBy: ana._id,
      owner: { type: 'user', id: ana._id },
    } as never)
    await raw
      .collection(Article.name)
      .updateOne(
        { _id: new ObjectId(d._id) },
        { $set: { _editorialRoleId: new ObjectId(), _visibility: 'published' } }
      )
    const before = await db.get(Article, d._id)
    const p = await request(d._id, { type: 'tenant', id: tenant }, ana, tenant)
    expect((await accept(p, ana, tenant)).status).toBe('accepted')
    expect(await db.get(Article, d._id)).toEqual({
      ...before,
      owner: { type: 'tenant', id: tenant },
    })
  })
  it('rechecks tenant membership, local role and ceiling at acceptance', async () => {
    if (!transactional) return
    const senderRole = await join(ana, tenant)
    const targetRole = await join(luis, tenant)
    const d = await article(tenant)
    const p = await request(d._id, undefined, ana, tenant)
    await db.update(TenantRole, targetRole.id, { permissions: [own] })
    await expect(accept(p, luis, tenant)).rejects.toThrow('FORBIDDEN')
    await db.update(TenantRole, targetRole.id, { permissions: [own, transfer] })
    await db.update(TenantRole, senderRole.id, { permissions: [transfer] })
    await expect(accept(p, luis, tenant)).rejects.toThrow('FORBIDDEN')
    expect((await db.get(Article, d._id)).owner).toEqual(d.owner)
  })
  it('rolls back family ownership and outcome together on a mid-acceptance failure', async () => {
    if (!transactional) return
    const d = await article()
    const variant = await db.create(Article, {
      _type: Article.name,
      title: 'Variant',
      createdBy: ana._id,
      _localeVariantGroupId: d._id,
    } as never)
    const p = await request(d._id)
    const collection = raw.collection(Article.name)
    // Collection instances share the prototype used by the transfer connection.
    const original = Object.getPrototypeOf(collection).updateOne
    let writes = 0
    const fault = spyOn(Object.getPrototypeOf(collection), 'updateOne').mockImplementation(
      async function (this: any, filter: any, data: any, options: any) {
        if (this.collectionName === Article.name && data.$set?.owner && ++writes === 2)
          throw new Error('injected transfer failure')
        return original.call(this, filter, data, options)
      }
    )
    try {
      await expect(accept(p)).rejects.toThrow('injected transfer failure')
    } finally {
      fault.mockRestore()
    }
    expect((await db.get(Article, d._id)).owner).toEqual(d.owner)
    expect((await db.get(Article, variant._id)).owner).toEqual(d.owner)
    expect((await call('manager.transfers.get', luis, { id: p.id })).proposal.status).toBe(
      'pending'
    )
    expect(
      await raw.collection('RakunEventLog').countDocuments({ type: 'ownership.transfer.accepted' })
    ).toBe(0)
    expect((await accept(p)).status).toBe('accepted')
  })
  it('handles simultaneous acceptance retries and competing proposals once', async () => {
    if (!transactional) return
    const d = await article()
    const p = await request(d._id)
    const alternate = await request(d._id, { type: 'user', id: other._id })
    const results = await Promise.all([accept(p), accept(p)])
    expect(results.map((p) => p.status)).toEqual(['accepted', 'accepted'])
    expect(
      await raw.collection('RakunEventLog').countDocuments({ type: 'ownership.transfer.accepted' })
    ).toBe(1)
    await expect(accept(alternate, other)).rejects.toThrow('CONFLICT')
    expect((await db.get(Article, d._id)).owner).toEqual({ type: 'user', id: luis._id })
  })
  it('blocks acceptance during a standalone-style content writer, including new variants', async () => {
    if (!transactional) return
    const d = await article()
    const p = await request(d._id)
    await withOwnershipWrite(raw, Article, undefined, async () => {
      await expect(accept(p)).rejects.toThrow('CONFLICT')
    })
    expect((await accept(p)).status).toBe('accepted')
  })
  it('serializes permission revocation racing acceptance without granting a stale role', async () => {
    if (!transactional) return
    const d = await article()
    const p = await request(d._id)
    let readRole!: () => void
    const roleRead = new Promise<void>((resolve) => {
      readRole = resolve
    })
    let release!: () => void
    const changed = new Promise<void>((resolve) => {
      release = resolve
    })
    const prototype = Object.getPrototypeOf(raw.collection('ManagerRole'))
    const original = prototype.findOne
    let paused = false
    const intercept = spyOn(prototype, 'findOne').mockImplementation(async function (
      this: any,
      filter: any,
      options: any
    ) {
      const result = await original.call(this, filter, options)
      if (
        !paused &&
        options?.session &&
        this.collectionName === 'ManagerRole' &&
        String(filter._id) === luis.role._id
      ) {
        paused = true
        readRole()
        await changed
      }
      return result
    })
    const accepting = accept(p).then(
      (value) => ({ value }),
      (error) => ({ error })
    )
    try {
      await roleRead
      await db.update(ManagerRole, luis.role._id, { permissions: [own] })
      release()
      const result = await accepting
      expect('error' in result && getAppErrorShape(result.error)?.key).toBe('FORBIDDEN')
    } finally {
      release()
      intercept.mockRestore()
    }
    expect((await db.get(Article, d._id)).owner).toEqual(d.owner)
  })
  it('does not receive content into an account claimed for deletion', async () => {
    if (!transactional) return
    const d = await article()
    const p = await request(d._id)
    await raw
      .collection('ManagerUser')
      .updateOne(
        { _id: new ObjectId(luis._id) },
        { $set: { _ownershipDeleting: 'interrupted-delete' } }
      )
    await expect(accept(p)).rejects.toThrow('FORBIDDEN')
    expect((await db.get(Article, d._id)).owner).toEqual(d.owner)
    await raw
      .collection('ManagerUser')
      .updateOne({ _id: new ObjectId(luis._id) }, { $unset: { _ownershipDeleting: '' } })
    await accept(p)
    await expect(db.delete(ManagerUser, { _id: luis._id })).rejects.toThrow('CONFLICT')
    expect(((await db.get(ManagerUser, luis._id)) as any)._ownershipDeleting).toBeUndefined()
  })
  it('supports personal transfers while the tenant capability is disabled', async () => {
    const config = getRakunBootstrapOptions()!
    const previous = config.tenants
    config.tenants = { enabled: false }
    try {
      const d = await article()
      const p = await request(d._id)
      expect((await call('manager.transfers.get', luis, { id: p.id })).documents).toHaveLength(1)
      if (transactional) {
        await accept(p)
        expect((await db.get(Article, d._id)).owner).toEqual({ type: 'user', id: luis._id })
      }
    } finally {
      config.tenants = previous
    }
  })
  it('lets an authorized administrator recover an Unknown-owned family', async () => {
    const d = await article(undefined, UNKNOWN_USER_ID)
    const p = await request(d._id, undefined, admin)
    expect(p.sourceOwner).toEqual({ type: 'user', id: UNKNOWN_USER_ID })
    if (transactional) {
      await accept(p)
      expect((await db.get(Article, d._id)).createdBy).toBe(UNKNOWN_USER_ID)
    }
  })
  it('retries custom event-log projection after commit without repeating ownership changes', async () => {
    const config = getRakunBootstrapOptions()!
    const previous = config.eventLog
    const service = getEventLogService()
    config.eventLog = { adapter: service.rawAdapter }
    const record = service.record
    const unavailable = spyOn(service, 'record').mockImplementation(async (event) => {
      if (event.type.startsWith('ownership.transfer.')) throw new Error('test log unavailable')
      return record(event)
    })
    try {
      const d = await article()
      const p = await request(d._id)
      if (transactional) expect((await accept(p)).status).toBe('accepted')
      expect(
        await raw.collection('RakunEventLog').countDocuments({ _transferAuditPending: true })
      ).toBeGreaterThan(0)
      unavailable.mockRestore()
      await call('manager.transfers.capabilities')
      expect(
        await raw.collection('RakunEventLog').countDocuments({ _transferAuditPending: true })
      ).toBe(0)
      expect(
        await raw
          .collection('RakunEventLog')
          .countDocuments({ type: 'ownership.transfer.requested' })
      ).toBe(1)
    } finally {
      unavailable.mockRestore()
      config.eventLog = previous
    }
  })
  it('offers transferable media and folders independently of generic manager type visibility', async () => {
    await db.update(ManagerRole, ana.role._id, {
      permissions: [own, transfer, 'content.Media.own', 'content.Media.transfer'],
    })
    const capabilities = await call('manager.transfers.capabilities')
    expect(capabilities.types).toContain(Article.name)
    expect(capabilities.types).toContain('Media')
    expect(capabilities.types).toContain('MediaFolder')
    const genericTypes = await call('manager.contentTypes')
    expect(genericTypes.some((ct: any) => ct.name === 'Media')).toBe(false)
  })
  it('transfers media and folders without moving their files or changing authorship', async () => {
    for (const user of [ana, luis])
      await db.update(ManagerRole, user.role._id, {
        permissions: [own, transfer, 'content.Media.own', 'content.Media.transfer'],
      })
    const folder = await db.create(MediaFolder, {
      _type: 'MediaFolder',
      name: 'Files',
      path: newId(),
      slug: newId(),
      createdBy: ana._id,
    })
    const media = await db.create(Media, {
      _type: 'Media',
      name: 'File',
      originalName: 'file.txt',
      key: `transfer-${newId()}`,
      access: 'private',
      mime: 'text/plain',
      size: 12,
      uploadedAt: new Date(),
      status: 'uploaded',
      createdBy: ana._id,
    })
    for (const [type, document] of [
      [MediaFolder, folder],
      [Media, media],
    ] as const) {
      const p = await call('manager.transfers.request', ana, {
        id: newId(),
        contentType: type.name,
        documentId: document._id,
        recipient: { type: 'user', id: luis._id },
      })
      expect((await call('manager.transfers.get', luis, { id: p.id })).documents[0]._id).toBe(
        document._id
      )
      if (transactional) {
        await accept(p)
        expect(await db.get(type as typeof Media, document._id)).toEqual({
          ...document,
          owner: { type: 'user', id: luis._id },
        })
      }
    }
  })

  const dependencyGrants = [
    'content.Media.own',
    'content.Media.transfer',
    `content.${Related.name}.own`,
    `content.${Related.name}.transfer`,
  ]
  const grantDependencies = async () => {
    for (const user of [ana, luis])
      await db.update(ManagerRole, user.role._id, {
        permissions: [own, transfer, ...dependencyGrants],
      })
  }
  const move = (
    documentId: string,
    destinationTenantId: string | null = tenant,
    sourceTenantId?: string,
    recipientId = luis._id,
    id = newId()
  ) =>
    call(
      'manager.transfers.request',
      ana,
      {
        id,
        contentType: Article.name,
        documentId,
        destinationTenantId,
        recipient: destinationTenantId
          ? { type: 'tenant', id: destinationTenantId }
          : { type: 'user', id: recipientId },
      },
      sourceTenantId
    )
  const file = async (tenantId?: string, extra: Record<string, unknown> = {}) => {
    const key = `private/test-${newId()}`
    objects.set(key, new TextEncoder().encode('reviewed original bytes'))
    return db.create(Media, {
      _type: 'Media',
      name: 'File',
      originalName: 'file.bin',
      key,
      access: 'private',
      mime: 'application/octet-stream',
      size: objects.get(key)!.length,
      uploadedAt: new Date(),
      status: 'uploaded',
      createdBy: ana._id,
      ...(tenantId ? { tenantId } : {}),
      ...extra,
    } as never)
  }
  const relationTo = (contentType: string, id: string) => ({
    type: 'existing',
    contentType,
    _id: id,
  })

  it('moves Personal to a tenant with explicit recipient acceptance and new draft identities', async () => {
    await join(luis, tenant)
    const source = await article()
    const variant = await db.create(Article, {
      _type: Article.name,
      title: 'Variant',
      createdBy: ana._id,
      _localeVariantGroupId: source._id,
      _localeVariantRole: 'variant',
    } as never)
    const p = await move(source._id)
    expect(p.destinationTenantId).toBe(tenant)
    expect(p.manifest).toHaveLength(2)
    expect((await db.get(Article, source._id)).owner).toEqual(source.owner)
    expect(
      (await call('manager.transfers.list', luis, {}, tenant)).items.map((p: any) => p.id)
    ).toContain(p.id)
    expect((await call('manager.transfers.list', luis, {})).items).toHaveLength(0)
    const preview = await call('manager.transfers.get', luis, { id: p.id }, tenant)
    expect(preview.documents.map((d: any) => d.title).sort()).toEqual(['Source content', 'Variant'])
    expect(preview.documents.every((d: any) => d._visibility === 'draft')).toBe(true)
    await expect(call('manager.transfers.get', other, { id: p.id }, tenant)).rejects.toThrow()
    if (!transactional) return
    await expect(accept(p, ana, tenant)).rejects.toThrow('FORBIDDEN')
    expect((await accept(p, luis, tenant)).status).toBe('accepted')
    for (const original of [source, variant]) {
      expect(
        await raw.collection(Article.name).findOne({ _id: new ObjectId(original._id) })
      ).toBeNull()
      const entry = p.manifest.find((e: any) => e.sourceId === original._id)
      const received = await db.get(Article, entry.destinationId)
      expect(received.owner).toEqual({ type: 'tenant', id: tenant })
      expect(received.tenantId).toBe(tenant)
      expect(received.createdBy).toBe(ana._id)
      expect(received._visibility).toBe('draft')
      expect(received._editorialRoleId).not.toBe(source._editorialRoleId)
    }
    expect((await accept(p, luis, tenant)).status).toBe('accepted')
    expect(await raw.collection('RakunMovedContent').countDocuments()).toBe(2)
    const sourceVersion = (
      await db.versions.list({ contentType: Article.name, documentId: source._id })
    )[0]!
    await expect(db.versions.restore({ versionId: sourceVersion._id })).rejects.toThrow('CONFLICT')
  })
  it('supports tenant to Personal and tenant to tenant without giving the sender destination access', async () => {
    await join(ana, tenant)
    await join(luis, beta)
    const first = await article(tenant)
    const personal = await move(first._id, null, tenant)
    expect((await call('manager.transfers.get', luis, { id: personal.id })).documents).toHaveLength(
      1
    )
    const second = await article(tenant)
    const crossTenant = await move(second._id, beta, tenant)
    expect(
      (await call('manager.transfers.get', luis, { id: crossTenant.id }, beta)).documents
    ).toHaveLength(1)
    await expect(call('manager.transfers.get', ana, { id: crossTenant.id }, beta)).rejects.toThrow()
    if (!transactional) return
    await accept(personal)
    await accept(crossTenant, luis, beta)
    const received = await db.get(Article, personal.manifest[0].destinationId)
    expect(received.owner).toEqual({ type: 'user', id: luis._id })
    expect(received.tenantId).toBeUndefined()
    expect((await db.get(Article, crossTenant.manifest[0].destinationId)).tenantId).toBe(beta)
  })
  it('copies shared relations, embedded media, video posters and folder ancestors, preserving originals', async () => {
    await grantDependencies()
    await join(luis, tenant, [own, transfer, ...dependencyGrants])
    const folder = await db.create(MediaFolder, {
      _type: 'MediaFolder',
      name: 'Original folder',
      slug: 'original',
      path: 'original',
      createdBy: ana._id,
    })
    const poster = await file(undefined, { folder: relationTo('MediaFolder', folder._id) })
    const video = await file(undefined, { posterMediaId: poster._id })
    const related = await db.create(Related, {
      _type: Related.name,
      title: 'Related source',
      createdBy: ana._id,
    })
    const source = await article()
    await db.update(Article, source._id, {
      media: relationTo('Media', video._id),
      related: related._id,
      relation: relationTo(Related.name, related._id),
      embedded: {
        type: 'new',
        data: { _type: Embedded.name, title: 'Embedded', media: relationTo('Media', poster._id) },
      },
      body: {
        root: {
          children: [
            {
              type: 'image',
              mediaId: poster._id,
              src: 'https://source.example.test/original',
              alt: 'Reviewed image',
            },
          ],
        },
      },
    } as never)
    const shared = await article()
    await db.update(Article, shared._id, { media: relationTo('Media', video._id) } as never)
    const p = await move(source._id)
    expect(p.manifest).toHaveLength(5)
    const preview = await call('manager.transfers.get', luis, { id: p.id }, tenant)
    expect(preview.documents).toHaveLength(5)
    expect(
      preview.documents
        .filter((d: any) => d._type === 'Media')
        .every((d: any) => d.key.startsWith(`private/transfers/${p.id}/`))
    ).toBe(true)
    if (!transactional) return
    await accept(p, luis, tenant)
    expect((await db.get(Article, shared._id)).media._id).toBe(video._id)
    expect(await db.get(Media, video._id)).toEqual(video)
    expect(await db.get(Media, poster._id)).toEqual(poster)
    const copiedId = (name: string, id: string) =>
      p.manifest.find((e: any) => e.contentType === name && e.sourceId === id).destinationId
    const received = await db.get(Article, copiedId(Article.name, source._id))
    expect(received.media._id).toBe(copiedId('Media', video._id))
    expect(received.related).toBe(copiedId(Related.name, related._id))
    expect(received.relation._id).toBe(received.related)
    expect(received.body.root.children[0].mediaId).toBe(copiedId('Media', poster._id))
    expect(received.body.root.children[0].src).toContain(`private/transfers/${p.id}/`)
    const copiedVideo = await db.get(Media, copiedId('Media', video._id))
    expect(copiedVideo.posterMediaId).toBe(copiedId('Media', poster._id))
    expect(objects.get(copiedVideo.key)).toEqual(objects.get(video.key))
    expect(objects.has(video.key)).toBe(true)
  })
  it('requires source and destination grants for every dependency', async () => {
    const media = await file()
    const d = await article()
    await db.update(Article, d._id, { media: relationTo('Media', media._id) } as never)
    await expect(move(d._id)).rejects.toThrow('FORBIDDEN')
    await grantDependencies()
    await join(luis, tenant)
    const p = await move(d._id)
    await expect(call('manager.transfers.get', luis, { id: p.id }, tenant)).rejects.toThrow(
      'FORBIDDEN'
    )
    if (transactional) await expect(accept(p, luis, tenant)).rejects.toThrow('FORBIDDEN')
    expect((await db.get(Article, d._id)).owner).toEqual(d.owner)
  })

  it('keeps public media private until acceptance and retries public delivery after commit', async () => {
    await grantDependencies()
    await join(luis, tenant, [own, transfer, ...dependencyGrants])
    const media = await file(undefined, { access: 'public', mime: 'image/png' })
    const source = await article()
    await db.update(Article, source._id, {
      media: relationTo('Media', media._id),
      body: {
        root: {
          children: [
            { type: 'image', mediaId: media._id, src: 'https://source.example.test/image.png' },
          ],
        },
      },
    } as never)
    const p = await move(source._id)
    const preview = await call('manager.transfers.get', luis, { id: p.id }, tenant)
    const previewArticle = preview.documents.find((d: any) => d._type === Article.name)
    const previewMedia = preview.documents.find((d: any) => d._type === 'Media')
    expect(previewArticle.body.root.children[0].src).toContain(`private/transfers/${p.id}/`)
    expect(previewMedia.url).toContain(`private/transfers/${p.id}/`)
    expect([...objects.keys()].some((key) => key.startsWith('public/transfers/'))).toBe(false)
    if (!transactional) return
    const adapter = getMediaService().rawAdapter
    const put = adapter.putObject.bind(adapter)
    const outage = spyOn(adapter, 'putObject').mockImplementation(async (input) => {
      if (input.access === 'public') throw new Error('injected public delivery outage')
      await put(input)
    })
    try {
      expect((await accept(p, luis, tenant)).status).toBe('accepted')
    } finally {
      outage.mockRestore()
    }
    const mediaId = p.manifest.find((e: any) => e.sourceId === media._id).destinationId
    const receivedMedia = await db.get(Media, mediaId)
    expect(receivedMedia.access).toBe('public')
    expect(receivedMedia.key).toStartWith('public/transfers/')
    expect(objects.has(receivedMedia.key)).toBe(false)
    expect(
      (await raw.collection('ContentTransfer').findOne({ _id: new ObjectId(p.id) }))
        ?._moveEffectsPending
    ).toBe(true)
    await call('manager.transfers.capabilities', luis, undefined, tenant)
    expect(objects.get(receivedMedia.key)).toEqual(objects.get(media.key))
    expect(await db.get(Media, media._id)).toEqual(media)
    const articleId = p.manifest.find((e: any) => e.sourceId === source._id).destinationId
    const received = await db.get(Article, articleId)
    expect(received.body.root.children[0].src).toContain('public/transfers/')
    expect(
      (await raw.collection('ContentTransfer').findOne({ _id: new ObjectId(p.id) }))
        ?._moveEffectsPending
    ).toBeUndefined()
  })
  it('blocks inbound references, including ContentReference IDs and video posters', async () => {
    const d = await article()
    const referencing = await article()
    await db.update(Article, referencing._id, { inbound: d._id } as never)
    await expect(move(d._id)).rejects.toThrow('CONFLICT')
    await db.delete(Article, { _id: referencing._id })
    const p = await move(d._id)
    expect(p.status).toBe('pending')
    const newReference = await article()
    await db.update(Article, newReference._id, { inbound: d._id } as never)
    await join(luis, tenant)
    expect((await call('manager.transfers.get', luis, { id: p.id }, tenant)).proposal.status).toBe(
      'invalidated'
    )
    await grantDependencies()
    const poster = await file()
    await file(undefined, { posterMediaId: poster._id })
    await expect(
      call('manager.transfers.request', ana, {
        id: newId(),
        contentType: 'Media',
        documentId: poster._id,
        destinationTenantId: tenant,
        recipient: { type: 'tenant', id: tenant },
      })
    ).rejects.toThrow('CONFLICT')
  })
  it('invalidates dependency edits and altered binary objects, never previewing an unreviewed version', async () => {
    await grantDependencies()
    await join(luis, tenant, [own, transfer, ...dependencyGrants])
    const media = await file()
    const d = await article()
    await db.update(Article, d._id, { media: relationTo('Media', media._id) } as never)
    const p = await move(d._id)
    await db.update(Media, media._id, { title: 'Dependency edited' })
    expect(
      (await call('manager.transfers.get', luis, { id: p.id }, tenant)).documents
    ).toHaveLength(0)
    const p2 = await move(d._id)
    objects.set(media.key, new TextEncoder().encode('different bytes'))
    expect((await call('manager.transfers.get', luis, { id: p2.id }, tenant)).proposal.status).toBe(
      'invalidated'
    )
  })
  it('cleans failed/declined preparations while retaining source objects and accepted copies', async () => {
    await grantDependencies()
    await join(luis, tenant, [own, transfer, ...dependencyGrants])
    const media = await file()
    const d = await article()
    await db.update(Article, d._id, { media: relationTo('Media', media._id) } as never)
    const p = await move(d._id)
    expect([...objects.keys()].filter((k) => k.startsWith('private/transfers/'))).toHaveLength(1)
    await call('manager.transfers.decline', luis, { id: p.id }, tenant)
    await call('manager.transfers.capabilities')
    expect([...objects.keys()]).toEqual([media.key])
    const put = spyOn(getMediaService().rawAdapter, 'putObject').mockRejectedValueOnce(
      new Error('put unavailable')
    )
    const id = newId()
    try {
      await expect(move(d._id, tenant, undefined, luis._id, id)).rejects.toThrow('put unavailable')
    } finally {
      put.mockRestore()
    }
    await call('manager.transfers.capabilities')
    const retried = await move(d._id, tenant, undefined, luis._id, id)
    expect(retried.id).toBe(id)
    if (!transactional) return
    await accept(retried, luis, tenant)
    await call('manager.transfers.capabilities')
    expect(objects.size).toBe(2)
  })
  it('rolls back a mid-package move, then converges concurrent retries without duplicating copies', async () => {
    if (!transactional) return
    await grantDependencies()
    await join(luis, tenant, [own, transfer, ...dependencyGrants])
    const media = await file()
    const d = await article()
    await db.update(Article, d._id, { media: relationTo('Media', media._id) } as never)
    const p = await move(d._id)
    const prototype = Object.getPrototypeOf(raw.collection('Media'))
    const original = prototype.insertOne
    let writes = 0
    const fault = spyOn(prototype, 'insertOne').mockImplementation(async function (
      this: any,
      document: any,
      options: any
    ) {
      if (
        options?.session &&
        [Article.name, 'Media'].includes(this.collectionName) &&
        ++writes === 2
      )
        throw new Error('injected package failure')
      return original.call(this, document, options)
    })
    try {
      await expect(accept(p, luis, tenant)).rejects.toThrow('injected package failure')
    } finally {
      fault.mockRestore()
    }
    expect(await db.get(Article, d._id)).toBeDefined()
    expect(await raw.collection('RakunMovedContent').countDocuments()).toBe(0)
    for (const entry of p.manifest)
      expect(
        await raw.collection(entry.contentType).findOne({ _id: new ObjectId(entry.destinationId) })
      ).toBeNull()
    const results = await Promise.all([accept(p, luis, tenant), accept(p, luis, tenant)])
    expect(results.map((p: any) => p.status)).toEqual(['accepted', 'accepted'])
    expect(await raw.collection('Media').countDocuments()).toBe(2)
  })
  it('cancels old schedules/routes and keeps comments/history out of the destination', async () => {
    if (!transactional) return
    const role = await join(luis, tenant)
    const d = await article()
    await raw.collection('ContentComment').insertOne({
      contentType: Article.name,
      documentId: new ObjectId(d._id),
      text: 'Source private comment',
    })
    await raw.collection('RouteMap').insertOne({
      contentType: Article.name,
      contentTypeId: new ObjectId(d._id),
      path: '/old-source/',
    })
    await raw.collection('_rakun_schedules').insertOne({
      _id: 'move-schedule' as never,
      resource: { type: Article.name, id: d._id },
      state: 'active',
      revision: 1,
    })
    await raw
      .collection('_rakun_task_jobs')
      .insertOne({ _id: 'move-job' as never, scheduleId: 'move-schedule', state: 'pending' })
    const p = await move(d._id)
    await accept(p, luis, tenant)
    expect(await raw.collection('RouteMap').countDocuments()).toBe(0)
    expect(
      (await raw.collection('_rakun_schedules').findOne({ _id: 'move-schedule' as never }))?.state
    ).toBe('cancelled')
    expect(
      (await raw.collection('_rakun_task_jobs').findOne({ _id: 'move-job' as never }))?.state
    ).toBe('cancelled')
    const receivedId = p.manifest[0].destinationId
    expect(
      await raw
        .collection('ContentComment')
        .countDocuments({ documentId: new ObjectId(receivedId) })
    ).toBe(0)
    const history = await db.versions.list({ contentType: Article.name, documentId: receivedId })
    expect(history).toHaveLength(1)
    expect(history[0]?.operation).toBe('create')
    expect(JSON.stringify(history)).not.toContain('Source private comment')
    expect((await db.get(Article, receivedId))._editorialRoleId).toBe(role.id)
  })
  it('applies destination review policies and blocks old backup identities from returning', async () => {
    if (!transactional) return
    const role = await join(luis, tenant)
    await db.create(ContentReviewPolicy, {
      _type: ContentReviewPolicy.name,
      tenantId: tenant,
      role: relationTo('ManagerRole', role.id),
      contentTypes: [Article.name],
      reviewerRoles: [relationTo('ManagerRole', role.id)],
      requiredApprovals: 1,
    } as never)
    const source = await article()
    const p = await move(source._id)
    await accept(p, luis, tenant)
    const received = await db.get(Article, p.manifest[0].destinationId)
    const policy = await withManagerSpace(ctx(luis, tenant), () =>
      getDocumentReviewPolicy({ contentType: Article, document: received })
    )
    expect(policy?.requiredApprovals).toBe(1)
    expect(policy?.roleId).toBe(role.id)
    await expect(
      prepareBackupOwnership(
        raw,
        new Map([[Article.name, [{ ...source, _id: new ObjectId(source._id) }]]])
      )
    ).rejects.toThrow('CONFLICT')
  })
  it('materializes source shared templates, including their media, and invalidates template edits', async () => {
    await grantDependencies()
    await join(luis, tenant, [own, transfer, ...dependencyGrants])
    const previous = Article.hasTemplate
    Article.hasTemplate = true
    try {
      const media = await file()
      const source = await article()
      const modules = [
        {
          name: Embedded.name,
          uid: 'shared-module',
          value: {
            type: 'new',
            data: {
              _type: Embedded.name,
              title: 'Source shared template',
              media: relationTo('Media', media._id),
            },
          },
        },
      ]
      await raw.collection('ContentTemplate').insertOne({
        contentType: Article.name,
        payload: serializePreviewData(modules),
        revision: 1,
      })
      const stale = await move(source._id)
      await raw
        .collection('ContentTemplate')
        .updateOne({ contentType: Article.name }, { $inc: { revision: 1 } })
      expect(
        (await call('manager.transfers.get', luis, { id: stale.id }, tenant)).proposal.status
      ).toBe('invalidated')
      const p = await move(source._id)
      expect(p.manifest).toHaveLength(2)
      const preview = await call('manager.transfers.get', luis, { id: p.id }, tenant)
      expect(
        preview.documents.find((d: any) => d._type === Article.name)._iterator[0].value.data.title
      ).toBe('Source shared template')
      if (transactional) {
        await accept(p, luis, tenant)
        const entry = p.manifest.find((e: any) => e.contentType === Article.name)
        expect((await db.get(Article, entry.destinationId))._iterator).toHaveLength(1)
        expect(
          await raw.collection('ContentTemplate').countDocuments({ tenantId: new ObjectId(tenant) })
        ).toBe(0)
      }
    } finally {
      Article.hasTemplate = previous
    }
  })
  it('remaps internal links and rejects a new inbound writer while acceptance holds its fences', async () => {
    await grantDependencies()
    await join(luis, tenant, [own, transfer, ...dependencyGrants])
    const related = await db.create(Related, {
      _type: Related.name,
      title: 'Linked',
      createdBy: ana._id,
    })
    const routeId = new ObjectId()
    await raw.collection('Route').insertOne({ _id: routeId, contentType: Related.name })
    const source = await article()
    await db.update(Article, source._id, {
      link: { routeId: String(routeId), contentTypeId: related._id },
    } as never)
    const p = await move(source._id)
    expect(p.manifest).toHaveLength(2)
    if (!transactional) return
    await withOwnershipWrite(raw, Related, undefined, async () => {
      await expect(accept(p, luis, tenant)).rejects.toThrow('CONFLICT')
    })
    await accept(p, luis, tenant)
    const root = p.manifest.find((e: any) => e.contentType === Article.name)
    const copy = p.manifest.find((e: any) => e.contentType === Related.name)
    expect((await db.get(Article, root.destinationId)).link.contentTypeId).toBe(copy.destinationId)
    await raw.collection('Route').deleteOne({ _id: routeId })
  })
  it('retries failed external invalidations after commit without repeating the move', async () => {
    if (!transactional) return
    await join(luis, tenant)
    const source = await article()
    await raw.collection('RouteMap').insertOne({
      contentType: Article.name,
      contentTypeId: new ObjectId(source._id),
      path: '/move-effect/',
    })
    const p = await move(source._id)
    const config = getRakunBootstrapOptions()!
    const previous = config.revalidate
    config.revalidate = { url: 'https://revalidate.example.test', token: 'test' }
    let available = false
    let attempts = 0
    const fetchMock = spyOn(globalThis, 'fetch').mockImplementation(async () => {
      attempts++
      return new Response('', { status: available ? 200 : 503 })
    })
    try {
      await accept(p, luis, tenant)
      if (process.env.RAKUN_TRANSFER_DURABLE_TESTS !== '1') {
        expect(
          (await raw.collection('ContentTransfer').findOne({ _id: new ObjectId(p.id) }))
            ?._moveEffectsPending
        ).toBe(true)
        available = true
        await call('manager.transfers.capabilities')
        expect(
          (await raw.collection('ContentTransfer').findOne({ _id: new ObjectId(p.id) }))
            ?._moveEffectsPending
        ).toBeUndefined()
        expect(attempts).toBeGreaterThan(1)
      } else {
        await getEventService().processPending({ limit: 1000 })
        expect(attempts).toBeGreaterThan(0)
        const delivery = await raw
          .collection('_rakun_task_jobs')
          .findOne({ subscriberId: 'rakun.routes.revalidate' })
        expect(delivery?.state).toBe('pending')
        available = true
        await raw
          .collection('_rakun_task_jobs')
          .updateOne({ _id: delivery!._id }, { $set: { availableAt: new Date(0) } })
        await getEventService().processPending({ limit: 1000 })
        expect(
          (await raw.collection('_rakun_task_jobs').findOne({ _id: delivery!._id }))?.state
        ).toBe('completed')
      }
      expect(await raw.collection('RakunMovedContent').countDocuments()).toBe(1)
      expect(await raw.collection(Article.name).countDocuments()).toBe(1)
    } finally {
      fetchMock.mockRestore()
      config.revalidate = previous
    }
  })
})
