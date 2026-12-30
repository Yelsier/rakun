import { createMediaService, resetMediaService } from '../media'
import { prepareUploadHandler } from '../api/routes/manager/media/prepareUpload'
import { getContentTemplate } from '../api/utils/contentTemplate'
import { serializePreviewData } from '../api/utils/previewData'
import { getMediaUrlHandler } from '../api/routes/manager/media/getMediaUrl'
import { finalizeUploadHandler } from '../api/routes/manager/media/finalizeUpload'
import { beginTenantContentWrite } from './writeGuard'
import * as Y from 'yjs'
import { getEventService } from '../events'
import { PublishContentTask } from '../events/builtinTasks'
import {
  syncContentCollaborationHandler,
  saveContentCollaborationHandler,
} from '../api/routes/manager/contentCollaboration'
import { createComment } from '../commands'
import { listCommentsHandler } from '../commands/manager/comments'
import { createMediaUploadToken, verifyMediaUploadToken } from '../api/utils/mediaUploadToken'
import { afterAll, beforeAll, beforeEach, describe, expect, it, spyOn } from 'bun:test'
import { ObjectId, type Db } from 'mongodb'
import { mongoTestUri } from '../../test-utils/mongo'
import { ensureRakunInitialized, rakunBootstrap, shutdownRakun } from '../index'
import ContentType from '../lib/ContentType'
import { Fields } from '../lib/fields'
import { createPlatform, getPlatform, setPlatform, sseRealtime } from '../platform'
import { authorizeRealtimeSubscription } from '../api/realtime'
import { collaborationRealtimeTopic, localeVariantsRealtimeTopic } from '../platform/realtimeTopics'
import { getMongoService } from '../orm'
import type { DBService } from '../orm/dbService'
import {
  Tenant,
  TenantRole,
  TenantMembership,
  TenantInvitation,
  ManagerUser,
  ManagerRole,
  MediaFolder,
  Media,
  ContentReviewPolicy,
  ContentReview,
  ContentTemplate,
} from '../internal-content-types'
import type { ManagerUserSchema } from '../internal-content-types/ManagerUser'
import type { RakunRequestContext } from '../api/context'
import { createManagerOperationDefinitions } from '../api/operations/manager'
import { createContent, updateContent, duplicateContent } from '../commands'
import { listHandler } from '../api/routes/manager/list'
import { getHandler } from '../api/routes/manager/get'
import { createFolderHandler } from '../api/routes/manager/media/createFolder'
import { listFoldersHandler } from '../api/routes/manager/media/listFolders'
import {
  getDocumentReviewPolicy,
  loadUsersWithRoles,
  canWriteReviewDocument,
} from '../api/utils/reviews'
import { hasPermissions } from '../lib/Permissions'
import { queryEvents } from '../eventLog'
import { withManagerSpace } from './context'
import { assertTenantsCanDisable } from './persistence'
import { createIndexes } from '../orm/createIndexes'
import { getRakunBootstrapOptions } from '../bootstrapState'
import { checkOwnership } from '../api/utils/checkOwnership'

const Target = new ContentType({
  name: 'TenantTarget',
  fields: { title: Fields.string().required() },
})
const Article = new ContentType({
  name: 'TenantArticle',
  fields: {
    title: Fields.string().required(),
    slug: Fields.string().type('Slug').required(),
    related: Fields.relation(Target, 'existing').optional(),
  },
  uniques: [['slug']],
  versioning: true,
  documentVisibility: true,
})
const TemplatePage = new ContentType({
  name: 'TemplateScopePage',
  fields: {},
  iterator: [{ contentType: Target, type: 'new' }],
}).enableTemplate()
const articleOwn = `content.${Article.name}.own`
const articleAny = `content.${Article.name}.readAny`
const articleUpdate = `content.${Article.name}.updateAny`
const articleTransfer = `content.${Article.name}.transfer`
const ceiling = [
  articleOwn,
  articleAny,
  articleUpdate,
  articleTransfer,
  `content.${Article.name}.deleteAny`,
  'content.Media.own',
  'content.Media.readAny',
  'tenant.roles.manage',
  'tenant.members.manage',
  'review.policy.configure',
  `content.${Target.name}.own`,
]
const context = (user: ManagerUserSchema, tenantId?: string): RakunRequestContext => ({
  user,
  tenantId,
  getUser: () => user,
})

