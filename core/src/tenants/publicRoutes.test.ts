import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import type { Db } from 'mongodb'
import { mongoTestUri } from '../../test-utils/mongo'
import { ensureRakunInitialized, rakunBootstrap, shutdownRakun } from '../index'
import { getRakunBootstrapOptions } from '../bootstrapState'
import ContentType from '../lib/ContentType'
import { Fields } from '../lib/fields'
import { createPlatform } from '../platform'
import { getMongoService } from '../orm'
import type { DBService } from '../orm/dbService'
import {
  Language,
  Page,
  Route,
  RouteMap,
  RouteLayoutModule,
  RouteLayoutModuleOverride,
  RouteLocaleVariant,
  Tenant,
  TenantRouteMapping,
  TenantRole,
  TenantMembership,
  TenantInvitation,
  ManagerUser,
  ManagerRole,
  PreviewSnapshot,
  SeoSettings,
} from '../internal-content-types'
import type { ManagerUserSchema } from '../internal-content-types/ManagerUser'
import { createManagerOperationDefinitions } from '../api/operations/manager'
import { createWebOperationDefinitions } from '../api/operations/web'
import { syncConfiguredRoutes } from '../api/utils/routes/syncConfiguredRoutes'
import { regenerateAllRoutesMap } from '../api/utils/routes/updateRoutesMap'
import { getPage } from '../api/routes/web/page'
import { getSitemap } from '../api/routes/web/sitemap'
import { getStaticPaths } from '../api/routes/web/staticPaths'
import { getPreviewPage } from '../api/routes/web/previewPage'
import { createPreviewHandler } from '../api/routes/manager/preview/create'
import { getPublicContext, withPublicContext } from './publicContext'
import { withManagerSpace } from './context'
import { getLink } from '../api/utils/getLink'
import { createContent, deleteContent } from '../commands'
import { queryEvents } from '../eventLog'

const Product = new ContentType({
  name: 'PublicTenantProduct',
  fields: { title: Fields.string().required(), slug: Fields.string().type('Slug').required() },
  documentVisibility: true,
  hooks: { onGet: ({ data }) => ({ ...data, publicScope: getPublicContext()?.tenantId }) },
})
const Header = new ContentType({
  name: 'PublicTenantHeader',
  fields: { title: Fields.string().required() },
  hooks: {
    onGet: async ({ data, context }) => ({
      ...data,
      productCount: (await context.db.list(Product, { options: { limit: 'all' } })).totalItems,
    }),
  },
})
const Child = new ContentType({
  name: 'PublicTenantReview',
  documentVisibility: true,
  fields: {
    slug: Fields.string().type('Slug').required(),
    product: Fields.relation(Product, 'existing').required(),
  },
})
const ctx = (user: ManagerUserSchema, tenantId?: string) => ({
  user,
  tenantId,
  getUser: () => user,
})
const ceiling = [
  `content.${Child.name}.own`,
  `content.${Child.name}.readAny`,
  `content.${Header.name}.own`,
  `content.${Header.name}.readAny`,
  'tenant.routes.manage',
  'tenant.roles.manage',
  'tenant.members.manage',
  `content.${Product.name}.own`,
  `content.${Product.name}.readAny`,
]

