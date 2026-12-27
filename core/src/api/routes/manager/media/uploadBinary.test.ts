import { Readable } from 'node:stream'
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import * as context from '../../../context'
import { AppError } from '../../../../lib/errors'
import { createLogger } from '../../../../lib/Logger'
import { createMediaService, resetMediaService } from '../../../../media'
import {
  createEventLogService,
  resetEventLogService,
  type EventLogWrite,
} from '../../../../eventLog'
import { registerInternalContentType } from '../../../../lib/Registry'
import { Media } from '../../../../internal-content-types'
import { createMediaUploadToken } from '../../../utils/mediaUploadToken'
import {
  handleMediaBinaryUpload,
  isMissingStorageObjectError,
  type MediaBinaryUploadRequest,
  type MediaBinaryUploadResponse,
} from './uploadBinary'

test('only treats missing storage objects as available upload keys', () => {
  expect(
    isMissingStorageObjectError({ name: 'UnknownError', $metadata: { httpStatusCode: 404 } })
  ).toBe(true)
  expect(isMissingStorageObjectError({ name: 'NoSuchKey' })).toBe(true)
  expect(
    isMissingStorageObjectError({ name: 'UnknownError', $metadata: { httpStatusCode: 503 } })
  ).toBe(false)
  expect(isMissingStorageObjectError({ code: 'ENOENT' })).toBe(true)
  expect(isMissingStorageObjectError({ code: 'EACCES' })).toBe(false)
  expect(isMissingStorageObjectError(new Error('Network unavailable'))).toBe(false)
})

