import { describe, expect, test } from 'bun:test'
import { createHttpManagerClient } from './http'
import { createManagerClient, createSpaceManagerClient } from './request'
import { createManagerQueryOptions } from './react'
import { isManagerOwner } from '../state/permissions'
import { createSessionStoreWithContentTypes } from '../state/session'

const acme = '111111111111111111111111'
const beta = '222222222222222222222222'
const userId = '333333333333333333333333'

describe('space-bound manager clients', () => {
  test('normalizes header representations and selects Personal over inherited tenant headers', async () => {
    const calls: RequestInit[] = []
    const client = createHttpManagerClient({
      baseUrl: 'https://cms.example.test/api',
      headers: new Headers({ 'x-rakun-tenant': beta, 'x-project': 'fixture' }),
      fetch: (async (_url, init) => {
        calls.push(init!)
        return Response.json([])
      }) as typeof fetch,
    })
    await createSpaceManagerClient(client, acme).request('manager.contentTypes')
    await createSpaceManagerClient(client).request('manager.contentTypes', undefined, {
      headers: [
        ['x-rakun-tenant', beta],
        ['x-extra', 'yes'],
      ],
    })
    expect(new Headers(calls[0].headers).get('x-rakun-tenant')).toBe(acme)
    expect(new Headers(calls[0].headers).get('x-project')).toBe('fixture')
    expect(new Headers(calls[1].headers).has('x-rakun-tenant')).toBe(false)
    expect(new Headers(calls[1].headers).get('x-extra')).toBe('yes')
  })

  test('binds HTTP defaults and plugin requests while allowing explicit Personal overrides', async () => {
    const calls: RequestInit[] = []
    const client = createHttpManagerClient({
      baseUrl: 'https://cms.example.test/api', tenantId: acme,
      fetch: (async (_url, init) => { calls.push(init!); return Response.json([]) }) as typeof fetch,
    })
    await client.requestOperation!('plugin.save', {}, { method: 'post', path: '/plugin' })
    await client.request('manager.contentTypes', undefined, { tenantId: null })
    expect(client.scope).toBe(acme)
    expect(new Headers(calls[0].headers).get('x-rakun-tenant')).toBe(acme)
    expect(new Headers(calls[0].headers).get('Content-Type')).toContain('application/json')
    expect(new Headers(calls[1].headers).has('x-rakun-tenant')).toBe(false)
  })

  test('keeps concurrent typed and plugin operations bound to their original immutable context', async () => {
    const calls: Array<{ name: string; options: any }> = []
    const client = createManagerClient(
      (async (name, _input, options) => {
        calls.push({ name, options })
        return []
      }) as any,
      async (name, _input, _meta, options) => {
        calls.push({ name, options })
        return null
      }
    )
    const personal = createSpaceManagerClient(client)
    const organization = createSpaceManagerClient(client, acme)
    await Promise.all([
      personal.request('manager.contentTypes'),
      organization.request('manager.contentTypes', undefined, { tenantId: beta }),
      organization.requestOperation!('plugin.list', {}, { method: 'get', path: '/plugin' }),
    ])
    expect(calls.map((call) => call.options.tenantId)).toEqual([null, acme, acme])
    expect(new Headers(calls[2].options.headers).get('x-rakun-tenant')).toBe(acme)
  })

  test('partitions identical query inputs by space and supports aborting retired clients', async () => {
    const client = createManagerClient((async () => []) as any)
    const first = createManagerQueryOptions(
      createSpaceManagerClient(client, acme),
      'manager.contentTypes',
      undefined
    )
    const second = createManagerQueryOptions(
      createSpaceManagerClient(client, beta),
      'manager.contentTypes',
      undefined
    )
    expect(first.queryKey).not.toEqual(second.queryKey)
    expect(first.queryKey.slice(0, 3)).toEqual(second.queryKey.slice(0, 3))
    const controller = new AbortController()
    const cancelled = createSpaceManagerClient(client, acme, controller.signal)
    controller.abort()
    await expect(cancelled.request('manager.contentTypes')).rejects.toBeDefined()
  })
})

describe('manager ownership within a space', () => {
  test('recognizes tenant ownership only within that organization', () => {
    const document = { owner: { type: 'tenant', id: acme }, tenantId: acme }
    expect(isManagerOwner(document, userId, acme)).toBe(true)
    expect(isManagerOwner(document, userId, beta)).toBe(false)
    expect(isManagerOwner(document, userId)).toBe(false)
    expect(isManagerOwner({ ...document, owner: { type: 'tenant', id: beta } }, userId, acme)).toBe(
      false
    )
  })
  test('keeps personal and organization user ownership separate from authorship', () => {
    const document = { owner: { type: 'user', id: userId }, createdBy: 'another-user' }
    expect(isManagerOwner(document, userId)).toBe(true)
    expect(isManagerOwner(document, userId, acme)).toBe(false)
    expect(isManagerOwner({ ...document, tenantId: acme }, userId, acme)).toBe(true)
    expect(isManagerOwner(document, 'another-user')).toBe(false)
  })
})

test('account refreshes cannot replace local authority with the global administrator role', () => {
  const localUser = {
    _id: userId,
    role: { name: 'space', permissions: ['content.Article.own'] },
  } as any
  const store = createSessionStoreWithContentTypes(localUser, [], acme)
  store.getState().setUser({ ...localUser, role: { name: 'admin', permissions: [] } })
  expect(store.getState().hasPermissions(['content.Article.own'])).toBe(true)
  expect(store.getState().hasPermissions(['content.Article.deleteAny'])).toBe(false)
})