describe.skipIf(!process.env.RAKUN_TEST_MONGO_URI)('public tenant routes', () => {
  let db: DBService
  let raw: Db
  let admin: ManagerUserSchema
  let acme: string
  let beta: string
  let listingId: string
  let productRoute: string
  let pageRoute: string
  let childRoute: string
  let languages: Awaited<ReturnType<DBService['getAll']>>
  let operations: ReturnType<typeof createManagerOperationDefinitions>
  const call = async (
    name: keyof typeof operations,
    tenantId?: string,
    input?: unknown
  ): Promise<any> => {
    const operation = operations[name]
    const result = await operation.resolve({
      ctx: ctx(admin, tenantId),
      input: operation.input?.parse(input),
    } as never)
    const output = operation.output.parse(result)
    await operation.onSuccess?.({ ctx: ctx(admin, tenantId), result: output } as never)
    return output
  }
  const assign = async (
    routeId: string,
    documentId: string,
    contentType: string,
    tenantId?: string
  ) => {
    for (const language of languages)
      await db.create(RouteLocaleVariant, {
        _type: 'RouteLocaleVariant',
        routeId,
        routeKey: contentType === 'Page' ? 'pages' : 'products',
        contentType,
        groupId: documentId,
        documentId,
        languageId: language._id,
        ...(tenantId ? { tenantId } : {}),
      })
  }
  const product = async (slug: string, tenantId?: string, visibility = 'published') => {
    const doc = await db.create(Product, {
      _type: Product.name,
      title: slug,
      slug,
      _visibility: visibility,
      tenantId,
      owner: tenantId ? { type: 'tenant', id: tenantId } : { type: 'user', id: admin._id },
      createdBy: admin._id,
    } as never)
    await assign(productRoute, doc._id, Product.name, tenantId)
    return doc
  }
  const mapping = (tenantId: string, slug: string) =>
    call('manager.tenant.routes.save', tenantId, {
      routeId: productRoute,
      pageId: listingId,
      slug,
    })
  beforeAll(async () => {
    Page.withHooks({
      onGet: async ({ data, context }) =>
        context.surface === 'web' || context.surface === 'preview'
          ? {
              ...data,
              products: (
                await context.db.list(Product, { options: { limit: 'all', fields: ['title'] } })
              ).items,
              publicScope: getPublicContext()?.tenantId,
            }
          : data,
    })
    rakunBootstrap({
      literals: {},
      contentTypes: [Product, Child, Header],
      tenants: { enabled: true },
      eventSystem: { enabled: process.env.RAKUN_TENANT_DURABLE_TESTS === '1' },
      mongo: {
        MONGO_URI: mongoTestUri(
          `cms_test_public_tenants_${crypto.randomUUID().replaceAll('-', '')}`
        ),
        ENVIRONMENT: 'test',
      },
      platform: createPlatform({ deployment: 'serverless' }),
      logger: { level: 'fatal' },
      syncRoutes: false,
      routes: [
        {
          key: 'pages',
          contentType: 'Page',
          field: 'slug',
          defaultBasePath: '',
          hasPage: true,
          dynamic: false,
        },
        {
          key: 'reviews',
          contentType: Child.name,
          field: 'slug',
          defaultBasePath: 'reviews',
          hasPage: true,
          dynamic: false,
          parentKey: 'products',
          parentRelationField: 'product',
        },
        {
          key: 'products',
          contentType: Product.name,
          field: 'slug',
          defaultBasePath: { en: 'products', es: 'productos' },
          hasPage: true,
          dynamic: false,
          tenantMapping: true,
          layout: [{ key: 'header', contentType: Header.name }, { type: 'content' }],
        },
      ],
    })
    await ensureRakunInitialized()
    db = await getMongoService()
    raw = db.rawDB as Db
    operations = createManagerOperationDefinitions()
    await raw.collection('Language').deleteMany({})
    await db.create(Language, { _type: 'Language', code: 'en', name: 'English', default: true })
    await db.create(Language, { _type: 'Language', code: 'es', name: 'Spanish', default: false })
    languages = await db.getAll(Language)
    const routes = await syncConfiguredRoutes()
    productRoute = routes.find((r) => r.contentType === Product.name)!._id
    childRoute = routes.find((r) => r.contentType === Child.name)!._id
    pageRoute = routes.find((r) => r.contentType === 'Page')!._id
  })
  beforeEach(async () => {
    getRakunBootstrapOptions()!.tenants!.publicContext = undefined
    for (const ct of [
      Header,
      Child,
      Product,
      Page,
      RouteMap,
      RouteLocaleVariant,
      TenantRouteMapping,
      Tenant,
      TenantRole,
      TenantMembership,
      TenantInvitation,
      PreviewSnapshot,
      SeoSettings,
    ])
      await raw.collection(ct.name).deleteMany({})
    const role = await db.create(ManagerRole, {
      _type: 'ManagerRole',
      name: crypto.randomUUID(),
      permissions: [
        'tenants.create',
        'tenants.ceiling.configure',
        'tenants.accessAny',
        ...ceiling,
        'content.Page.own',
      ],
    })
    const user = await db.create(ManagerUser, {
      _type: 'ManagerUser',
      user: crypto.randomUUID(),
      email: `${crypto.randomUUID()}@example.test`,
      password: 'testing-password',
      twoFactorEnabled: false,
      role: { type: 'existing', contentType: 'ManagerRole', _id: role._id },
    })
    admin = { ...user, role } as unknown as ManagerUserSchema
    acme = (
      await call('manager.tenants.create', undefined, {
        name: 'Acme',
        ceiling,
        initialRoleName: 'Admin',
      })
    ).id
    beta = (
      await call('manager.tenants.create', undefined, {
        name: 'Beta',
        ceiling,
        initialRoleName: 'Admin',
      })
    ).id
    const page = await db.create(Page, {
      _type: 'Page',
      title: { _tag: 'Translatable', en: 'Products', es: 'Productos' },
      slug: { _tag: 'Translatable', en: 'products', es: 'productos' },
      _visibility: 'published',
      _iterator: [],
      createdBy: admin._id,
    })
    await db.create(SeoSettings, {
      _type: 'SeoSettings',
      key: 'default',
      siteUrl: 'https://example.test',
      defaultSeo: {
        type: 'new',
        contentType: 'Seo',
        data: { _type: 'Seo', title: { _tag: 'Translatable', en: 'Catalog' } },
      },
    } as never)
    const header = await db.create(Header, {
      _type: Header.name,
      title: 'Shared header',
      createdBy: admin._id,
    })
    const headerSlot = (await db.getAll(RouteLayoutModule)).find((m) => m.routeId === productRoute)!
    await db.update(RouteLayoutModule, headerSlot._id, { moduleId: header._id })
    listingId = page._id
    await assign(pageRoute, page._id, 'Page')
    await regenerateAllRoutesMap()
  })
  afterAll(async () => {
    Page.hooks = undefined
    if (raw) await raw.dropDatabase()
    await shutdownRakun()
  })

  it('reuses the listing, isolates tenant catalogs and keeps the aggregate catalog', async () => {
    await mapping(acme, 'acme')
    await mapping(beta, 'beta')
    const a = await product('red-table', acme)
    const b = await product('red-table', beta)
    const p = await product('red-table')
    await product('draft', acme, 'draft')
    await product('hidden', beta, 'hidden')
    await regenerateAllRoutesMap()
    const shared = await getPage({ path: '/products' })
    expect((shared.info?.products as unknown[]).length).toBe(3)
    const scoped = await getPage({ path: '/products/acme' })
    expect(scoped.info?.publicScope).toBe(acme)
    expect(scoped.info?.publicTenantId).toBe(acme)
    expect(scoped.info?.tenantId).toBeUndefined()
    expect((scoped.info?.products as { _id: string }[]).map((p) => p._id)).toEqual([a._id])
    const detail = await getPage({ path: '/products/acme/red-table' })
    expect(detail.info?._id).toBe(a._id)
    const header = detail.layout.find((entry) => entry.type === 'module')
    expect(header?.type === 'module' && header.module?.title).toBe('Shared header')
    expect(header?.type === 'module' && header.module?.productCount).toBe(1)
    expect((await getPage({ path: '/products/beta/red-table' })).info?._id).toBe(b._id)
    expect((await getPage({ path: '/products/red-table' })).info?._id).toBe(p._id)
    expect(scoped.seo?.alternates?.es).toBe('https://example.test/es/productos/acme/')
    expect((await getPage({ path: '/es/productos/acme/red-table' })).info?.publicScope).toBe(acme)
  })
  it('checks final URLs before persisting a conflicting mapping and audits the error', async () => {
    await product('acme')
    await regenerateAllRoutesMap()
    await expect(mapping(acme, 'acme')).rejects.toMatchObject({ appError: { key: 'CONFLICT' } })
    expect((await db.getAll(TenantRouteMapping)).length).toBe(0)
    expect((await getPage({ path: '/products/acme' })).info?.title).toBe('acme')
    const events = await queryEvents({ types: ['api.operation.failed'], limit: 10 })
    expect(JSON.stringify(events)).toContain('manager.tenant.routes.save')
    expect(JSON.stringify(events)).not.toContain('testing-password')
  })
  it('rejects duplicate segments and stale mapping revisions', async () => {
    const m = await mapping(acme, 'acme')
    await expect(mapping(beta, 'acme')).rejects.toMatchObject({ appError: { key: 'CONFLICT' } })
    await expect(
      call('manager.tenant.routes.save', acme, {
        id: m.id,
        expectedRevision: 99,
        routeId: productRoute,
        pageId: listingId,
        slug: 'new',
      })
    ).rejects.toMatchObject({ appError: { key: 'CONFLICT' } })
    expect((await getPage({ path: '/products/acme' })).info?.publicScope).toBe(acme)
  })
  it('updates details and aliases when the base page or mapping changes', async () => {
    const m = await mapping(acme, 'acme')
    await product('red-table', acme)
    await regenerateAllRoutesMap()
    await db.update(Page, listingId, {
      slug: { _tag: 'Translatable', en: 'catalog', es: 'catalogo' },
    })
    await regenerateAllRoutesMap()
    expect((await getPage({ path: '/catalog/acme/red-table' })).info?.publicScope).toBe(acme)
    expect((await getPage({ path: '/products/acme/red-table' })).info).toBeUndefined()
    await call('manager.tenant.routes.save', acme, {
      id: m.id,
      expectedRevision: m.revision,
      routeId: productRoute,
      pageId: listingId,
      slug: 'new',
    })
    expect((await getPage({ path: '/catalog/new/red-table' })).info?.publicScope).toBe(acme)
    expect(
      (await db.list(RouteMap, { filter: { path: '/catalog/acme/red-table/' } })).items
    ).toHaveLength(0)
  })
  it('filters public predicates before projections and counts without changing manager authority', async () => {
    await product('a', acme)
    await product('b', beta)
    await product('draft', acme, 'draft')
    const list = await withPublicContext({ tenantId: acme }, () =>
      db.list(Product, {
        filter: { $or: [{ tenantId: beta }, { title: 'a' }, { title: 'draft' }] } as never,
        options: { fields: ['title'], limit: 'all' },
      })
    )
    expect(list.totalItems).toBe(1)
    expect(list.items.map((p) => p.title)).toEqual(['a'])
    await withManagerSpace(ctx(admin, acme), async () => {
      expect(
        (
          await withPublicContext({ tenantId: beta }, () =>
            db.list(Product, { options: { limit: 'all' } })
          )
        ).items
      ).toHaveLength(0)
    })
  })
  it('includes contextual URLs in sitemap and static paths', async () => {
    await mapping(acme, 'acme')
    await product('red', acme)
    await regenerateAllRoutesMap()
    expect((await getSitemap()).items.map((p) => p.path)).toContain('/products/acme/')
    expect((await getStaticPaths()).items.map((p) => p.path)).toContain('/products/acme/red/')
  })
  it('supports explicit application/domain scope and disables path-only static caches', async () => {
    await product('a', acme)
    await product('b', beta)
    await regenerateAllRoutesMap()
    const config = getRakunBootstrapOptions()!.tenants!
    config.publicContext = ({ headers }) =>
      headers?.host === 'acme.test' ? { tenantId: acme } : undefined
    const page = await getPage({ path: '/products', headers: { host: 'acme.test' } })
    expect(page.renderMode).toBe('dynamic')
    expect(page.info?.publicScope).toBe(acme)
    expect(page.info?.products as unknown[]).toHaveLength(1)
    expect(await getStaticPaths()).toEqual({ items: [] })
    expect((await getPage({ path: '/products/b', tenantId: acme })).info).toBeUndefined()
    const web = createWebOperationDefinitions()
    const scopedSitemap = await web['web.sitemap'].resolve({
      ctx: {
        getUser: () => {
          throw Error('public')
        },
        req: { headers: { host: 'acme.test' } },
      },
      input: {},
    })
    expect(scopedSitemap.items.map((p) => p.path)).toEqual(['/es/productos/a/', '/products/a/'])
  })
  it('uses mapped preview paths and retains preview authorization', async () => {
    await mapping(acme, 'acme')
    const draft = await product('draft', acme, 'draft')
    const preview = await createPreviewHandler({
      ctx: ctx(admin, acme),
      input: {
        contentType: Product.name,
        documentId: draft._id,
        data: { _type: Product.name, title: 'Preview', slug: 'draft' },
      },
    })
    expect(preview.path).toBe('/products/acme/draft/')
    const page = await getPreviewPage({ path: preview.path, token: preview.token })
    expect(page.info?.title).toBe('Preview')
    expect(page.info?.tenantId).toBe(acme)
    expect((await getPage({ path: preview.path })).info).toBeUndefined()
  })
  it('keeps canonical links separate from contextual listing aliases', async () => {
    await mapping(acme, 'acme')
    await mapping(beta, 'beta')
    expect((await getLink('pages', listingId)).en).toBe('/products/')
    expect(
      (await withPublicContext({ tenantId: acme }, () => getLink('pages', listingId))).en
    ).toBe('/products/acme/')
  })
  it('inherits mapped parents and uses their assigned locale variant', async () => {
    await mapping(acme, 'acme')
    const parent = await product('red-table', acme)
    const spanish = await db.create(Product, {
      _type: Product.name,
      title: 'Mesa',
      slug: 'mesa',
      tenantId: acme,
      owner: { type: 'tenant', id: acme },
      createdBy: admin._id,
      _visibility: 'published',
      _localeVariantGroupId: parent._id,
      _localeVariantRole: 'variant',
    } as never)
    const es = languages.find((l) => l.code === 'es')!
    await db.updateMany(
      RouteLocaleVariant,
      { routeId: productRoute, groupId: parent._id, languageId: es._id },
      { documentId: spanish._id }
    )
    const child = await db.create(Child, {
      _type: Child.name,
      slug: 'great',
      _visibility: 'published',
      tenantId: acme,
      owner: { type: 'tenant', id: acme },
      createdBy: admin._id,
      product: { type: 'existing', contentType: Product.name, _id: parent._id },
    } as never)
    await assign(childRoute, child._id, Child.name, acme)
    await regenerateAllRoutesMap()
    const paths = (await db.getAll(RouteMap))
      .filter((r) => r.contentTypeId === child._id)
      .map((r) => r.path)
    expect(paths).toContain('/products/acme/red-table/reviews/great/')
    expect(paths).toContain('/es/productos/acme/mesa/reviews/great/')
    const preview = await createPreviewHandler({
      ctx: ctx(admin, acme),
      input: {
        contentType: Child.name,
        documentId: child._id,
        data: {
          _type: Child.name,
          slug: 'preview',
          product: { type: 'existing', contentType: Product.name, _id: parent._id },
        },
      },
    })
    expect(preview.path).toBe('/products/acme/red-table/reviews/preview/')
    expect((await getPage({ path: '/products/acme/red-table/reviews/great' })).info?._id).toBe(
      child._id
    )
  })
  it('rechecks local mapping permission and rejects IDs from another space', async () => {
    const m = await mapping(acme, 'acme')
    await expect(
      call('manager.tenant.routes.delete', beta, { id: m.id, expectedRevision: m.revision })
    ).rejects.toBeDefined()
    const role = (await db.list(TenantRole, { filter: { tenantId: acme } as never })).items[0]
    await db.update(TenantRole, role._id, {
      permissions: ceiling.filter((p) => p !== 'tenant.routes.manage'),
    })
    await expect(call('manager.tenant.routes.list', acme)).rejects.toMatchObject({
      appError: { key: 'FORBIDDEN' },
    })
    expect(await db.getAll(TenantRouteMapping)).toHaveLength(1)
  })
  it('does not delete a mapping when reverting to a shared URL would collide', async () => {
    const m = await mapping(acme, 'acme')
    await product('red', acme)
    await product('red')
    await regenerateAllRoutesMap()
    await expect(
      call('manager.tenant.routes.delete', acme, { id: m.id, expectedRevision: m.revision })
    ).rejects.toMatchObject({ appError: { key: 'CONFLICT' } })
    expect(await db.find(TenantRouteMapping, { _id: m.id })).not.toBeNull()
    expect((await getPage({ path: '/products/acme/red' })).info?.publicScope).toBe(acme)
  })
  it.skipIf(process.env.RAKUN_TENANT_DURABLE_TESTS !== '1')(
    'rolls back a conflicting publication and concurrent mapping claims',
    async () => {
      const results = await Promise.allSettled([mapping(acme, 'same'), mapping(beta, 'same')])
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
      expect(await db.getAll(TenantRouteMapping)).toHaveLength(1)
      await expect(
        createContent({
          ctx: ctx(admin),
          input: {
            contentType: Product.name,
            data: {
              _type: Product.name,
              title: 'Collision',
              slug: 'same',
              _visibility: 'published',
            },
          },
        })
      ).rejects.toMatchObject({ appError: { key: 'CONFLICT' } })
      expect((await db.list(Product, { filter: { slug: 'same' } })).totalItems).toBe(0)
    }
  )
  it('authorizes document layout overrides in their own space and retains the shared default', async () => {
    await mapping(acme, 'acme')
    const doc = await product('red', acme)
    const local = await db.create(Header, {
      _type: Header.name,
      title: 'Acme header',
      tenantId: acme,
      owner: { type: 'tenant', id: acme },
      createdBy: admin._id,
    } as never)
    const foreign = await db.create(Header, {
      _type: Header.name,
      title: 'Beta header',
      tenantId: beta,
      owner: { type: 'tenant', id: beta },
      createdBy: admin._id,
    } as never)
    const reference = {
      contentType: Product.name,
      contentTypeId: doc._id,
      routeId: productRoute,
      key: 'header',
    }
    const before = await call('manager.routeLayout.get', acme, reference)
    expect(before.modules).toHaveLength(1)
    expect(before.options[0].items.map((item: { value: string }) => item.value)).toEqual([
      local._id,
    ])
    await expect(
      call('manager.routeLayout.setOverride', acme, { ...reference, moduleId: foreign._id })
    ).rejects.toBeDefined()
    const saved = await call('manager.routeLayout.setOverride', acme, {
      ...reference,
      moduleId: local._id,
    })
    expect(saved.override.moduleId).toBe(local._id)
    expect((await call('manager.routeLayout.get', acme, reference)).overrides).toHaveLength(1)
    const page = await getPage({ path: '/products/acme/red' })
    const header = page.layout.find((entry) => entry.type === 'module')
    expect(header?.type === 'module' && header.module?.title).toBe('Acme header')
    await call('manager.routeLayout.setOverride', acme, { ...reference, moduleId: null })
    const restored = (await getPage({ path: '/products/acme/red' })).layout.find(
      (entry) => entry.type === 'module'
    )
    expect(restored?.type === 'module' && restored.module?.title).toBe('Shared header')
    await call('manager.routeLayout.setOverride', acme, { ...reference, moduleId: local._id })
    await deleteContent({
      ctx: ctx(admin, acme),
      input: { contentType: Product.name, id: doc._id },
    })
    expect(await db.find(RouteLayoutModuleOverride, { contentTypeId: doc._id } as never)).toBeNull()
  })
  it('maps a published listing variant while its primary locale is a draft', async () => {
    const variant = await db.create(Page, {
      _type: 'Page',
      title: { _tag: 'Translatable', en: 'Catalog' },
      slug: { _tag: 'Translatable', en: 'catalog', es: 'catalogo' },
      _iterator: [],
      _visibility: 'published',
      _localeVariantGroupId: listingId,
      _localeVariantRole: 'variant',
      createdBy: admin._id,
    } as never)
    const es = languages.find((l) => l.code === 'es')!
    await db.updateMany(
      RouteLocaleVariant,
      { routeId: pageRoute, groupId: listingId, languageId: es._id },
      { documentId: variant._id }
    )
    await db.update(Page, listingId, { _visibility: 'draft' })
    await regenerateAllRoutesMap()
    await mapping(acme, 'acme')
    await product('red', acme)
    await regenerateAllRoutesMap()
    expect((await getPage({ path: '/es/catalogo/acme/red' })).info?.publicTenantId).toBe(acme)
    expect((await getPage({ path: '/products/acme/red' })).info).toBeUndefined()
  })
})
