import assert from 'node:assert/strict'
import {
  createWebOperationDefinitions,
  ensureRakunBootstrap,
  ensureRakunInitialized,
  shutdownRakun,
  type RakunRequestContext,
} from '@rakun-kit/core'

import { accounts, seedId } from './fixtures'
import { managerAs } from './manager-client'
import { bootstrap } from './rakun.config'
import type { CatalogProduct } from './src/rakun/content-types'

try {
  // Expected denied operations are audited normally; keep their diagnostic
  // traces out of this check's output.
  ensureRakunBootstrap({ ...bootstrap, logger: { level: 'fatal' } })
  await ensureRakunInitialized()
  const admin = managerAs(accounts.admin.id.toString())
  const organizations = await admin('manager.tenants.list', undefined)
  const acme = organizations.find((tenant) => tenant.name === 'Acme')!
  const beta = organizations.find((tenant) => tenant.name === 'Beta')!
  assert.ok(acme && beta, 'Run the preview seed before checking')

  const anaSpaces = await managerAs(accounts.ana.id.toString())('manager.spaces', undefined)
  assert.ok(
    anaSpaces.spaces
      .find((space) => space.id === acme.id)
      ?.permissions.includes('content.Product.updateAny')
  )
  assert.ok(
    !anaSpaces.spaces
      .find((space) => space.id === beta.id)
      ?.permissions.includes('content.Product.own')
  )
  const query = { contentType: 'Product', query: { options: { limit: 'all' as const } } }
  const acmeProducts = await managerAs(accounts.ana.id.toString(), acme.id)('manager.list', query)
  const betaProducts = await managerAs(accounts.ana.id.toString(), beta.id)('manager.list', query)
  const personalProducts = await managerAs(accounts.ana.id.toString())('manager.list', query)
  for (const [result, tenantId] of [
    [acmeProducts, acme.id],
    [betaProducts, beta.id],
    [personalProducts, undefined],
  ] as const) {
    assert.equal(result.items.length, 2)
    assert.ok(result.items.every((item) => (item.tenantId ?? undefined) === tenantId))
  }
  await assert.rejects(() =>
    managerAs(accounts.bruno.id.toString(), acme.id)('manager.list', query)
  )
  await assert.rejects(() =>
    managerAs(accounts.ana.id.toString(), acme.id)('manager.get', {
      contentType: 'Product',
      id: seedId(44).toString(),
    })
  )
  const operator = await managerAs(accounts.operator.id.toString(), beta.id)(
    'manager.spaces',
    undefined
  )
  assert.ok(operator.permissions.includes('tenant.roles.manage'))
  const guest = managerAs(accounts.guest.id.toString())
  const guestSpaces = await guest('manager.spaces', undefined)
  const invitations = await guest('manager.invitations.list', undefined)
  assert.ok(
    invitations.some((invite) => invite.tenantId === acme.id) ||
      guestSpaces.spaces.some((space) => space.id === acme.id)
  )

  const ctx: RakunRequestContext = {
    getUser: () => {
      throw new Error('Public request has no manager user')
    },
  }
  const web = createWebOperationDefinitions()
  for (const [path, count, tenantId] of [
    ['/', 3, undefined],
    ['/products/', 3, undefined],
    ['/products/acme/', 1, acme.id],
    ['/products/beta/', 1, beta.id],
  ] as const) {
    const page = await web['web.page'].resolve({ ctx, input: { path } })
    const modules = page.layout.flatMap((entry) => (entry.type === 'content' ? entry.modules : []))
    const catalog = modules.find((module) => module._type === 'Catalog')!
    assert.ok(catalog, `Catalog module at ${path}`)
    const products = catalog.products as CatalogProduct[]
    assert.equal(products.length, count, `Published products at ${path}`)
    assert.equal(catalog.publicTenantId, tenantId)
    assert.ok(products.every((product) => product.href && !product.title.includes('draft')))
  }
  for (const path of [
    '/products/red-table/',
    '/products/acme/red-table/',
    '/products/beta/red-table/',
  ]) {
    const page = await web['web.page'].resolve({ ctx, input: { path } })
    assert.ok(
      page.layout.some(
        (entry) =>
          entry.type === 'content' &&
          entry.modules.some(
            (module) => module._type === 'ProductDetail' && typeof module.title === 'string'
          )
      )
    )
  }
  for (const input of [
    { path: '/products/acme/draft-table/' },
    { path: '/products/beta/red-table/', tenantId: acme.id },
  ]) {
    const page = await web['web.page'].resolve({ ctx, input })
    assert.ok(
      page.layout.some(
        (entry) =>
          entry.type === 'content' && entry.modules.some((module) => module._type === 'NotFound')
      )
    )
  }
  if (bootstrap.tenants?.publicContext) {
    for (const [name, tenantId] of [
      ['acme', acme.id],
      ['beta', beta.id],
    ] as const) {
      const page = await web['web.page'].resolve({
        ctx,
        input: { path: '/products/', headers: { host: `${name}.localhost:4300` } },
      })
      const catalog = page.layout
        .flatMap((entry) => (entry.type === 'content' ? entry.modules : []))
        .find((module) => module._type === 'Catalog')!
      assert.equal(catalog.publicTenantId, tenantId)
      assert.equal((catalog.products as CatalogProduct[]).length, 1)
      assert.equal(page.renderMode, 'dynamic')
    }
    const paths = await web['web.staticPaths'].resolve({ ctx, input: undefined })
    assert.equal(paths.items.length, 0)
  }
  console.log(
    'Tenant checks passed: spaces, roles, isolation, invitations, public listings, details and draft exclusion.'
  )
} finally {
  await shutdownRakun()
}
