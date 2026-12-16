import { createHmac, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'

import type {
  MediaAccess,
  MediaServiceConfig,
  PublicMediaObject,
  StorageAdapter,
} from '@rakun-kit/core'

export type LocalMediaServiceConfig = {
  rootDir: string
  baseUrl: string
  tokenSecret: string
  publicBaseUrl?: string
  defaultAccess?: MediaAccess
  getExpiresInSeconds?: number
}

const CONFIG_KEY = '__rakunBunLocalMediaConfig'
type LocalConfig = MediaServiceConfig & { [CONFIG_KEY]?: LocalMediaServiceConfig }
type GetToken = { key: string; exp: number }

const httpError = (status: number): Error & { status: number } =>
  Object.assign(new Error('Local media request failed'), { status })

class LocalAdapter implements StorageAdapter {
  private readonly root: string
  private readonly baseUrl: string

  constructor(private readonly config: LocalMediaServiceConfig) {
    if (!config.tokenSecret) throw new Error('Local media requires a tokenSecret')
    this.root = resolve(config.rootDir)
    this.baseUrl = config.baseUrl.replace(/\/+$/, '')
  }

  private objectPath(key: string): string {
    if (
      !key ||
      /[\\\u0000:]/.test(key) ||
      key.split('/').some((part) => !part || part === '.' || part === '..') ||
      (!key.startsWith('public/') && !key.startsWith('private/'))
    )
      throw httpError(404)
    const path = resolve(this.root, key)
    if (!path.startsWith(`${this.root}${sep}`)) throw httpError(404)
    return path
  }

  private sign(value: string): string {
    return createHmac('sha256', this.config.tokenSecret).update(value).digest('base64url')
  }

  async createPresignedPut(input: Parameters<StorageAdapter['createPresignedPut']>[0]) {
    this.objectPath(input.key)
    // Rakun authorizes and processes binary uploads through its existing API endpoint.
    return {
      key: input.key,
      url: `${this.baseUrl}/media/upload`,
      headers: { 'Content-Type': input.mime },
    }
  }

  async putObject(input: Parameters<StorageAdapter['putObject']>[0]) {
    const path = this.objectPath(input.key)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, input.content)
    await writeFile(`${path}.meta.json`, JSON.stringify({ mime: input.mime }))
  }

  async readObject(input: { key: string; access: MediaAccess }) {
    return await readFile(this.objectPath(input.key))
  }

  async headObject(input: Parameters<StorageAdapter['headObject']>[0]) {
    const path = this.objectPath(input.key)
    const info = await stat(path)
    if (!info.isFile()) throw httpError(404)
    let mime = Bun.file(path).type || 'application/octet-stream'
    try {
      const meta = JSON.parse(await readFile(`${path}.meta.json`, 'utf8')) as { mime?: string }
      if (typeof meta.mime === 'string') mime = meta.mime
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    return {
      size: info.size,
      mime,
      etag: `"${info.size.toString(16)}-${info.mtimeMs.toString(16)}"`,
    }
  }

  async createPresignedGet(input: Parameters<StorageAdapter['createPresignedGet']>[0]) {
    this.objectPath(input.key)
    if (!Number.isFinite(input.expiresInSeconds)) throw httpError(400)
    const exp = Math.floor(Date.now() / 1000) + Math.floor(input.expiresInSeconds)
    const payload = Buffer.from(JSON.stringify({ key: input.key, exp })).toString('base64url')
    return {
      url: `${this.baseUrl}/media/local/private/${payload}.${this.sign(payload)}`,
      expiresAt: new Date(exp * 1000),
    }
  }

  async deleteObject(input: Parameters<StorageAdapter['deleteObject']>[0]) {
    const path = this.objectPath(input.key)
    await rm(path, { force: true })
    await rm(`${path}.meta.json`, { force: true })
  }

  publicUrl(input: Parameters<StorageAdapter['publicUrl']>[0]) {
    if (input.access !== 'public' || !input.key.startsWith('public/')) return null
    this.objectPath(input.key)
    const base = (this.config.publicBaseUrl ?? this.baseUrl).replace(/\/+$/, '')
    // The Bun framework's generic public-media handler adds the public/ prefix.
    const key = input.key.slice('public/'.length).split('/').map(encodeURIComponent).join('/')
    return `${base}/media/${key}`
  }

  async getPublicObject(input: Parameters<NonNullable<StorageAdapter['getPublicObject']>>[0]) {
    if (!input.key.startsWith('public/')) throw httpError(404)
    try {
      return await this.readHttpObject(input.key, input.method, input.range)
    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code === 'ENOENT' ||
        (error as { status?: number }).status === 404
      ) {
        throw Object.assign(new Error('Media object not found'), { name: 'NotFound' })
      }
      throw error
    }
  }

  private async readHttpObject(
    key: string,
    method: 'GET' | 'HEAD',
    range?: string
  ): Promise<PublicMediaObject> {
    const path = this.objectPath(key)
    const head = await this.headObject({
      key,
      access: key.startsWith('public/') ? 'public' : 'private',
    })
    let start = 0
    let end = head.size - 1
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range)
      const invalid = () => ({
        status: 416,
        contentRange: `bytes */${head.size}`,
        contentLength: 0,
      })
      if (!match || (!match[1] && !match[2]) || head.size === 0) return invalid()
      if (!match[1]) {
        const suffix = Number(match[2])
        if (!Number.isSafeInteger(suffix) || suffix <= 0) return invalid()
        start = Math.max(0, head.size - suffix)
      } else {
        start = Number(match[1])
        if (match[2]) end = Math.min(Number(match[2]), end)
      }
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start > end ||
        start >= head.size
      )
        return invalid()
    }
    return {
      acceptRanges: 'bytes',
      body:
        method === 'HEAD'
          ? undefined
          : Bun.file(path)
              .slice(start, end + 1)
              .stream(),
      contentLength: Math.max(0, end - start + 1),
      contentRange: range ? `bytes ${start}-${end}/${head.size}` : undefined,
      contentType: head.mime,
      etag: head.etag,
      status: range ? 206 : 200,
    }
  }

  async readPrivate(request: Request, token: string): Promise<Response> {
    const [payload, signature, extra] = token.split('.')
    if (!payload || !signature || extra !== undefined) throw httpError(403)
    const expected = Buffer.from(this.sign(payload))
    const received = Buffer.from(signature)
    if (expected.length !== received.length || !timingSafeEqual(expected, received))
      throw httpError(403)
    let data: GetToken
    try {
      data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as GetToken
    } catch {
      throw httpError(403)
    }
    if (
      typeof data?.key !== 'string' ||
      !Number.isSafeInteger(data.exp) ||
      data.exp <= Math.floor(Date.now() / 1000)
    )
      throw httpError(403)
    const object = await this.readHttpObject(
      data.key,
      request.method as 'GET' | 'HEAD',
      request.headers.get('Range') ?? undefined
    )
    const headers = new Headers({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Length': String(object.contentLength),
      'Accept-Ranges': 'bytes',
    })
    if (object.contentType) headers.set('Content-Type', object.contentType)
    if (object.contentRange) headers.set('Content-Range', object.contentRange)
    if (object.etag) headers.set('ETag', object.etag)
    return new Response(object.body ?? null, { status: object.status, headers })
  }
}

export const createLocalMediaServiceConfig = (
  config: LocalMediaServiceConfig
): MediaServiceConfig => {
  const media: LocalConfig = {
    adapter: new LocalAdapter(config),
    defaultAccess: config.defaultAccess,
    defaultGetExpiresInSeconds: config.getExpiresInSeconds,
    uploadUrl: `${config.baseUrl.replace(/\/+$/, '')}/media/upload`,
  }
  Object.defineProperty(media, CONFIG_KEY, { value: config })
  return media
}

export const handleLocalMediaRequest = async (
  request: Request,
  segments: string[],
  media: MediaServiceConfig | undefined
): Promise<Response | null> => {
  const config = (media as LocalConfig | undefined)?.[CONFIG_KEY]
  if (!config || segments[0] !== 'media' || segments[1] !== 'local' || segments[2] !== 'private')
    return null
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
  if (segments.length !== 4) return new Response(null, { status: 404 })
  try {
    return await new LocalAdapter(config).readPrivate(request, segments[3]!)
  } catch (error) {
    const status =
      (error as { status?: number }).status ??
      ((error as NodeJS.ErrnoException).code === 'ENOENT' ? 404 : 500)
    return new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } })
  }
}