describe.skipIf(!process.env.RAKUN_TEST_MONGO_URI)('tenant domain and core isolation', () => {
  let db: DBService
  let raw: Db
  let admin: ManagerUserSchema
  let ana: ManagerUserSchema
  let luis: ManagerUserSchema
  let acme: string
  let beta: string
  let operations: ReturnType<typeof createManagerOperationDefinitions>
  const call = async (
    name: keyof typeof operations,
    ctx: RakunRequestContext,
    input?: unknown
  ): Promise<any> => {
    const operation = operations[name]
    const parsed = operation.input ? operation.input.parse(input) : undefined
    const result = await operation.resolve({ ctx, input: parsed } as never)
    const output = operation.output.parse(result)
    await operation.onSuccess?.({ ctx, result: output } as never)
    return output
  }
  const create = (user: ManagerUserSchema, tenantId?: string, data: Record<string, unknown> = {}) =>
    createContent({
      ctx: context(user, tenantId),
      input: {
        contentType: Article.name,
        data: { _type: Article.name, title: 'Title', slug: crypto.randomUUID(), ...data },
      },
    }) as Promise<any>
  const role = (tenantId: string, permissions = [articleOwn], name = crypto.randomUUID()) =>
    call('manager.tenant.roles.save', context(admin, tenantId), { name, permissions })
  const join = async (user: ManagerUserSchema, tenantId: string, roleId: string) => {
    const invitation = await call('manager.tenant.invitations.create', context(admin, tenantId), {
      userId: user._id,
      roleId,
    })
    await call('manager.invitations.accept', context(user), { id: invitation.id })
    return invitation
  }
  beforeAll(async () => {
    rakunBootstrap({
      literals: {},
      contentTypes: [Article, Target, TemplatePage],
      tenants: { enabled: true },
      eventSystem: { enabled: process.env.RAKUN_TENANT_DURABLE_TESTS === '1' },
      mongo: {
        MONGO_URI: mongoTestUri(`cms_test_tenants_${crypto.randomUUID().replaceAll('-', '')}`),
        ENVIRONMENT: 'test',
      },
      logger: { level: 'fatal' },
      platform: createPlatform({ deployment: 'serverless' }),
      syncRoutes: false,
    })
    await ensureRakunInitialized()
    db = await getMongoService()
    raw = db.rawDB as Db
    await createIndexes(raw)
    operations = createManagerOperationDefinitions()
  })
  beforeEach(async () => {
    for (const name of ['ContentTransfer', 'RakunMovedContent', 'RakunTransferPreparation'])
      await raw.collection(name).deleteMany({})
    for (const ct of [
      Tenant,
      TenantRole,
      TenantMembership,
      TenantInvitation,
      Article,
      Target,
      MediaFolder,
      Media,
      ContentReviewPolicy,
      ContentReview,
      ContentTemplate,
    ])
      await raw.collection(ct.name).deleteMany({})
    const make = async (permissions: string[]) => {
      const role = await db.create(ManagerRole, {
        _type: 'ManagerRole',
        name: crypto.randomUUID(),
        permissions,
      })
      const email = `${crypto.randomUUID()}@example.test`
      const user = await db.create(ManagerUser, {
        _type: 'ManagerUser',
        user: email,
        email,
        password: 'a-test-password',
        twoFactorEnabled: false,
        role: { _id: role._id, type: 'existing', contentType: 'ManagerRole' },
      })
      return { ...user, role } as unknown as ManagerUserSchema
    }
    admin = await make([
      'tenants.create',
      'tenants.ceiling.configure',
      'tenants.delete',
      ...ceiling,
    ])
    ana = await make([articleOwn, articleAny, articleUpdate, 'content.ManagerUser.updateAny'])
    luis = await make([articleOwn])
    acme = (
      await call('manager.tenants.create', context(admin), {
        name: 'Acme',
        ceiling,
        initialRoleName: 'Local admin',
      })
    ).id
    beta = (
      await call('manager.tenants.create', context(admin), {
        name: 'Beta',
        ceiling,
        initialRoleName: 'Local admin',
      })
    ).id
  })
  afterAll(async () => {
    try {
      if (raw?.databaseName.startsWith('cms_test_tenants_')) await raw.dropDatabase()
    } finally {
      await shutdownRakun()
    }
  })

  it('authorizes SSE query spaces and rejects foreign topics, missing memberships and mismatched headers', async () => {
    const previousPlatform = getPlatform()
    setPlatform(createPlatform({ deployment: 'serverless', realtime: sseRealtime() }))
    try {
      const document = await create(admin, acme)
      const topic = collaborationRealtimeTopic('content', Article.name, document._id, acme)
      const authorize = (ctx: RakunRequestContext, topic: string, tenantId?: string) => {
        const params = new URLSearchParams({ topic })
        if (tenantId) params.set('tenantId', tenantId)
        return authorizeRealtimeSubscription({ ctx, requestUrl: `/realtime?${params}` })
      }
      expect(await authorize(context(admin), topic, acme)).toMatchObject({ ok: true, topics: [topic] })
      expect(await authorize(context(admin), localeVariantsRealtimeTopic(Article.name))).toMatchObject({ ok: true })
      expect(await authorize(context(admin), topic)).toMatchObject({ ok: false, status: 403 })
      expect(await authorize(context(ana), topic, acme)).toMatchObject({ ok: false, status: 403 })
      expect(await authorize(context(admin), topic, beta)).toMatchObject({ ok: false, status: 403 })
      expect(await authorize(context(admin, beta), topic, acme)).toMatchObject({ ok: false, status: 403 })
      expect(await authorize({ ...context(admin), req: { headers: { 'x-rakun-tenant': beta } } }, topic, acme)).toMatchObject({ ok: false, status: 403 })
      expect(await authorize(context(admin), topic, 'invalid')).toMatchObject({ ok: false, status: 400 })
      const failures = await queryEvents({ operations: ['manager.realtime.subscribe'] })
      expect(failures.items).toHaveLength(6)
      expect(failures.items.every((event) => event.type === 'api.operation.failed')).toBe(true)
      expect(failures.items.filter((event) => event.data?.tenantId === acme)).toHaveLength(1)
      expect(failures.items.filter((event) => event.data?.tenantId === beta)).toHaveLength(3)
      expect(JSON.stringify(failures)).not.toContain('Realtime topic belongs to another space')
    } finally {
      setPlatform(previousPlatform)
    }
  })

  it('exposes authorized destinations with separate global and effective local permissions', async () => {
    const acmeRole = await role(acme, [articleOwn])
    const betaRole = await role(beta, [articleAny])
    await join(ana, acme, acmeRole.id)
    await join(ana, beta, betaRole.id)
    const spaces = await call('manager.spaces', context(ana))
    expect(spaces.globalPermissions).toContain(articleUpdate)
    expect(spaces.permissions).toEqual(spaces.globalPermissions)
    expect(spaces.spaces.find((space: any) => space.id === acme)).toMatchObject({
      name: 'Acme',
      permissions: [articleOwn],
      ceiling: [...ceiling].sort(),
      revision: 1,
    })
    expect(spaces.spaces.find((space: any) => space.id === beta).permissions).toEqual([articleAny])
    expect(spaces.availablePermissions).toContain('tenant.members.manage')
    expect(spaces.availablePermissions).not.toContain('tenants.create')
    const local = await call('manager.spaces', context(ana, beta))
    expect(local.permissions).toEqual([articleAny])
    expect(local.globalPermissions).toEqual(spaces.globalPermissions)
    await call('manager.tenant.members.revoke', context(admin, acme), { userId: ana._id })
    const revoked = await call('manager.spaces', context(ana))
    expect(revoked.spaces.map((space: any) => space.id)).toEqual([beta])
  })

  it('covers the permission matrix across Personal, two tenants, dual membership and global access', async () => {
    await join(ana, acme, (await role(acme)).id)
    await join(ana, beta, (await role(beta, [articleAny])).id)
    await join(
      luis,
      beta,
      (
        await role(beta, [
          articleOwn,
          articleAny,
          articleUpdate,
          `content.${Article.name}.deleteAny`,
        ])
      ).id
    )
    const globalRole = await db.create(ManagerRole, {
      _type: 'ManagerRole',
      name: 'Global operator',
      permissions: [
        'tenants.accessAny',
        articleAny,
        articleUpdate,
        `content.${Article.name}.deleteAny`,
      ],
    })
    const globalAccount = await db.create(ManagerUser, {
      _type: 'ManagerUser',
      user: 'global-operator',
      email: 'global@example.test',
      password: 'a-test-password',
      twoFactorEnabled: false,
      role: { _id: globalRole._id, contentType: ManagerRole.name, type: 'existing' },
    })
    const operator = { ...globalAccount, role: globalRole } as unknown as ManagerUserSchema
    const personalAna = await create(ana)
    const personalLuis = await create(luis)
    const acmeTenant = await create(admin, acme)
    const acmeAna = await db.create(Article, {
      _type: Article.name,
      title: 'Ana owns, Luis authored',
      slug: crypto.randomUUID(),
      tenantId: acme,
      owner: { type: 'user', id: ana._id },
      createdBy: luis._id,
    } as never)
    const acmeLuis = await db.create(Article, {
      _type: Article.name,
      title: 'Luis owns, Ana authored',
      slug: crypto.randomUUID(),
      tenantId: acme,
      owner: { type: 'user', id: luis._id },
      createdBy: ana._id,
    } as never)
    const betaTenant = await create(admin, beta)
    const betaAna = await db.create(Article, {
      _type: Article.name,
      title: 'Beta user owner',
      slug: crypto.randomUUID(),
      tenantId: beta,
      owner: { type: 'user', id: ana._id },
      createdBy: luis._id,
    } as never)
    const all = [personalAna, personalLuis, acmeTenant, acmeAna, acmeLuis, betaTenant, betaAna]
    const rows = [
      {
        user: ana,
        tenantId: undefined,
        read: [personalAna, personalLuis],
        write: [personalAna, personalLuis],
        remove: [personalAna],
      },
      {
        user: luis,
        tenantId: undefined,
        read: [personalLuis],
        write: [personalLuis],
        remove: [personalLuis],
      },
      {
        user: ana,
        tenantId: acme,
        read: [acmeTenant, acmeAna],
        write: [acmeTenant, acmeAna],
        remove: [acmeTenant, acmeAna],
      },
      { user: ana, tenantId: beta, read: [betaTenant, betaAna], write: [], remove: [] },
      {
        user: luis,
        tenantId: beta,
        read: [betaTenant, betaAna],
        write: [betaTenant, betaAna],
        remove: [betaTenant, betaAna],
      },
      {
        user: operator,
        tenantId: undefined,
        read: [personalAna, personalLuis],
        write: [personalAna, personalLuis],
        remove: [personalAna, personalLuis],
      },
      {
        user: operator,
        tenantId: acme,
        read: [acmeTenant, acmeAna, acmeLuis],
        write: [acmeTenant, acmeAna, acmeLuis],
        remove: [acmeTenant, acmeAna, acmeLuis],
      },
      {
        user: operator,
        tenantId: beta,
        read: [betaTenant, betaAna],
        write: [betaTenant, betaAna],
        remove: [betaTenant, betaAna],
      },
    ]
    for (const row of rows) {
      const requestContext = context(row.user, row.tenantId)
      const listing = await call('manager.list', requestContext, {
        contentType: Article.name,
        query: {},
      })
      expect(listing.items.map((d: any) => d._id).sort()).toEqual(row.read.map((d) => d._id).sort())
      for (const [permission, allowed] of [
        ['readAny', row.read],
        ['updateAny', row.write],
        ['deleteAny', row.remove],
      ] as const) {
        for (const document of all) {
          const check = () =>
            withManagerSpace(requestContext, (ctx) =>
              checkOwnership({ ctx, contentType: Article, id: document._id, permission })
            )
          if (allowed.some((d) => d._id === document._id)) await check()
          else await expect(check()).rejects.toBeDefined()
        }
      }
    }
    await expect(
      call('manager.list', context(luis, acme), { contentType: Article.name, query: {} })
    ).rejects.toBeDefined()
  })

  it('integrates ceiling, invitation, local role, creation, publication and destination acceptance', async () => {
    const change = {
      tenantId: acme,
      expectedRevision: 1,
      ceiling: ceiling.filter((p) => p !== articleUpdate),
    }
    const impact = await call('manager.tenants.ceiling.preview', context(admin), change)
    await call('manager.tenants.ceiling.apply', context(admin), {
      ...change,
      affectedRoles: impact.affectedRoles,
    })
    const sourceRole = await role(acme, [articleOwn, articleTransfer], 'Author')
    await join(ana, acme, sourceRole.id)
    const destinationRole = await role(beta, [articleOwn, articleTransfer], 'Receiving editor')
    await join(luis, beta, destinationRole.id)
    const document = await call('manager.create', context(ana, acme), {
      contentType: Article.name,
      data: {
        _type: Article.name,
        title: 'Integrated journey',
        slug: 'integrated',
        _visibility: 'draft',
      },
    })
    expect(document.owner).toEqual({ type: 'tenant', id: acme })
    const published = await call('manager.update', context(ana, acme), {
      contentType: Article.name,
      id: document._id,
      data: { _visibility: 'published' },
    })
    expect(published._visibility).toBe('published')
    const proposal = await call('manager.transfers.request', context(ana, acme), {
      id: new ObjectId().toHexString(),
      contentType: Article.name,
      documentId: document._id,
      recipient: { type: 'tenant', id: beta },
      destinationTenantId: beta,
    })
    expect((await db.get(Article, document._id)).owner).toEqual({ type: 'tenant', id: acme })
    const preview = await call('manager.transfers.get', context(luis, beta), { id: proposal.id })
    expect(preview.documents).toHaveLength(1)
    const capabilities = await call('manager.transfers.capabilities', context(luis, beta))
    const acceptance = call('manager.transfers.accept', context(luis, beta), {
      id: proposal.id,
      version: proposal.version,
    })
    if (!capabilities.acceptance) {
      await expect(acceptance).rejects.toBeDefined()
      expect((await db.get(Article, document._id))._visibility).toBe('published')
      expect(
        await raw.collection(Article.name).countDocuments({ tenantId: new ObjectId(beta) })
      ).toBe(0)
      return
    }
    await acceptance
    expect(await db.find(Article, { _id: document._id })).toBeNull()
    const received = await call('manager.list', context(luis, beta), {
      contentType: Article.name,
      query: {},
    })
    expect(received.items).toHaveLength(1)
    expect(received.items[0]).toMatchObject({
      owner: { type: 'tenant', id: beta },
      createdBy: ana._id,
      _visibility: 'draft',
    })
    await expect(
      call('manager.get', context(ana, acme), {
        contentType: Article.name,
        id: received.items[0]._id,
      })
    ).rejects.toBeDefined()
  })

  it('restores a deleted variant with current family ownership, space and editorial authority', async () => {
    const primary = await create(ana, undefined, { _visibility: 'draft' })
    const variant = await db.create(Article, {
      _type: Article.name,
      title: 'Saved variant',
      slug: crypto.randomUUID(),
      _localeVariantGroupId: primary._id,
      _localeVariantRole: 'variant',
    } as never)
    const backup = await db.backups.create({ contentTypes: [Article.name] })
    await db.delete(Article, { _id: variant._id })
    // Simulate the authoritative result of an accepted same-space transfer.
    await raw.collection(Article.name).updateOne(
      { _id: new ObjectId(primary._id) },
      {
        $set: {
          owner: { type: 'user', id: new ObjectId(luis._id) },
          _editorialRoleId: new ObjectId(luis.role._id),
        },
      }
    )
    await db.backups.restore({ backupId: backup._id })
    expect((await db.get(Article, variant._id)).owner).toEqual({ type: 'user', id: luis._id })
    expect((await db.get(Article, variant._id)).createdBy).toBe(ana._id)

    // A legacy backup variant's tenant metadata must not change its family's
    // current scope, even when that historical tenant no longer exists.
    await db.delete(Article, { _id: variant._id })
    await raw.collection('BackupDocument').updateOne(
      { backupId: backup._id, documentId: variant._id },
      {
        $set: {
          'document.tenantId': new ObjectId(),
          'document.owner': { type: 'tenant', id: new ObjectId() },
        },
      }
    )
    await db.backups.restore({ backupId: backup._id })
    const restored = await db.get(Article, variant._id)
    expect(restored.owner).toEqual({ type: 'user', id: luis._id })
    expect(restored.tenantId ?? undefined).toBeUndefined()
    expect(restored._editorialRoleId).toBe(luis.role._id)
  })

  it('rejects restoring a missing variant into a retired move family before replacing collections', async () => {
    const primary = await create(ana)
    const variant = await db.create(Article, {
      _type: Article.name,
      title: 'Variant',
      slug: crypto.randomUUID(),
      _localeVariantGroupId: primary._id,
      _localeVariantRole: 'variant',
    } as never)
    const backup = await db.backups.create({ contentTypes: [Article.name] })
    await raw
      .collection('BackupDocument')
      .deleteOne({ backupId: backup._id, documentId: primary._id })
    await raw
      .collection('RakunMovedContent')
      .insertOne({ _id: `${Article.name}:${primary._id}` } as never)
    await expect(db.backups.restore({ backupId: backup._id })).rejects.toThrow('CONFLICT')
    expect(await db.find(Article, { _id: variant._id })).not.toBeNull()
    expect(await db.find(Article, { _id: primary._id })).not.toBeNull()
  })

  it('rejects tenant-only backups that remove a pending transfer destination without deleting live state', async () => {
    const backup = await db.backups.create({ contentTypes: [Tenant.name] })
    await raw.collection('BackupDocument').deleteOne({ backupId: backup._id, documentId: beta })
    await raw.collection('ContentTransfer').insertOne({
      status: 'pending',
      destinationTenantId: new ObjectId(beta),
    })
    await expect(db.backups.restore({ backupId: backup._id })).rejects.toThrow('CONFLICT')
    expect(await db.find(Tenant, { _id: beta })).not.toBeNull()
    expect(await raw.collection('ContentTransfer').countDocuments({ status: 'pending' })).toBe(1)
  })

  it('supports member administrators inviting existing accounts by email with explicit acceptance', async () => {
    const memberRole = await role(acme, ['tenant.members.manage'])
    await join(ana, acme, memberRole.id)
    const roles = await call('manager.tenant.roles.list', context(ana, acme))
    expect(roles.some((item: any) => item.id === memberRole.id)).toBe(true)
    await expect(
      call('manager.tenant.roles.save', context(ana, acme), {
        name: 'Unavailable',
        permissions: [],
      })
    ).rejects.toBeDefined()
    const existingEmail = 'Luis.Existing@example.test'
    await db.update(ManagerUser, luis._id, { email: existingEmail })
    const invitation = await call('manager.tenant.invitations.inviteAccount', context(ana, acme), {
      email: ` ${existingEmail} `,
      roleId: memberRole.id,
    })
    expect(invitation).toMatchObject({
      tenantName: 'Acme',
      userName: luis.user,
      roleName: memberRole.name,
    })
    expect((await call('manager.spaces', context(luis))).spaces).toEqual([])
    const inbox = await call('manager.invitations.list', context(luis))
    expect(inbox.map((item: any) => item.id)).toEqual([invitation.id])
    const sent = await call('manager.tenant.invitations.list', context(ana, acme))
    expect(sent.some((item: any) => item.id === invitation.id)).toBe(true)
    const other = await call('manager.tenant.invitations.list', context(admin, beta))
    expect(other).toEqual([])
    await expect(call('manager.tenant.invitations.list', context(luis, acme))).rejects.toBeDefined()
    await expect(
      call('manager.invitations.accept', context(admin), { id: invitation.id })
    ).rejects.toBeDefined()
    await call('manager.invitations.accept', context(luis), { id: invitation.id })
    expect((await call('manager.spaces', context(luis))).spaces[0].id).toBe(acme)
    expect(await call('manager.invitations.list', context(luis))).toEqual([])
    const events = await queryEvents({ types: ['tenant.invitation.created'] })
    expect(JSON.stringify(events)).not.toContain(luis.email)
    await expect(
      call('manager.tenant.invitations.inviteAccount', context(ana, acme), {
        email: 'absent@example.test',
        roleId: memberRole.id,
      })
    ).rejects.toBeDefined()
  })

  it('allows ceiling-only global operators to list organizations without granting tenant access', async () => {
    const roleId = (ana.role as any)._id
    await db.update(ManagerRole, roleId, { permissions: ['tenants.ceiling.configure'] })
    expect((await call('manager.tenants.list', context(ana))).length).toBe(2)
    expect((await call('manager.spaces', context(ana))).spaces).toEqual([])
    await expect(call('manager.tenant.roles.list', context(ana, acme))).rejects.toBeDefined()
    await expect(
      call('manager.tenants.create', context(ana), {
        name: 'Forbidden',
        initialRoleName: 'Administrator',
        ceiling: [],
      })
    ).rejects.toBeDefined()
  })

  it('requires explicit invitation acceptance and resolves a different local role per tenant', async () => {
    const acmeRole = await role(acme)
    const betaRole = await role(beta, [articleAny])
    const invitation = await call('manager.tenant.invitations.create', context(admin, acme), {
      userId: ana._id,
      roleId: acmeRole.id,
    })
    await expect(create(ana, acme)).rejects.toBeDefined()
    await expect(
      call('manager.invitations.accept', context(luis), { id: invitation.id })
    ).rejects.toBeDefined()
    await call('manager.invitations.accept', context(ana), { id: invitation.id })
    await join(ana, beta, betaRole.id)
    await withManagerSpace(context(ana, acme), async (ctx) => {
      expect(hasPermissions(ctx.getUser(), [articleOwn])).toBe(true)
      expect(hasPermissions(ctx.getUser(), [articleAny])).toBe(false)
      expect(hasPermissions(ana, ['content.ManagerUser.updateAny'])).toBe(false)
    })
    await expect(create(ana, beta)).rejects.toBeDefined()
    const document = await create(ana, acme)
    expect(document.tenantId).toBe(acme)
    expect(document.owner).toEqual({ type: 'tenant', id: acme })
    expect(document.createdBy).toBe(ana._id)
    expect(document._editorialRoleId).toBe(acmeRole.id)
  })

  it('isolates IDs, projected lists, counts, searches, bulk writes and trusted command internals', async () => {
    const editor = await role(acme, [
      articleOwn,
      articleAny,
      articleUpdate,
      `content.${Article.name}.deleteAny`,
    ])
    await join(ana, acme, editor.id)
    const own = await create(ana, acme, { slug: 'shared' })
    const other = await create(admin, beta, { slug: 'shared' })
    const personal = await create(ana, undefined, { slug: 'shared' })
    const listing = await listHandler({
      ctx: context(ana, acme),
      input: {
        contentType: Article.name,
        query: {
          filter: { title: { $contains: 'Tit' } },
          options: { fields: ['title'], limit: 'all' },
        },
      },
    })
    expect(listing.totalItems).toBe(1)
    expect(listing.items[0].tenantId).toBe(acme)
    expect(listing.items.map((d) => d._id)).toEqual([own._id])
    await expect(
      getHandler({ ctx: context(ana, acme), input: { contentType: Article.name, id: other._id } })
    ).rejects.toBeDefined()
    await expect(
      updateContent({
        ctx: context(ana, acme),
        input: { contentType: Article.name, id: other._id, data: { title: 'attack' } },
      })
    ).rejects.toBeDefined()
    await withManagerSpace(context(ana, acme), async () => {
      expect(await db.find(Article, { _id: other._id })).toBeNull()
      expect((await db.getAll(Article)).length).toBe(1)
      expect((await db.updateMany(Article, {}, { title: 'updated' })).updatedCount).toBe(1)
      await db.delete(Article, { _id: { $in: [other._id, personal._id] } })
      expect(() => db.rawDB).toThrow()
    })
    expect((await db.get(Article, other._id)).title).toBe('Title')
    expect((await db.get(Article, personal._id)).title).toBe('Title')
    expect(
      (
        await listHandler({ ctx: context(ana), input: { contentType: Article.name, query: {} } })
      ).items.map((d) => d._id)
    ).toEqual([personal._id])
  })

  it('does not let own manage a different user owner, but grants tenant ownership to authorized members', async () => {
    const r = await role(acme)
    await join(ana, acme, r.id)
    await join(luis, acme, r.id)
    const tenantOwned = await create(ana, acme)
    await updateContent({
      ctx: context(luis, acme),
      input: { contentType: Article.name, id: tenantOwned._id, data: { title: 'shared own' } },
    })
    const userOwned = await db.create(Article, {
      _type: Article.name,
      tenantId: acme,
      owner: { type: 'user', id: ana._id },
      title: 'Personal owner',
      slug: crypto.randomUUID(),
    } as never)
    await expect(
      updateContent({
        ctx: context(luis, acme),
        input: { contentType: Article.name, id: userOwned._id, data: { title: 'attack' } },
      })
    ).rejects.toBeDefined()
    await withManagerSpace(context(ana, acme), async () => {
      expect((await loadUsersWithRoles()).map((u) => u._id)).toContain(luis._id)
      const user = (await loadUsersWithRoles([luis._id]))[0]
      expect(canWriteReviewDocument(Article, tenantOwned, user)).toBe(true)
    })
  })

  it('prevents cross-space references, forged metadata and restores; duplicates stay in the active space', async () => {
    const r = await role(acme)
    await join(ana, acme, r.id)
    const target = await db.create(Target, {
      _type: Target.name,
      title: 'foreign',
      tenantId: beta,
    } as never)
    await expect(
      create(ana, acme, {
        related: { type: 'existing', contentType: Target.name, _id: target._id },
      })
    ).rejects.toBeDefined()
    await expect(create(ana, acme, { tenantId: beta })).rejects.toBeDefined()
    const document = await create(ana, acme)
    for (const data of [
      { tenantId: beta },
      { 'tenantId.x': beta },
      { tenantId: undefined },
      { _editorialRoleId: new ObjectId().toHexString() },
    ])
      await expect(db.update(Article, document._id, data as never)).rejects.toBeDefined()
    const copy = (await duplicateContent({
      ctx: context(ana, acme),
      input: { contentType: Article.name, id: document._id },
    })) as any
    expect(copy.tenantId).toBe(acme)
    expect(copy.owner).toEqual(document.owner)
    const version = (
      await db.versions.list({ contentType: Article.name, documentId: document._id })
    )[0]
    await withManagerSpace(context(admin, beta), async () => {
      expect(await db.versions.get(version._id)).toBeNull()
      expect(
        await db.versions.list({ contentType: Article.name, documentId: document._id })
      ).toEqual([])
      await expect(db.versions.restore({ versionId: version._id })).rejects.toBeDefined()
    })
  })

  it('rechecks open contexts after revocation and prevents reusing old invitations', async () => {
    const r = await role(acme)
    const invitation = await join(ana, acme, r.id)
    const ctx = context(ana, acme)
    await create(ana, acme)
    await call('manager.tenant.members.revoke', context(admin, acme), { userId: ana._id })
    await expect(
      listHandler({ ctx, input: { contentType: Article.name, query: {} } })
    ).rejects.toBeDefined()
    await expect(
      call('manager.invitations.accept', context(ana), { id: invitation.id })
    ).rejects.toBeDefined()
    const fresh = await join(ana, acme, r.id)
    expect(fresh.id).not.toBe(invitation.id)
    await call('manager.tenant.leave', ctx)
    await expect(create(ana, acme)).rejects.toBeDefined()
  })

  it('requires confirmed ceiling impact, trims grants and does not restore them on a raise', async () => {
    const r = await role(acme)
    await join(ana, acme, r.id)
    const lower = {
      tenantId: acme,
      ceiling: ceiling.filter((p) => p !== articleOwn),
      expectedRevision: 1,
    }
    const preview = await call('manager.tenants.ceiling.preview', context(admin), lower)
    expect(preview.affectedRoles.some((affected: any) => affected.id === r.id)).toBe(true)
    await expect(
      call('manager.tenants.ceiling.apply', context(admin), { ...lower, affectedRoles: [] })
    ).rejects.toBeDefined()
    const result = await call('manager.tenants.ceiling.apply', context(admin), {
      ...lower,
      affectedRoles: preview.affectedRoles,
    })
    expect(result.tenant.revision).toBe(2)
    await expect(create(ana, acme)).rejects.toBeDefined()
    const raise = { tenantId: acme, ceiling, expectedRevision: 2 }
    const impact = await call('manager.tenants.ceiling.preview', context(admin), raise)
    await call('manager.tenants.ceiling.apply', context(admin), {
      ...raise,
      affectedRoles: impact.affectedRoles,
    })
    await expect(create(ana, acme)).rejects.toBeDefined()
    await role(acme, [articleOwn], 'Another role')
    await call('manager.tenant.roles.save', context(admin, acme), {
      id: r.id,
      name: r.name,
      permissions: [articleOwn],
    })
    await create(ana, acme)
    const events = (
      await queryEvents({ types: ['tenant.ceiling.changed', 'tenant.ceiling.rolesTrimmed'] })
    ).items
    expect(events.length).toBeGreaterThanOrEqual(4)
    expect(JSON.stringify(events)).not.toContain(ana.email)
  })

  it('preserves review requirements when the editorial member leaves and scopes reviewer selection', async () => {
    const r = await role(acme)
    await join(ana, acme, r.id)
    await db.create(ContentReviewPolicy, {
      _type: 'ContentReviewPolicy',
      tenantId: acme,
      role: { type: 'existing', contentType: 'ManagerRole', _id: r.id },
      reviewerRoles: [],
      contentTypes: [Article.name],
      requiredApprovals: 1,
    } as never)
    const doc = await create(ana, acme)
    await call('manager.tenant.members.revoke', context(admin, acme), { userId: ana._id })
    await withManagerSpace(context(admin, acme), async () => {
      const policy = await getDocumentReviewPolicy({ contentType: Article, document: doc })
      expect(policy?.roleId).toBe(r.id)
      expect(policy?.requiredApprovals).toBe(1)
      expect((await loadUsersWithRoles()).map((u) => u._id)).not.toContain(ana._id)
      expect((await loadUsersWithRoles()).map((u) => u._id)).not.toContain(luis._id)
    })
  })

  it('scopes folders and blocks deleting tenants with drafts or trash, or disabling with tenant content', async () => {
    const r = await role(acme, ['content.Media.own'])
    await join(ana, acme, r.id)
    const folder = (await createFolderHandler({
      ctx: context(ana, acme),
      input: { name: 'Files' },
    })) as any
    expect(((await db.get(MediaFolder, folder._id)) as any).tenantId).toBe(acme)
    expect((await listFoldersHandler({ ctx: context(admin, beta), input: {} })).items.length).toBe(
      0
    )
    await expect(
      call('manager.tenants.delete', context(admin), { tenantId: acme })
    ).rejects.toBeDefined()
    const config = getRakunBootstrapOptions()!
    config.tenants = { enabled: false }
    try {
      await expect(assertTenantsCanDisable(raw)).rejects.toBeDefined()
    } finally {
      config.tenants = { enabled: true }
    }
    await call('manager.tenants.delete', context(admin), { tenantId: beta })
    expect(await db.find(Tenant, { _id: beta })).toBeNull()
  })
  it('isolates collaboration working state and comments, and checks current membership on every sync', async () => {
    const r = await role(acme)
    await join(ana, acme, r.id)
    const document = await create(ana, acme)
    const reference = { contentType: Article.name, documentId: document._id }
    const initial = await syncContentCollaborationHandler({
      ctx: context(ana, acme),
      input: reference,
    })
    const ydoc = new Y.Doc()
    Y.applyUpdate(ydoc, Buffer.from(initial.update, 'base64'))
    ydoc.getMap('content').set('title', 'Working title')
    ydoc.getMap('content').set('tenantId', beta)
    await syncContentCollaborationHandler({
      ctx: context(ana, acme),
      input: { ...reference, update: Buffer.from(Y.encodeStateAsUpdate(ydoc)).toString('base64') },
    })
    ydoc.destroy()
    await saveContentCollaborationHandler({ ctx: context(ana, acme), input: reference })
    expect((await db.get(Article, document._id)).title).toBe('Working title')
    expect(((await db.get(Article, document._id)) as any).tenantId).toBe(acme)
    await expect(
      syncContentCollaborationHandler({ ctx: context(admin, beta), input: reference })
    ).rejects.toBeDefined()
    await createComment({
      ctx: context(ana, acme),
      input: { ...reference, text: 'Internal comment' },
    })
    expect(
      (await listCommentsHandler({ ctx: context(ana, acme), input: reference })).totalItems
    ).toBe(1)
    await expect(
      listCommentsHandler({ ctx: context(admin, beta), input: reference })
    ).rejects.toBeDefined()
    await call('manager.tenant.members.revoke', context(admin, acme), { userId: ana._id })
    await expect(
      syncContentCollaborationHandler({ ctx: context(ana, acme), input: reference })
    ).rejects.toBeDefined()
  })

  it('keeps cuts effective after interrupted trimming and requires explicit regranting', async () => {
    const r = await role(acme)
    await join(ana, acme, r.id)
    const lower = {
      tenantId: acme,
      ceiling: ceiling.filter((p) => p !== articleOwn),
      expectedRevision: 1,
    }
    const preview = await call('manager.tenants.ceiling.preview', context(admin), lower)
    const original = db.updateMany
    const fault = spyOn(db, 'updateMany').mockImplementation(async (ct, ...args) => {
      if (ct.name === TenantRole.name) throw new Error('injected trim interruption')
      return (original as any)(ct, ...args)
    })
    try {
      await expect(
        call('manager.tenants.ceiling.apply', context(admin), {
          ...lower,
          affectedRoles: preview.affectedRoles,
        })
      ).rejects.toBeDefined()
    } finally {
      fault.mockRestore()
    }
    await expect(create(ana, acme)).rejects.toBeDefined()
    expect((await db.get(TenantRole, r.id)).permissions).toContain(articleOwn)
    const raise = { tenantId: acme, ceiling, expectedRevision: 2 }
    const impact = await call('manager.tenants.ceiling.preview', context(admin), raise)
    await call('manager.tenants.ceiling.apply', context(admin), {
      ...raise,
      affectedRoles: impact.affectedRoles,
    })
    await expect(create(ana, acme)).rejects.toBeDefined()
    expect((await db.get(TenantRole, r.id)).permissions).not.toContain(articleOwn)
  })

  it('reserves global tenant access for its explicit privilege, without bypassing the ceiling', async () => {
    await expect(create(ana, acme)).rejects.toBeDefined()
    await db.update(ManagerRole, admin.role._id, {
      permissions: [...admin.role.permissions, 'tenants.accessAny'],
    })
    await raw
      .collection(TenantMembership.name)
      .deleteMany({ userId: new ObjectId(admin._id), tenantId: new ObjectId(acme) })
    const document = await create(admin, acme)
    expect(document.owner).toEqual({ type: 'tenant', id: acme })
    const input = { tenantId: acme, expectedRevision: 1, ceiling: [] }
    const preview = await call('manager.tenants.ceiling.preview', context(admin), input)
    await call('manager.tenants.ceiling.apply', context(admin), {
      ...input,
      affectedRoles: preview.affectedRoles,
    })
    await expect(create(admin, acme)).rejects.toBeDefined()
    await expect(
      call('manager.tenant.roles.save', context(admin, acme), {
        name: 'Too much',
        permissions: [articleOwn],
      })
    ).rejects.toBeDefined()
  })

  it.skipIf(process.env.RAKUN_TENANT_DURABLE_TESTS !== '1')(
    'rechecks tenant membership and ceiling when deferred publication executes',
    async () => {
      const r = await role(acme)
      await join(ana, acme, r.id)
      const live = await create(ana, acme)
      const revoked = await create(ana, acme)
      const service = getEventService()
      const first = await service.enqueue(
        PublishContentTask,
        { contentType: Article.name, documentId: live._id, tenantId: acme },
        { actor: { type: 'manager-user', id: ana._id } }
      )
      for (let i = 0; i < 10; i++) await service.processPending({ persistent: true, limit: 100 })
      expect((await db.events.getJob(first.id))?.state).toBe('completed')
      expect(((await db.get(Article, live._id)) as any)._visibility).toBe('published')
      const second = await service.enqueue(
        PublishContentTask,
        { contentType: Article.name, documentId: revoked._id, tenantId: acme },
        { actor: { type: 'manager-user', id: ana._id } }
      )
      await call('manager.tenant.members.revoke', context(admin, acme), { userId: ana._id })
      for (let i = 0; i < 10; i++) await service.processPending({ persistent: true, limit: 100 })
      expect((await db.events.getJob(second.id))?.state).toBe('failed')
      expect(((await db.get(Article, revoked._id)) as any)._visibility).toBe('draft')
      await join(ana, acme, r.id)
      const third = await service.enqueue(
        PublishContentTask,
        { contentType: Article.name, documentId: revoked._id, tenantId: acme },
        { actor: { type: 'manager-user', id: ana._id } }
      )
      const lower = {
        tenantId: acme,
        expectedRevision: 1,
        ceiling: ceiling.filter((p) => p !== articleOwn),
      }
      const preview = await call('manager.tenants.ceiling.preview', context(admin), lower)
      await call('manager.tenants.ceiling.apply', context(admin), {
        ...lower,
        affectedRoles: preview.affectedRoles,
      })
      for (let i = 0; i < 10; i++) await service.processPending({ persistent: true, limit: 100 })
      expect(['failed', 'skipped']).toContain((await db.events.getJob(third.id))?.state)
      expect(((await db.get(Article, revoked._id)) as any)._visibility).toBe('draft')
    }
  )

  it('fences deletion against in-progress content creation and releases the fence on failure', async () => {
    const release = await beginTenantContentWrite(raw, beta)
    try {
      await expect(
        call('manager.tenants.delete', context(admin), { tenantId: beta })
      ).rejects.toBeDefined()
    } finally {
      await release()
    }
    expect((await db.get(Tenant, beta)).deleting).not.toBe(true)
    await expect(
      create(admin, beta, {
        related: { type: 'existing', contentType: Target.name, _id: new ObjectId().toHexString() },
      })
    ).rejects.toBeDefined()
    expect((await db.get(Tenant, beta)).activeWrites).toEqual([])
    await call('manager.tenants.delete', context(admin), { tenantId: beta })
    expect(await db.find(Tenant, { _id: beta })).toBeNull()
  })
  it('keeps variant families in one space and preserves ownership and authorship', async () => {
    const r = await role(acme)
    await join(ana, acme, r.id)
    const source = await create(admin, acme)
    const variant = (await createContent({
      ctx: context(ana, acme),
      familySource: source,
      input: {
        contentType: Article.name,
        data: { _type: Article.name, title: 'Variant', slug: crypto.randomUUID() },
      },
    })) as Record<string, unknown> & { _id: string }
    expect(variant.owner).toEqual(source.owner)
    expect(variant.tenantId).toBe(acme)
    expect(variant.createdBy).toBe(source.createdBy)
    await expect(
      createContent({
        ctx: context(admin, beta),
        familySource: source,
        input: {
          contentType: Article.name,
          data: { _type: Article.name, title: 'Attack', slug: crypto.randomUUID() },
        },
      })
    ).rejects.toBeDefined()
    await expect(
      db.create(Article, {
        _type: Article.name,
        title: 'Attack',
        slug: crypto.randomUUID(),
        tenantId: beta,
        _localeVariantGroupId: source._id,
        _localeVariantRole: 'variant',
      } as never)
    ).rejects.toBeDefined()
  })

  it('carries the authorized space into binary upload headers without changing personal uploads', async () => {
    createMediaService({
      adapter: {
        createPresignedPut: async ({ key }) => ({ key, url: '/upload' }),
        createPresignedGet: async () => ({ url: '/media', expiresAt: new Date() }),
        publicUrl: () => null,
        headObject: async () => ({ size: 2, mime: 'text/plain' }),
        putObject: async () => {},
        deleteObject: async () => {},
      },
    })
    try {
      const input = { fileName: 'fixture.txt', mime: 'text/plain', size: 2 }
      const local = await prepareUploadHandler({ ctx: context(admin, acme), input })
      expect(local.headers?.['x-rakun-tenant']).toBe(acme)
      expect(verifyMediaUploadToken(local.uploadToken)?.tenantId).toBe(acme)
      const personal = await prepareUploadHandler({ ctx: context(admin), input })
      expect(personal.headers?.['x-rakun-tenant']).toBeUndefined()
      expect(verifyMediaUploadToken(personal.uploadToken)?.tenantId).toBeUndefined()
    } finally {
      resetMediaService()
    }
  })

  it('binds media tokens to a space and rejects private media from another tenant', async () => {
    const r = await role(beta, ['content.Media.own'])
    await join(ana, beta, r.id)
    const token = createMediaUploadToken({
      key: 'private/acme-file',
      access: 'private',
      mime: 'image/png',
      size: 12,
      userId: ana._id,
      tenantId: acme,
    })
    expect(verifyMediaUploadToken(token)?.tenantId).toBe(acme)
    await expect(
      finalizeUploadHandler({
        ctx: context(ana, beta),
        input: { key: 'private/acme-file', uploadToken: token },
      })
    ).rejects.toBeDefined()
    const privateMedia = await db.create(Media, {
      _type: 'Media',
      tenantId: acme,
      name: 'Private file',
      originalName: 'file.png',
      key: 'private/acme-file',
      access: 'private',
      mime: 'image/png',
      size: 12,
      uploadedAt: new Date(),
      status: 'uploaded',
    } as never)
    await expect(
      call('manager.auth.updateAccount', context(ana), {
        user: ana.user,
        avatarId: privateMedia._id,
      })
    ).rejects.toBeDefined()
    await expect(
      getMediaUrlHandler({ ctx: context(ana, beta), input: { key: 'private/acme-file' } })
    ).rejects.toBeDefined()
    await expect(
      getMediaUrlHandler({ ctx: context(admin), input: { key: 'private/acme-file' } })
    ).rejects.toBeDefined()
  })
  it('does not use a tenant template as the default public or personal template', async () => {
    await db.create(ContentTemplate, {
      _type: ContentTemplate.name,
      tenantId: acme,
      contentType: TemplatePage.name,
      payload: serializePreviewData([]),
      revision: 1,
    } as never)
    await db.create(ContentTemplate, {
      _type: ContentTemplate.name,
      tenantId: beta,
      contentType: TemplatePage.name,
      payload: serializePreviewData([]),
      revision: 2,
    } as never)
    expect(await getContentTemplate(db, TemplatePage)).toEqual({ configured: false })
    await withManagerSpace(context(admin, acme), async () =>
      expect((await getContentTemplate(db, TemplatePage)).revision).toBe(1)
    )
    await withManagerSpace(context(admin, beta), async () =>
      expect((await getContentTemplate(db, TemplatePage)).revision).toBe(2)
    )
    await db.create(ContentTemplate, {
      _type: ContentTemplate.name,
      contentType: TemplatePage.name,
      payload: serializePreviewData([]),
      revision: 3,
    })
    expect((await getContentTemplate(db, TemplatePage)).revision).toBe(3)
  })
})
