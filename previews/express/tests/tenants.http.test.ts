import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import express from 'express'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { ObjectId, type Db } from 'mongodb'
import {
  ContentType,
  f,
  rakunBootstrap,
  ensureRakunInitialized,
  shutdownRakun,
  getMongoService,
  createRakunOperationDefinitions,
} from '@rakun-kit/core'
import { ManagerRole, ManagerUser } from '@rakun-kit/core/internal-content-types'
import { rakunExpress } from '../../../adapters/express/src/index'
import { rakunNext } from '../../../adapters/next/src/index'
import { createRakunApiHandler } from '../../../adapters/bun/src/api'
import { mongoTestUri } from '../../../core/test-utils/mongo'

// The integration tsconfig binds all adapters to the same core instance.
const Story = new ContentType({
  name: 'HttpTenantStory',
  fields: { title: f.string().required() },
  menu: { title: 'Stories' },
  versioning: true,
  documentVisibility: true,
})
const grants = ['own', 'readAny', 'updateAny', 'transfer'].map(
  (action) => `content.${Story.name}.${action}`
)

describe.skipIf(!process.env.RAKUN_TEST_MONGO_URI)('tenant HTTP adapter integration', () => {
  let raw: Db
  let server: Server
  let baseUrl: string
  let adminToken: string, authorToken: string, receiverToken: string
  let authorId: string, receiverId: string
  const operations = () => createRakunOperationDefinitions()
  type OperationName = keyof ReturnType<typeof operations>
  const next = rakunNext()
  const bun = createRakunApiHandler()
  const adapters = {
    express: async (request: Request, path: string[]) =>
      fetch(`${baseUrl}/${path.join('/')}${new URL(request.url).search}`, request),
    next: async (request: Request, path: string[]) =>
      next.POST(request, { params: Promise.resolve({ rakun: path }) }),
    bun: async (request: Request, path: string[]) => bun(request, path),
  }
  const call = async (
    adapter: keyof typeof adapters,
    name: OperationName,
    input?: unknown,
    token?: string,
    tenantId?: string
  ): Promise<{ status: number; body: any }> => {
    const operation = operations()[name]
    const url = new URL(`http://127.0.0.1/api/rakun/${name.replaceAll('.', '/')}`)
    if (operation.method === 'get' && input) {
      for (const [key, value] of Object.entries(input))
        url.searchParams.set(key, typeof value === 'string' ? value : JSON.stringify(value))
    }
    const request = new Request(url, {
      method: operation.method.toUpperCase(),
      headers: {
        'content-type': 'application/json',
        ...(token ? { cookie: `session=${token}` } : {}),
        ...(tenantId ? { 'x-rakun-tenant': tenantId } : {}),
      },
      ...(operation.method !== 'get' && input !== undefined ? { body: JSON.stringify(input) } : {}),
    })
    const response = await adapters[adapter](request, name.split('.'))
    return { status: response.status, body: await response.json() }
  }
  beforeAll(async () => {
    rakunBootstrap({
      literals: {},
      contentTypes: [Story],
      tenants: { enabled: true },
      mongo: {
        MONGO_URI: mongoTestUri(`cms_test_tenant_http_${new ObjectId().toHexString()}`),
        ENVIRONMENT: 'test',
      },
      syncRoutes: false,
      logger: { level: 'fatal' },
    })
    await ensureRakunInitialized()
    const db = await getMongoService()
    raw = db.rawDB as Db
    const account = async (name: string, permissions: string[]) => {
      const role = await db.create(ManagerRole, { _type: ManagerRole.name, name, permissions })
      return db.create(ManagerUser, {
        _type: ManagerUser.name,
        user: name,
        email: `${name}@example.test`,
        password: 'LocalFixture123!',
        twoFactorEnabled: false,
        role: { _id: role._id, contentType: ManagerRole.name, type: 'existing' },
      })
    }
    await account('http-admin', ['tenants.create', 'tenants.ceiling.configure', ...grants])
    authorId = (await account('http-author', grants))._id
    receiverId = (await account('http-receiver', grants))._id
    const app = express()
    app.use('/api/rakun', rakunExpress({ realtime: false }))
    server = await new Promise<Server>((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening))
    })
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/rakun`
    for (const [name, assign] of [
      [
        'http-admin',
        (token: string) => {
          adminToken = token
        },
      ],
      [
        'http-author',
        (token: string) => {
          authorToken = token
        },
      ],
      [
        'http-receiver',
        (token: string) => {
          receiverToken = token
        },
      ],
    ] as const) {
      const login = await call('express', 'manager.auth.login', {
        username: `${name}@example.test`,
        password: 'LocalFixture123!',
      })
      expect(login.status).toBe(200)
      assign(login.body.token)
    }
  })
  afterAll(async () => {
    if (server)
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve()))
      )
    if (raw?.databaseName.startsWith('cms_test_tenant_http_')) await raw.dropDatabase()
    await shutdownRakun()
  })
  for (const adapter of Object.keys(adapters) as (keyof typeof adapters)[]) {
    it(`${adapter}: authenticates, scopes content and explicitly accepts a destination draft`, async () => {
      const ok = async (
        name: OperationName,
        input?: unknown,
        token = adminToken,
        tenantId?: string
      ) => {
        const result = await call(adapter, name, input, token, tenantId)
        expect(result.status).toBe(200)
        return result.body
      }
      const tenant = await ok('manager.tenants.create', {
        name: `${adapter} destination`,
        ceiling: [...grants, 'tenant.roles.manage', 'tenant.members.manage'],
        initialRoleName: 'Administrator',
      })
      const role = await ok(
        'manager.tenant.roles.save',
        { name: 'Receiver', permissions: grants },
        adminToken,
        tenant.id
      )
      const invitation = await ok(
        'manager.tenant.invitations.create',
        { userId: receiverId, roleId: role.id },
        adminToken,
        tenant.id
      )
      expect(
        (await call(adapter, 'manager.spaces', undefined, receiverToken, tenant.id)).status
      ).toBe(403)
      await ok('manager.invitations.accept', { id: invitation.id }, receiverToken)
      const source = await ok(
        'manager.create',
        {
          contentType: Story.name,
          data: {
            _type: Story.name,
            title: `${adapter} reviewed content`,
            _visibility: 'published',
          },
        },
        authorToken
      )
      expect(
        (
          await call(
            adapter,
            'manager.get',
            { contentType: Story.name, id: source._id },
            receiverToken,
            tenant.id
          )
        ).status
      ).toBe(404)
      const proposal = await ok(
        'manager.transfers.request',
        {
          id: new ObjectId().toHexString(),
          contentType: Story.name,
          documentId: source._id,
          recipient: { type: 'tenant', id: tenant.id },
          destinationTenantId: tenant.id,
        },
        authorToken
      )
      const preview = await ok(
        'manager.transfers.get',
        { id: proposal.id },
        receiverToken,
        tenant.id
      )
      expect(preview.documents).toHaveLength(1)
      const capabilities = await ok(
        'manager.transfers.capabilities',
        undefined,
        receiverToken,
        tenant.id
      )
      const result = await call(
        adapter,
        'manager.transfers.accept',
        { id: proposal.id, version: proposal.version },
        receiverToken,
        tenant.id
      )
      if (capabilities.acceptance) {
        expect(result.status).toBe(200)
        const manifest = proposal.manifest.find((item: any) => item.sourceId === source._id)
        const received = await ok(
          'manager.get',
          { contentType: Story.name, id: manifest.destinationId },
          receiverToken,
          tenant.id
        )
        expect(received).toMatchObject({
          owner: { type: 'tenant', id: tenant.id },
          tenantId: tenant.id,
          createdBy: authorId,
          _visibility: 'draft',
        })
        expect(
          (
            await call(
              adapter,
              'manager.get',
              { contentType: Story.name, id: source._id },
              authorToken
            )
          ).status
        ).toBe(404)
      } else {
        expect(result.status).toBe(400)
        const preserved = await ok(
          'manager.get',
          { contentType: Story.name, id: source._id },
          authorToken
        )
        expect(preserved.owner).toEqual({ type: 'user', id: authorId })
      }
      const errors = await raw
        .collection('RakunEventLog')
        .find({ type: 'api.operation.failed' })
        .toArray()
      expect(errors.length).toBeGreaterThan(0)
      expect(JSON.stringify(errors)).not.toContain('LocalFixture123!')
      expect(JSON.stringify(errors)).not.toContain(`${adapter} reviewed content`)
    })
  }
})
