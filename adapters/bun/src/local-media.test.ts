import { createHmac } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'

import { afterEach, expect, test } from 'bun:test'
import { createMediaService, handlePublicMediaRequest, resetMediaService } from '@rakun-kit/core'

import { createLocalMediaServiceConfig, handleLocalMediaRequest } from './local-media'

const directories: string[] = []
const tokenSecret = 'bun-local-media-test-secret'
afterEach(async () => {
  resetMediaService()
  for (const root of directories.splice(0)) await rm(root, { recursive: true, force: true })
})

const setup = async () => {
  const rootDir = await mkdtemp(resolve(import.meta.dir, '..', '.tmp-rakun-media-'))
  directories.push(rootDir)
  const config = createLocalMediaServiceConfig({ rootDir, baseUrl: '/custom-api', tokenSecret })
  const service = createMediaService(config)
  return { config, service, adapter: config.adapter, rootDir }
}

test('reads public and private sources directly with relative browser URLs', async () => {
  const { service, adapter } = await setup()
  for (const access of ['public', 'private'] as const) {
    const key = `${access}/source.txt`
    await adapter.putObject({
      key,
      access,
      mime: 'text/plain',
      content: new TextEncoder().encode('hello'),
    })
    expect((await service.getMediaUrl({ key, access })).url.startsWith('/custom-api/')).toBe(true)
    expect(new TextDecoder().decode(await service.readMedia({ key, access }))).toBe('hello')
    await adapter.deleteObject({ key, access })
    await expect(service.readMedia({ key, access })).rejects.toMatchObject({
      _tag: 'MediaErrorNotFound',
    })
  }
  await expect(adapter.readObject!({ key: '../outside', access: 'private' })).rejects.toThrow()
})

test('stores media, retains metadata, and serves the URL returned by the service', async () => {
  const { service, adapter } = await setup()
  const upload = await service.prepareUpload({
    fileName: 'example.txt',
    mime: 'text/plain',
    size: 5,
    access: 'public',
  })
  expect(upload.url).toBe('/custom-api/media/upload')
  await adapter.putObject({
    key: upload.key,
    access: 'public',
    mime: 'text/plain',
    content: new TextEncoder().encode('hello'),
  })
  const finalized = await service.finalizeUpload({ key: upload.key, access: 'public' })
  expect(finalized.size).toBe(5)
  expect(finalized.mime).toBe('text/plain')
  const url = await service.getMediaUrl({ key: upload.key, access: 'public' })
  const response = await handlePublicMediaRequest({
    request: new Request(`http://localhost${url.url}`),
    pathSegments: new URL(url.url, 'http://localhost').pathname.split('/').slice(3),
  })
  expect(response?.status).toBe(200)
  expect(await response?.text()).toBe('hello')
  expect(response?.headers.get('Content-Type')).toBe('text/plain')
  const etag = response?.headers.get('ETag')
  expect(etag).toBeTruthy()
  const cached = await handlePublicMediaRequest({
    request: new Request(`http://localhost${url.url}`, { headers: { 'If-None-Match': etag! } }),
    pathSegments: upload.key.split('/').slice(1),
  })
  expect(cached?.status).toBe(304)
  await adapter.deleteObject({ key: upload.key, access: 'public' })
  const missing = await handlePublicMediaRequest({
    request: new Request(`http://localhost${url.url}`),
    pathSegments: upload.key.split('/').slice(1),
  })
  expect(missing?.status).toBe(404)
})

test('serves byte ranges, suffixes, HEAD and empty files without exposing private keys', async () => {
  const { adapter } = await setup()
  const key = 'public/demo.txt'
  await adapter.putObject({
    key,
    access: 'public',
    mime: 'text/plain',
    content: new TextEncoder().encode('hello'),
  })
  for (const [range, text, contentRange] of [
    ['bytes=1-3', 'ell', 'bytes 1-3/5'],
    ['bytes=-2', 'lo', 'bytes 3-4/5'],
    ['bytes=3-', 'lo', 'bytes 3-4/5'],
  ]) {
    const response = await handlePublicMediaRequest({
      request: new Request('http://localhost/custom-api/media/demo.txt', {
        headers: { Range: range! },
      }),
      pathSegments: ['demo.txt'],
    })
    expect(response?.status).toBe(206)
    expect(await response?.text()).toBe(text!)
    expect(response?.headers.get('Content-Range')).toBe(contentRange!)
  }
  const invalid = await handlePublicMediaRequest({
    request: new Request('http://localhost/custom-api/media/demo.txt', {
      headers: { Range: 'bytes=100-200' },
    }),
    pathSegments: ['demo.txt'],
  })
  expect(invalid?.status).toBe(416)
  const head = await adapter.getPublicObject!({ key, method: 'HEAD' })
  expect(head.body).toBeUndefined()
  expect(head.contentLength).toBe(5)
  await adapter.putObject({
    key: 'public/empty.txt',
    access: 'public',
    mime: 'text/plain',
    content: new Uint8Array(),
  })
  const empty = await adapter.getPublicObject!({ key: 'public/empty.txt', method: 'GET' })
  expect(await new Response(empty.body).text()).toBe('')
  expect(adapter.publicUrl({ key: 'private/demo.txt', access: 'private' })).toBeNull()
  await expect(
    adapter.getPublicObject!({ key: 'private/demo.txt', method: 'GET' })
  ).rejects.toThrow()
})

