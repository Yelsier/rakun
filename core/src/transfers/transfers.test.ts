import { Media, MediaFolder } from '../internal-content-types'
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

const Article = new ContentType({
  name: 'TransferArticle',
  fields: {
    title: Fields.string().required(),
    password: Fields.string().optional(),
  },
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

describe.skipIf(!process.env.RAKUN_TEST_MONGO_URI)(
  'accepted ownership transfers in one space',
  () => {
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
        contentTypes: [Article],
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
      ])
        await raw.collection(name).deleteMany({})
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
      const ceiling = [own, read, update, transfer, 'tenant.roles.manage', 'tenant.members.manage']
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
      await expect(call('manager.transfers.cancel', other, { id: p.id })).rejects.toThrow(
        'FORBIDDEN'
      )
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
        await raw
          .collection('RakunEventLog')
          .countDocuments({ type: 'ownership.transfer.accepted' })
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
        await raw
          .collection('RakunEventLog')
          .countDocuments({ type: 'ownership.transfer.accepted' })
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
        await raw
          .collection('RakunEventLog')
          .countDocuments({ type: 'ownership.transfer.accepted' })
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
  }
)