describe('binary upload authorization and bounded consumption', () => {
  const user = {
    _id: 'upload-user',
    _type: 'ManagerUser' as const,
    user: 'test',
    email: 'test@example.test',
    twoFactorEnabled: false,
    role: {
      _id: 'role',
      _type: 'ManagerRole' as const,
      name: 'Uploader',
      permissions: ['content.Media.own'],
    },
  }
  let events: EventLogWrite[]
  let stored: Uint8Array[]
  let contextSpy: ReturnType<typeof spyOn<typeof context, 'createRequestContext'>>

  beforeEach(() => {
    events = []
    stored = []
    createLogger({ level: 'fatal' })
    registerInternalContentType(Media)
    contextSpy = spyOn(context, 'createRequestContext').mockImplementation(async (input) => {
      input.res.cookie?.('refreshed-session', 'cookie value', { httpOnly: true })
      return { user, getUser: () => user, res: input.res, req: { headers: input.headers } }
    })
    createEventLogService({
      adapter: {
        append: async (event) => {
          events.push(event)
          return { id: String(events.length), ...event }
        },
        query: async () => ({ items: [] }),
      },
    })
    createMediaService({
      adapter: {
        createPresignedPut: async ({ key }) => ({ key, url: '/upload' }),
        createPresignedGet: async () => ({ url: '/media', expiresAt: new Date() }),
        publicUrl: () => null,
        headObject: async () => {
          throw Object.assign(new Error('missing'), { name: 'NotFound' })
        },
        putObject: async ({ content }) => {
          stored.push(content)
        },
        deleteObject: async () => {},
      },
    })
  })

  afterEach(() => {
    contextSpy.mockRestore()
    resetMediaService()
    resetEventLogService()
  })

  const headers = (overrides: Record<string, string> = {}): Record<string, string> => ({
    'x-cms-upload-key': 'public/example.txt',
    'x-cms-upload-access': 'public',
    'x-cms-upload-file-name': 'example.txt',
    'x-cms-upload-mime': 'text/plain',
    'x-cms-upload-token': createMediaUploadToken({
      key: 'public/example.txt',
      access: 'public',
      mime: 'text/plain',
      size: 2,
      userId: user._id,
    }),
    ...overrides,
  })

  const upload = async (req: MediaBinaryUploadRequest) => {
    let body = ''
    const cookies: string[] = []
    const res: MediaBinaryUploadResponse = {
      statusCode: 200,
      setHeader() {},
      cookie(name, value) {
        cookies.push(`${name}=${value}`)
      },
      end(chunk) {
        body = String(chunk)
      },
    }
    await handleMediaBinaryUpload(req, res)
    return { status: res.statusCode, body: JSON.parse(body), cookies }
  }

  const source = (chunks: number[][] = [[1, 2]]) => {
    let reads = 0
    let cancelled = false
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          reads++
          const chunk = chunks.shift()
          if (chunk) controller.enqueue(new Uint8Array(chunk))
          else controller.close()
        },
        cancel() {
          cancelled = true
        },
      },
      { highWaterMark: 0 }
    )
    return {
      body,
      get reads() {
        return reads
      },
      get cancelled() {
        return cancelled
      },
    }
  }

  for (const rejection of ['session', 'token', 'metadata', 'permission', 'avatar'] as const) {
    test(`rejects invalid ${rejection} without reading the Fetch body`, async () => {
      const stream = source()
      const values = headers()
      if (rejection === 'session')
        contextSpy.mockResolvedValue({
          getUser: () => {
            throw new AppError('AUTH_REQUIRED', undefined)
          },
        })
      if (rejection === 'token') values['x-cms-upload-token'] = 'invalid'
      if (rejection === 'metadata') values['x-cms-upload-key'] = 'public/other.txt'
      if (rejection === 'permission')
        contextSpy.mockResolvedValue({
          getUser: () => ({ ...user, role: { ...user.role, permissions: [] } }),
        })
      if (rejection === 'avatar') {
        values['x-cms-upload-purpose'] = 'profileAvatar'
        values['x-cms-upload-token'] = createMediaUploadToken({
          key: 'public/example.txt',
          access: 'public',
          mime: 'text/plain',
          size: 2,
          userId: user._id,
          purpose: 'profileAvatar',
        })
      }
      const result = await upload({ headers: values, body: stream.body })
      expect(result.status).toBe(rejection === 'session' ? 401 : rejection === 'avatar' ? 400 : 403)
      expect(stream.reads).toBe(0)
      expect(stream.cancelled).toBe(true)
      expect(stored).toHaveLength(0)
      expect(events).toHaveLength(1)
      expect(events[0]?.type).toBe('api.operation.failed')
      expect(JSON.stringify(events)).not.toContain(values['x-cms-upload-token'])
    })
  }

  test('cancels the Fetch source at the signed limit and persists a single 413', async () => {
    const stream = source([[1], [2, 3], [4]])
    expect((await upload({ headers: headers(), body: stream.body })).status).toBe(413)
    expect(stream.reads).toBe(2)
    expect(stream.cancelled).toBe(true)
    expect(stored).toHaveLength(0)
    expect(events).toHaveLength(1)
    expect(events[0]?.data).toMatchObject({ statusCode: 413 })
  })

  test('handles abort while a read is pending and releases the reader', async () => {
    const abort = new AbortController()
    let cancelled = false
    const body = new ReadableStream<Uint8Array>(
      {
        pull() {
          abort.abort()
        },
        cancel() {
          cancelled = true
        },
      },
      { highWaterMark: 0 }
    )
    const result = await upload({ headers: headers(), body, signal: abort.signal })
    expect(result.status).toBe(400)
    expect(cancelled).toBe(true)
    expect(body.locked).toBe(false)
    expect(stored).toHaveLength(0)
  })

  test('rejects empty and truncated bodies without storing objects', async () => {
    for (const chunks of [[], [[1]]]) {
      expect((await upload({ headers: headers(), body: source(chunks).body })).status).toBe(400)
    }
    expect(stored).toHaveLength(0)
    expect(events).toHaveLength(2)
  })

  for (const transport of ['Fetch', 'Node'] as const) {
    test(`stores a valid ${transport} upload and preserves response, cookies and audit`, async () => {
      const req =
        transport === 'Fetch'
          ? { headers: headers(), body: source().body }
          : Object.assign(Readable.from([Buffer.from([1]), Buffer.from([2])]), {
              headers: headers(),
            })
      const result = await upload(req)
      expect(result.status).toBe(200)
      expect(result.body).toMatchObject({ key: 'public/example.txt', mime: 'text/plain', size: 2 })
      expect(result.cookies).toEqual(['refreshed-session=cookie value'])
      expect(stored).toEqual([Buffer.from([1, 2])])
      expect(events.map((event) => event.type)).toEqual(['manager.media.uploadBinary.succeeded'])
    })
  }

  test('reads Express Node streams even when middleware added an undefined body property', async () => {
    const req = Object.assign(Readable.from([Buffer.from([1, 2])]), {
      headers: headers(), body: undefined,
    })
    const result = await upload(req)
    expect(result.status).toBe(200)
    expect(stored).toHaveLength(1)
    expect([...stored[0]!]).toEqual([1, 2])
    expect(events.filter((event) => event.type === 'manager.media.uploadBinary.succeeded')).toHaveLength(1)
  })

  test('pauses oversized Node uploads, removes listeners and preserves the response socket', async () => {
    const req = Object.assign(
      new Readable({
        read() {
          this.push(Buffer.from([1, 2, 3]))
        },
      }),
      { headers: headers() }
    )
    const result = await upload(req)
    expect(result.status).toBe(413)
    expect(req.isPaused()).toBe(true)
    expect(req.destroyed).toBe(false)
    for (const event of ['data', 'end', 'error', 'close', 'aborted'])
      expect(req.listenerCount(event)).toBe(0)
    req.destroy()
  })
})