test('reads private media only with a valid unexpired signature, including HEAD and ranges', async () => {
  const { config, adapter, service } = await setup()
  const key = 'private/secret.txt'
  await adapter.putObject({
    key,
    access: 'private',
    mime: 'text/plain',
    content: new TextEncoder().encode('secret'),
  })
  const signed = await service.getMediaUrl({ key, access: 'private' })
  const segments = new URL(signed.url, 'http://localhost').pathname.split('/').slice(2)
  const response = await handleLocalMediaRequest(
    new Request(`http://localhost${signed.url}`),
    segments,
    config
  )
  expect(response?.status).toBe(200)
  expect(response?.headers.get('Cache-Control')).toBe('private, no-store')
  expect(await response?.text()).toBe('secret')
  const head = await handleLocalMediaRequest(
    new Request(`http://localhost${signed.url}`, { method: 'HEAD' }),
    segments,
    config
  )
  expect(await head?.text()).toBe('')
  expect(head?.headers.get('Content-Length')).toBe('6')
  const range = await handleLocalMediaRequest(
    new Request(`http://localhost${signed.url}`, { headers: { Range: 'bytes=0-2' } }),
    segments,
    config
  )
  expect(range?.status).toBe(206)
  expect(await range?.text()).toBe('sec')
  const invalid = await handleLocalMediaRequest(
    new Request('http://localhost'),
    [...segments.slice(0, 3), `${segments[3]}x`],
    config
  )
  expect(invalid?.status).toBe(403)
  const expired = await adapter.createPresignedGet({ key, access: 'private', expiresInSeconds: -1 })
  expect(
    (
      await handleLocalMediaRequest(
        new Request('http://localhost'),
        new URL(expired.url, 'http://localhost').pathname.split('/').slice(2),
        config
      )
    )?.status
  ).toBe(403)
  expect(
    (
      await handleLocalMediaRequest(
        new Request('http://localhost', { method: 'POST' }),
        segments,
        config
      )
    )?.status
  ).toBe(405)
})

test('rejects filesystem traversal even when a private token is correctly signed', async () => {
  const { config, adapter } = await setup()
  for (const key of [
    'public/../outside.txt',
    'public/..\\outside.txt',
    '/public/file.txt',
    'public/C:/outside.txt',
    'public/a//b',
    'public/a\u0000.txt',
  ]) {
    await expect(
      adapter.putObject({ key, access: 'public', mime: 'text/plain', content: new Uint8Array() })
    ).rejects.toThrow()
  }
  const payload = Buffer.from(
    JSON.stringify({ key: 'private/../../outside.txt', exp: Math.floor(Date.now() / 1000) + 60 })
  ).toString('base64url')
  const signature = createHmac('sha256', tokenSecret).update(payload).digest('base64url')
  const response = await handleLocalMediaRequest(
    new Request('http://localhost'),
    ['media', 'local', 'private', `${payload}.${signature}`],
    config
  )
  expect(response?.status).toBe(404)
})

test('Bun routes serve local media and persist safe read failures', async () => {
  const { rootDir } = await setup()
  const root = resolve(rootDir, 'app')
  // Isolate core's bootstrap and event-log singletons from the other framework tests.
  const script = `
    import { mkdir } from 'node:fs/promises'
    import assert from 'node:assert/strict'
    import { rakunBootstrap, createMediaService, createEventLogService } from '@rakun-kit/core'
    import { createLocalMediaServiceConfig } from './src/local-media.ts'
    import { createRakunBun } from './src/server.ts'
    const root = ${JSON.stringify(root)}
    await mkdir(root + '/src/modules', { recursive: true })
    const media = createLocalMediaServiceConfig({ rootDir: root + '/media', baseUrl: '/api', tokenSecret: 'test-secret' })
    rakunBootstrap({ media, contentTypes: [], literals: {} })
    createMediaService(media)
    const events = []
    createEventLogService({ adapter: {
      async append(event) { const result = { ...event, id: String(events.length) }; events.push(result); return result },
      async query() { return { items: [] } },
    } })
    const app = createRakunBun({ rootDir: root, manager: false, web: { getPage: () => ({}), getStaticPaths: () => ({ items: [] }) } })
    try {
      for (const access of ['public', 'private']) await media.adapter.putObject({ key: access + '/hello.txt', access, mime: 'text/plain', content: new TextEncoder().encode('hello') })
      const publicRead = await app.fetch(new Request('http://localhost/api/media/hello.txt'))
      assert.equal(publicRead.status, 200); assert.equal(await publicRead.text(), 'hello')
      const signed = await media.adapter.createPresignedGet({ key: 'private/hello.txt', access: 'private', expiresInSeconds: 30 })
      const privateRead = await app.fetch(new Request('http://localhost' + signed.url))
      assert.equal(privateRead.status, 200); assert.equal(await privateRead.text(), 'hello'); assert.equal(events.length, 0)
      assert.equal((await app.fetch(new Request('http://localhost' + signed.url + 'x'))).status, 403)
      assert.equal((await app.fetch(new Request('http://localhost/api/media/missing.txt'))).status, 404)
      assert.equal(events.length, 2)
      assert(events.every(event => event.type === 'api.operation.failed' && event.data.operation === 'media.read'))
      assert(!JSON.stringify(events).includes(signed.url.split('/').at(-1)))
      assert(!JSON.stringify(events).includes(root))
    } finally { await app.stop() }
    process.exit(0)
  `
  const child = Bun.spawn([process.execPath, '--eval', script], {
    cwd: resolve(import.meta.dir, '..'),
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()])
  expect(stderr).toBe('')
  expect(code).toBe(0)
}, 15_000)
