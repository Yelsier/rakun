import { existsSync, mkdirSync, watch, type FSWatcher } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, relative, resolve, sep } from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import { heapStats, memoryUsage as getJscMemoryUsage } from 'bun:jsc'

import {
  ensureRakunBootstrap,
  ensureRakunInitialized,
  getRakunWebPage,
  getRakunWebPreviewPage,
  getRakunWebStaticPaths,
  getPlatform,
  getRakunBootstrapOptions,
  getRakunRuntimeDiagnostics,
  handlePublicMediaRequest,
  isRealtimeEndpointRequest,
  recordApiError,
  runWithRakunRequestTrace,
  shutdownRakun,
  type RakunBootstrapOptions,
} from '@rakun-kit/core'
import type { PageInput } from '@rakun-kit/core/contracts'

import { handleLocalMediaRequest } from './local-media'
import { createRakunApiHandler } from './api'
import { buildRakunCode, describeBuild, writeRakunManifests } from './build'
import { RakunRouteCache } from './cache'
import { normalizeRakunPath, resolveRakunConfig } from './config'
import { jsonResponse } from './http'
import { BoundedMemoryCache } from './memory-cache'
import { getManagerDistDirectory } from './manager-build'
import { MANAGER_BUILD_PENDING_FILE } from './manager-build-state'
import { hasUseClientDirective } from './modules'
import { createBunPlatform } from './platform'
import { renderRakunRoute } from './render'
import type {
  RakunBuildManifest,
  RakunBunBuildResult,
  RakunBunConfig,
  RakunBunDocumentImport,
  RakunBunMemoryDiagnostics,
  RakunBunWebSource,
  RakunServerModuleRegistry,
  RenderedRoute,
  ResolvedRakunBunConfig,
} from './types'

type BunWebSocketData = { kind: 'dev' }

const MEMORY_DIAGNOSTICS_INTERVAL_ENV = 'RAKUN_MEMORY_DIAGNOSTICS_INTERVAL_MS'
const MEMORY_DIAGNOSTICS_FORMAT_ENV = 'RAKUN_MEMORY_DIAGNOSTICS_FORMAT'

type MemoryDiagnosticsFormat = 'human' | 'json'

const getMemoryDiagnosticsInterval = (): number => {
  const raw = process.env[MEMORY_DIAGNOSTICS_INTERVAL_ENV]?.trim()
  if (!raw || raw === '0') return 0
  const interval = Number(raw)
  if (Number.isSafeInteger(interval) && interval >= 1_000) return interval
  console.warn(`${MEMORY_DIAGNOSTICS_INTERVAL_ENV} must be 0 or an integer of at least 1000.`)
  return 0
}

const toMiB = (bytes: number): number => Math.round((bytes / 1024 / 1024) * 100) / 100

const getMemoryDiagnosticsFormat = (): MemoryDiagnosticsFormat => {
  const format = process.env[MEMORY_DIAGNOSTICS_FORMAT_ENV]?.trim().toLowerCase()
  if (!format || format === 'human') return 'human'
  if (format === 'json') return 'json'
  console.warn(`${MEMORY_DIAGNOSTICS_FORMAT_ENV} must be "human" or "json".`)
  return 'human'
}

const formatDelta = (value: number): string => `${value >= 0 ? '+' : ''}${value.toFixed(2)}`

type RakunBunInternalOptions = {
  cwd?: string
  document?: RakunBunDocumentImport
  handleProcessSignals?: boolean
  onBuildProgress?: (message: string) => void
  registry?: RakunServerModuleRegistry
}

const normalizeRevalidationPath = (value: string | undefined): string => {
  const path = value?.trim() || '/_rakun/revalidate'
  return path.startsWith('/') ? path : `/${path}`
}

const secureTokenEquals = (left: string, right: string): boolean => {
  const leftBytes = Buffer.from(left)
  const rightBytes = Buffer.from(right)
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes)
}

const loadBuildManifest = async (outDir: string): Promise<RakunBuildManifest> =>
  JSON.parse(
    await readFile(resolve(outDir, 'manifests', 'build.json'), 'utf8')
  ) as RakunBuildManifest

const getPreviewToken = (config: ResolvedRakunBunConfig, input: PageInput): string | undefined => {
  const tokenParam =
    config.manager !== false && config.manager.preview !== false
      ? config.manager.preview.tokenParam
      : 'rakun_preview'
  return input.search ? (new URLSearchParams(input.search).get(tokenParam) ?? undefined) : undefined
}

const getWebSource = (config: ResolvedRakunBunConfig): RakunBunWebSource | undefined => {
  if (config.web === false) return undefined
  if (config.web) return config.web

  return {
    getPage: async (input) => {
      const token = getPreviewToken(config, input)
      return token
        ? await getRakunWebPreviewPage({ ...input, token })
        : await getRakunWebPage(input)
    },
    getStaticPaths: async () => await getRakunWebStaticPaths(),
  }
}

const withBunBootstrap = (
  bootstrap: RakunBootstrapOptions,
  config: ResolvedRakunBunConfig,
  origin: string,
  memoryProfiler?: RakunBootstrapOptions['memoryProfiler']
): RakunBootstrapOptions => ({
  ...bootstrap,
  memoryProfiler: bootstrap.memoryProfiler ?? memoryProfiler,
  platform: bootstrap.platform ?? createBunPlatform(),
  revalidate: config.revalidation
    ? {
        token: config.revalidation.token,
        url: `${origin}${normalizeRevalidationPath(config.revalidation.path)}`,
      }
    : bootstrap.revalidate,
})

const applyBootstrap = (
  config: ResolvedRakunBunConfig,
  origin: string,
  memoryProfiler?: RakunBootstrapOptions['memoryProfiler']
): void => {
  if (!config.bootstrap) return
  const options = typeof config.bootstrap === 'function' ? config.bootstrap() : config.bootstrap
  ensureRakunBootstrap(withBunBootstrap(options, config, origin, memoryProfiler))
}

const getRequestPageInput = (request: Request, path: string): PageInput => ({
  path,
  search: new URL(request.url).search || undefined,
  headers: Object.fromEntries(request.headers.entries()),
})

const getStatus = (route: RenderedRoute): number => {
  if (route.flight.redirect) return route.flight.redirect.status
  const notFound = route.flight.html.includes('data-rakun-not-found')
  return notFound ? 404 : 200
}

const acceptsGzip = (request: Request): boolean => {
  const encodings = new Map(
    (request.headers.get('Accept-Encoding') ?? '')
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean)
      .map((value) => {
        const [encoding, ...parameters] = value.split(';').map((part) => part.trim())
        const quality = parameters.find((parameter) => parameter.startsWith('q='))?.slice(2)
        return [encoding, quality === undefined ? 1 : Number(quality)] as const
      })
  )
  return (encodings.get('gzip') ?? encodings.get('*') ?? 0) > 0
}

const isCompressibleAsset = (file: Bun.BunFile): boolean =>
  file.size >= 1_024 &&
  /^(?:text\/|application\/(?:javascript|json|wasm|xml)|image\/svg\+xml)/.test(file.type)

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

const serveAsset = async (
  config: ResolvedRakunBunConfig,
  request: Request,
  compressedAssets: BoundedMemoryCache<string, ArrayBuffer>
): Promise<Response> => {
  const pathname = decodeURIComponent(new URL(request.url).pathname)
  const relative = pathname.replace(/^\/assets\/?/, '')
  const assetsRoot = resolve(config.outDir, 'assets')
  const path = resolve(assetsRoot, relative)
  if (path !== assetsRoot && !path.startsWith(`${assetsRoot}${sep}`)) {
    return new Response(null, { status: 404 })
  }
  const file = Bun.file(path)
  if (!(await file.exists())) return new Response(null, { status: 404 })
  const headers = new Headers({
    'Cache-Control': config.server.development ? 'no-store' : 'public, max-age=31536000, immutable',
    'Content-Type': file.type,
  })

  if (!config.server.development && isCompressibleAsset(file)) {
    headers.set('Vary', 'Accept-Encoding')
    if (acceptsGzip(request)) {
      let compressed = compressedAssets.get(path)
      if (!compressed) {
        compressed = toArrayBuffer(Bun.gzipSync(await file.bytes()))
        compressedAssets.set(path, compressed)
      }
      headers.set('Content-Encoding', 'gzip')
      return new Response(compressed, { headers })
    }
  }

  return new Response(file, {
    headers,
  })
}

const servePublicFile = async (
  config: ResolvedRakunBunConfig,
  request: Request,
  prebuilt: boolean
): Promise<Response | null> => {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null

  let pathname: string
  try {
    pathname = decodeURIComponent(new URL(request.url).pathname)
  } catch {
    return new Response(null, { status: 404 })
  }
  const relative = pathname.replace(/^\/+/, '')
  if (!relative) return null

  const publicRoot = resolve(prebuilt ? config.outDir : config.rootDir, 'public')
  const path = resolve(publicRoot, relative)
  if (path !== publicRoot && !path.startsWith(`${publicRoot}${sep}`)) {
    return new Response(null, { status: 404 })
  }

  const file = Bun.file(path)
  if (!(await file.exists())) return null

  return new Response(request.method === 'HEAD' ? null : file, {
    headers: {
      'Cache-Control': config.server.development ? 'no-store' : 'public, max-age=0',
      'Content-Type': file.type,
    },
  })
}

const managerHtml = (config: ResolvedRakunBunConfig, manifest: RakunBuildManifest): string => {
  const versioned = (asset: string): string =>
    manifest.managerVersion ? `${asset}?v=${manifest.managerVersion}` : asset
  const styles = manifest.managerAssets
    .filter((asset) => asset.endsWith('.css'))
    .map((asset) => `<link rel="stylesheet" href="${versioned(asset)}">`)
    .join('')
  const scripts = manifest.managerAssets
    .filter((asset) => asset.endsWith('.js'))
    .map((asset) => `<script type="module" src="${versioned(asset)}"></script>`)
    .join('')
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${styles}</head><body><div id="rakun-manager-root"></div>${scripts}</body></html>`
}

export class RakunBunApplication {
  readonly config: ResolvedRakunBunConfig
  private readonly web?: RakunBunWebSource
  private readonly api = createRakunApiHandler()
  private document?: RakunBunDocumentImport
  private registry: RakunServerModuleRegistry
  private manifest?: RakunBuildManifest
  private cache: RakunRouteCache
  private staticPaths = new Set<string>()
  private server?: Bun.Server<BunWebSocketData>
  private watchers: FSWatcher[] = []
  private developmentWatchTimer?: ReturnType<typeof setTimeout>
  private developmentRebuild?: Promise<void>
  private queuedDevelopmentRebuild = false
  private pendingDevelopmentFiles = new Set<string>()
  private pendingDevelopmentUnknown = false
  private prepared = false
  private bootstrapPrepared = false
  private readonly prebuilt: boolean
  private readonly compressedAssets: BoundedMemoryCache<string, ArrayBuffer>
  private readonly onBuildProgress?: (message: string) => void
  private stopping?: Promise<void>
  private readonly processSignalHandlers = new Map<NodeJS.Signals, () => void>()
  private memoryDiagnosticsTimer?: ReturnType<typeof setInterval>
  private memoryDiagnosticsFormat: MemoryDiagnosticsFormat = 'human'
  private previousMemoryDiagnostics?: RakunBunMemoryDiagnostics

  constructor(config: RakunBunConfig, internal: RakunBunInternalOptions = {}) {
    this.config = resolveRakunConfig(config, internal.cwd)
    this.web = getWebSource(this.config)
    this.document = internal.document
    this.onBuildProgress = internal.onBuildProgress
    this.registry = internal.registry ?? {}
    this.prebuilt = internal.registry !== undefined
    this.cache = new RakunRouteCache(
      resolve(this.config.outDir, 'routes'),
      async (path) => await this.renderPath(path),
      {
        idleTimeoutMs: this.config.cache.routeIdleTimeoutMs,
        maxBytes: this.config.cache.routeMaxBytes,
        maxEntries: this.config.cache.routeMaxEntries,
        maxGenerations: this.config.cache.routeMaxGenerations,
      }
    )
    this.compressedAssets = new BoundedMemoryCache({
      idleTimeoutMs: this.config.cache.assetIdleTimeoutMs,
      maxBytes: this.config.cache.assetMaxBytes,
      maxEntries: Number.MAX_SAFE_INTEGER,
      sizeOf: (value) => value.byteLength,
    })
    if (internal.handleProcessSignals) this.attachProcessSignalHandlers()
  }

  async build(options: { clean?: boolean } = {}): Promise<RakunBunBuildResult> {
    this.onBuildProgress?.('Initializing Rakun')
    const bootstrap = this.prepareBootstrap()
    this.onBuildProgress?.('Building server and browser bundles')
    const [code] = await Promise.all([buildRakunCode(this.config, options), bootstrap])
    this.document = code.document
    this.registry = code.registry
    this.manifest = code.manifest
    this.compressedAssets.clear()

    const routes: RenderedRoute[] = []
    if (!this.web || this.config.server.development) {
      this.staticPaths.clear()
    } else {
      await this.refreshStaticPaths()
      this.onBuildProgress?.(
        `Rendering ${this.staticPaths.size} static route${this.staticPaths.size === 1 ? '' : 's'}`
      )
      for (const path of this.staticPaths) routes.push(await this.cache.regenerate(path))
    }
    this.onBuildProgress?.('Writing build manifests')
    await writeRakunManifests(this.config.outDir, this.manifest, Array.from(this.staticPaths))
    this.prepared = true
    return describeBuild(this.config, this.manifest, routes)
  }

  async invalidatePath(path: string): Promise<void> {
    if (!this.web) throw new Error('Path invalidation requires Bun web rendering.')
    await this.prepare()
    const normalized = normalizeRakunPath(path)
    if (this.config.server.development) {
      this.cache.remove(normalized)
      return
    }
    await this.refreshStaticPaths()
    if (!this.staticPaths.has(normalized)) {
      this.cache.remove(normalized)
      return
    }
    await this.cache.regenerate(normalized)
  }

  getMemoryDiagnostics(): RakunBunMemoryDiagnostics {
    const processMemory = process.memoryUsage()
    const jsc = heapStats()
    const runtime = getJscMemoryUsage()
    return {
      core: getRakunRuntimeDiagnostics(),
      framework: {
        compressedAssets: this.compressedAssets.diagnostics,
        development: {
          pendingFiles: this.pendingDevelopmentFiles.size,
          rebuildActive: Boolean(this.developmentRebuild),
          watchers: this.watchers.length,
        },
        modules: Object.keys(this.registry).length,
        routes: this.cache.diagnostics,
        staticPaths: this.staticPaths.size,
      },
      jsc: {
        extraMemorySizeBytes: jsc.extraMemorySize,
        heapCapacityBytes: jsc.heapCapacity,
        heapSizeBytes: jsc.heapSize,
        objectCount: jsc.objectCount,
        protectedObjectCount: jsc.protectedObjectCount,
      },
      process: {
        arrayBuffersBytes: processMemory.arrayBuffers,
        externalBytes: processMemory.external,
        heapTotalBytes: processMemory.heapTotal,
        heapUsedBytes: processMemory.heapUsed,
        rssMinusJsHeapBytes: Math.max(0, processMemory.rss - jsc.heapSize),
        rssBytes: processMemory.rss,
      },
      runtime: {
        committedBytes: runtime.currentCommit,
        currentBytes: runtime.current,
        pageFaults: runtime.pageFaults,
        peakBytes: runtime.peak,
        peakCommittedBytes: runtime.peakCommit,
      },
      server: {
        pendingRequests: this.server?.pendingRequests ?? 0,
        pendingWebSockets: this.server?.pendingWebSockets ?? 0,
      },
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
    }
  }

  async fetch(request: Request): Promise<Response> {
    await this.prepare()
    const url = new URL(request.url)
    const pathname = normalizeRakunPath(url.pathname)

    return await runWithRakunRequestTrace(request.method, url.pathname, async () => {
      if (
        pathname === this.config.apiBasePath ||
        pathname.startsWith(`${this.config.apiBasePath}/`)
      ) {
        const segments = pathname.slice(this.config.apiBasePath.length).split('/').filter(Boolean)
        if (request.method === 'GET' && segments.join('/') === 'health') {
          return jsonResponse({ ok: true }, 200, { 'Cache-Control': 'no-store' })
        }
        const localMediaResponse = await handleLocalMediaRequest(
          request,
          segments,
          getRakunBootstrapOptions()?.media
        )
        if (localMediaResponse) {
          if (localMediaResponse.status >= 400)
            await recordApiError({
              name: 'media.read',
              error: new Error('Media request failed'),
              statusCode: localMediaResponse.status,
              boundary: true,
            })
          return localMediaResponse
        }
        if ((request.method === 'GET' || request.method === 'HEAD') && segments[0] === 'media') {
          const publicMediaResponse = await handlePublicMediaRequest({
            request,
            pathSegments: segments.slice(1),
          })
          if (publicMediaResponse) {
            if (publicMediaResponse.status >= 400)
              await recordApiError({
                name: 'media.read',
                error: new Error('Media request failed'),
                statusCode: publicMediaResponse.status,
                boundary: true,
              })
            return publicMediaResponse
          }
        }
        return await this.api(request, segments)
      }

      if (this.web && pathname === normalizeRevalidationPath(this.config.revalidation?.path)) {
        return await this.handleRevalidation(request)
      }
      if (pathname === '/assets' || pathname.startsWith('/assets/')) {
        return await serveAsset(this.config, request, this.compressedAssets)
      }
      if (this.web && (pathname === '/_rakun/rsc' || pathname.startsWith('/_rakun/rsc/'))) {
        const pagePath = normalizeRakunPath(url.pathname.slice('/_rakun/rsc'.length) || '/')
        return await this.handleFlight(request, pagePath)
      }
      if (
        this.config.manager &&
        (pathname === this.config.manager.basePath ||
          pathname.startsWith(`${this.config.manager.basePath}/`))
      ) {
        return new Response(managerHtml(this.config, this.getManifest()), {
          headers: {
            'Cache-Control': 'no-store',
            'Content-Type': 'text/html; charset=utf-8',
          },
        })
      }
      if (pathname === '/_rakun/dev') {
        return new Response(null, { status: 426 })
      }
      if (!this.web) return new Response(null, { status: 404 })
      const publicFile = await servePublicFile(this.config, request, this.prebuilt)
      if (publicFile) return publicFile
      return await this.handlePage(request, pathname)
    })
  }

  async serve(): Promise<Bun.Server<BunWebSocketData>> {
    await this.prepare()
    let server: Bun.Server<BunWebSocketData> | undefined
    const handleRequest = (request: Request): Response | Promise<Response> => {
      const metadata = getPlatform().realtime.metadata
      if (
        metadata.transport === 'sse' &&
        isRealtimeEndpointRequest({
          basePath: this.config.apiBasePath,
          endpoint: metadata.endpoint,
          method: request.method,
          requestUrl: request.url,
        })
      ) {
        server?.timeout(request, 0)
      }

      return this.fetch(request)
    }
    const routes = {
      [`${this.config.apiBasePath}/*`]: handleRequest,
      [`${this.config.apiBasePath}`]: handleRequest,
      '/_rakun/revalidate': handleRequest,
      '/_rakun/rsc/*': handleRequest,
      '/_rakun/dev': (request: Request) =>
        this.server?.upgrade(request, { data: { kind: 'dev' } })
          ? undefined
          : new Response(null, { status: 426 }),
      '/assets/*': handleRequest,
      '/*': handleRequest,
    }
    server = Bun.serve<BunWebSocketData>({
      development: this.config.server.development,
      hostname: this.config.server.hostname,
      port: this.config.server.port,
      routes,
      websocket: {
        open(socket) {
          socket.subscribe('rakun-dev')
        },
        message() {},
      },
    })
    this.server = server
    if (this.config.server.development) this.startWatcher()
    this.startMemoryDiagnostics()
    return this.server
  }

  async stop(): Promise<void> {
    if (this.stopping) return await this.stopping
    this.stopping = this.stopRuntime()
    try {
      await this.stopping
    } finally {
      this.stopping = undefined
    }
  }

  private attachProcessSignalHandlers(): void {
    if (this.processSignalHandlers.size > 0) return
    for (const signal of ['SIGTERM', 'SIGINT'] as const) {
      const handler = () => {
        void this.stop().finally(() => process.exit(0))
      }
      this.processSignalHandlers.set(signal, handler)
      process.once(signal, handler)
    }
  }

  private startMemoryDiagnostics(): void {
    this.stopMemoryDiagnostics()
    const interval = getMemoryDiagnosticsInterval()
    if (interval === 0) return
    this.memoryDiagnosticsFormat = getMemoryDiagnosticsFormat()
    this.reportMemoryDiagnostics()
    this.memoryDiagnosticsTimer = setInterval(() => this.reportMemoryDiagnostics(), interval)
    this.memoryDiagnosticsTimer.unref?.()
  }

  private reportMemoryDiagnostics(): void {
    const diagnostics = this.getMemoryDiagnostics()
    const previous = this.previousMemoryDiagnostics
    const collaboration = diagnostics.core.collaboration
    const adapter = collaboration?.adapter
    const payload = {
      arrayBuffersMiB: toMiB(diagnostics.process.arrayBuffersBytes),
      authRateLimitBuckets: diagnostics.core.authRateLimit.buckets,
      collaborationActiveLocks: collaboration?.activeLocks ?? 0,
      collaborationAdapterMiB: toMiB(adapter?.bytes ?? 0),
      collaborationConnections:
        (adapter?.connections ?? 0) + (collaboration?.localConnections ?? 0),
      collaborationHydratedRooms: collaboration?.hydratedRooms ?? 0,
      collaborationPersistedRooms: adapter?.rooms ?? 0,
      collaborationPresenceRooms:
        (adapter?.presenceRooms ?? 0) + (collaboration?.localPresenceRooms ?? 0),
      compressedAssetCacheEntries: diagnostics.framework.compressedAssets.entries,
      compressedAssetCacheMiB: toMiB(diagnostics.framework.compressedAssets.bytes),
      event: 'rakun.memory',
      externalMiB: toMiB(diagnostics.process.externalBytes),
      jscExtraMiB: toMiB(diagnostics.jsc.extraMemorySizeBytes),
      jsHeapDeltaMiB: previous
        ? toMiB(diagnostics.jsc.heapSizeBytes - previous.jsc.heapSizeBytes)
        : 0,
      jsHeapMiB: toMiB(diagnostics.jsc.heapSizeBytes),
      jsObjects: diagnostics.jsc.objectCount,
      modules: diagnostics.framework.modules,
      mongoConnected: diagnostics.core.mongo.connected,
      mongoConnections: diagnostics.core.mongo.connections,
      rssMinusJsHeapDeltaMiB: previous
        ? toMiB(diagnostics.process.rssMinusJsHeapBytes - previous.process.rssMinusJsHeapBytes)
        : 0,
      rssMinusJsHeapMiB: toMiB(diagnostics.process.rssMinusJsHeapBytes),
      pendingDevelopmentFiles: diagnostics.framework.development.pendingFiles,
      pendingRequests: diagnostics.server.pendingRequests,
      pendingWebSockets: diagnostics.server.pendingWebSockets,
      realtimeSubscribers: diagnostics.core.realtime?.subscribers ?? 0,
      realtimeTopics: diagnostics.core.realtime?.topics ?? 0,
      rebuildActive: diagnostics.framework.development.rebuildActive,
      routeCacheEntries: diagnostics.framework.routes.entries,
      routeCacheMiB: toMiB(diagnostics.framework.routes.bytes),
      rssDeltaMiB: previous ? toMiB(diagnostics.process.rssBytes - previous.process.rssBytes) : 0,
      rssMiB: toMiB(diagnostics.process.rssBytes),
      runtimeCommittedMiB: toMiB(diagnostics.runtime.committedBytes),
      runtimeCurrentMiB: toMiB(diagnostics.runtime.currentBytes),
      runtimePeakMiB: toMiB(diagnostics.runtime.peakBytes),
      staticPaths: diagnostics.framework.staticPaths,
      timestamp: diagnostics.timestamp,
      uptimeSeconds: diagnostics.uptimeSeconds,
      watchers: diagnostics.framework.development.watchers,
    }
    if (this.memoryDiagnosticsFormat === 'json') {
      console.log(JSON.stringify(payload))
    } else {
      console.log(
        [
          `[rakun:memory] RSS ${payload.rssMiB.toFixed(2)} MiB (${formatDelta(payload.rssDeltaMiB)})`,
          `JS ${payload.jsHeapMiB.toFixed(2)} MiB (${formatDelta(payload.jsHeapDeltaMiB)})`,
          `other ${payload.rssMinusJsHeapMiB.toFixed(2)} MiB (${formatDelta(payload.rssMinusJsHeapDeltaMiB)})`,
          `buffers ${payload.arrayBuffersMiB.toFixed(2)} MiB`,
          `collab ${payload.collaborationHydratedRooms} active, ${payload.collaborationPersistedRooms} stored (${payload.collaborationAdapterMiB.toFixed(2)} MiB)`,
          `cache ${payload.routeCacheEntries} routes (${payload.routeCacheMiB.toFixed(2)} MiB), ${payload.compressedAssetCacheEntries} assets (${payload.compressedAssetCacheMiB.toFixed(2)} MiB)`,
          `live ${payload.realtimeSubscribers} realtime, ${payload.pendingRequests} req, ${payload.pendingWebSockets} ws`,
          `mongo ${payload.mongoConnected}/${payload.mongoConnections}`,
        ].join(' | ')
      )
    }
    this.previousMemoryDiagnostics = diagnostics
  }

  private stopMemoryDiagnostics(): void {
    if (this.memoryDiagnosticsTimer) clearInterval(this.memoryDiagnosticsTimer)
    this.memoryDiagnosticsTimer = undefined
    this.previousMemoryDiagnostics = undefined
  }

  private async prepareBootstrap(): Promise<void> {
    const protocol = 'http:'
    const host =
      this.config.server.hostname === '0.0.0.0' ? '127.0.0.1' : this.config.server.hostname
    applyBootstrap(this.config, `${protocol}//${host}:${this.config.server.port}`, {
      collect: () => this.getMemoryProfilerMetrics(),
      runtimeId: process.env.RAILWAY_REPLICA_ID ?? process.env.HOSTNAME ?? `bun-${process.pid}`,
    })
    if (this.config.bootstrap) {
      await ensureRakunInitialized()
      this.bootstrapPrepared = true
    }
  }

  private getMemoryProfilerMetrics() {
    const diagnostics = this.getMemoryDiagnostics()
    const collaboration = diagnostics.core.collaboration
    return {
      arrayBuffersBytes: diagnostics.process.arrayBuffersBytes,
      collaborationAdapterBytes: collaboration?.adapter?.bytes ?? 0,
      collaborationHydratedRooms: collaboration?.hydratedRooms ?? 0,
      collaborationPersistedRooms: collaboration?.adapter?.rooms ?? 0,
      compressedAssetCacheBytes: diagnostics.framework.compressedAssets.bytes,
      compressedAssetCacheEntries: diagnostics.framework.compressedAssets.entries,
      externalBytes: diagnostics.process.externalBytes,
      jsHeapBytes: diagnostics.jsc.heapSizeBytes,
      mongoConnections: diagnostics.core.mongo.connections,
      pendingRequests: diagnostics.server.pendingRequests,
      pendingWebSockets: diagnostics.server.pendingWebSockets,
      realtimeSubscribers: diagnostics.core.realtime?.subscribers ?? 0,
      routeCacheBytes: diagnostics.framework.routes.bytes,
      routeCacheEntries: diagnostics.framework.routes.entries,
      rssBytes: diagnostics.process.rssBytes,
      rssMinusJsHeapBytes: diagnostics.process.rssMinusJsHeapBytes,
    }
  }

  private async prepare(): Promise<void> {
    if (this.prepared) return
    if (this.prebuilt) {
      await this.prepareBootstrap()
      this.manifest = await loadBuildManifest(this.config.outDir)
      if (this.web) await this.cache.load()
      await this.refreshStaticPaths()
    } else {
      await this.build()
    }
    this.prepared = true
  }

  private getManifest(): RakunBuildManifest {
    if (!this.manifest) throw new Error('Rakun Bun application is not prepared.')
    return this.manifest
  }

  private async refreshStaticPaths(): Promise<void> {
    if (!this.web) return
    const output = await this.web.getStaticPaths()
    this.staticPaths = new Set(output.items.map((item) => normalizeRakunPath(item.path)))
  }

  private async renderPath(path: string, input: PageInput = { path }): Promise<RenderedRoute> {
    if (!this.web) throw new Error('Page rendering requires Bun web rendering.')
    const page = await this.web.getPage(input)
    const preview = Boolean(getPreviewToken(this.config, input))
    return await renderRakunRoute({
      config: this.config,
      manifest: this.getManifest(),
      page,
      path,
      document: this.document,
      devtools: this.config.server.development && !preview,
      devtoolsPath: `${path}${input.search ?? ''}`,
      preview,
      registry: this.registry,
    })
  }

  private async getRoute(request: Request, path: string): Promise<RenderedRoute> {
    const input = getRequestPageInput(request, path)
    if (this.config.server.development || getPreviewToken(this.config, input) || request.headers.has('x-rakun-public-tenant')) {
      return await this.renderPath(path, input)
    }

    if (this.staticPaths.has(path)) {
      const cached = await this.cache.getOrLoad(path)
      if (cached) return cached
      return await this.cache.regenerate(path)
    }
    return await this.renderPath(path, input)
  }

  private async handlePage(request: Request, path: string): Promise<Response> {
    const route = await this.getRoute(request, path)
    if (route.flight.redirect) {
      return Response.redirect(
        new URL(route.flight.redirect.to, request.url),
        route.flight.redirect.status
      )
    }
    return new Response(route.html, {
      status: getStatus(route),
      headers: {
        'Cache-Control':
          !this.config.server.development &&
          this.staticPaths.has(path) &&
          !request.headers.has('x-rakun-public-tenant') &&
          !getPreviewToken(this.config, getRequestPageInput(request, path))
            ? 'public, max-age=0, must-revalidate'
            : 'no-store',
        'Content-Type': 'text/html; charset=utf-8',
      },
    })
  }

  private async handleFlight(request: Request, path: string): Promise<Response> {
    const route = await this.getRoute(request, path)
    return new Response(JSON.stringify(route.flight), {
      headers: {
        'Cache-Control':
          !this.config.server.development &&
          this.staticPaths.has(path) &&
          !request.headers.has('x-rakun-public-tenant') &&
          !getPreviewToken(this.config, getRequestPageInput(request, path))
            ? 'public, max-age=0, must-revalidate'
            : 'no-store',
        'Content-Type': 'text/x-component; charset=utf-8',
      },
    })
  }

  private async handleRevalidation(request: Request): Promise<Response> {
    if (!this.config.revalidation) {
      return await this.revalidationError('Path revalidation is not configured', 404)
    }
    if (request.method !== 'POST') {
      return await this.revalidationError('Method not allowed', 405)
    }
    const authorization = request.headers.get('authorization')
    const expected = `Bearer ${this.config.revalidation.token}`
    if (!authorization || !secureTokenEquals(authorization, expected)) {
      return await this.revalidationError('Unauthorized', 401)
    }
    const value: unknown = await request.json().catch(() => null)
    if (
      !value ||
      typeof value !== 'object' ||
      !('path' in value) ||
      typeof value.path !== 'string'
    ) {
      return await this.revalidationError('A string path is required', 400)
    }
    try {
      await this.invalidatePath(value.path)
      return jsonResponse({ revalidated: true, path: normalizeRakunPath(value.path) })
    } catch (error) {
      await recordApiError({
        name: 'framework.revalidatePath',
        error,
        statusCode: 500,
        boundary: true,
      })
      return jsonResponse({ message: 'Path regeneration failed' }, 500)
    }
  }

  private async revalidationError(message: string, statusCode: number): Promise<Response> {
    await recordApiError({
      name: 'framework.revalidatePath',
      error: new Error(message),
      statusCode,
      boundary: true,
    })
    return jsonResponse({ message }, statusCode)
  }

  private startWatcher(): void {
    const sourceDir = dirname(this.config.documentFile)
    const managerDir = this.config.manager
      ? getManagerDistDirectory(this.config.rootDir)
      : undefined
    const managerBuildPending = managerDir
      ? resolve(managerDir, MANAGER_BUILD_PENDING_FILE)
      : undefined
    const candidates = Array.from(
      new Set([
        sourceDir,
        ...(this.web ? [this.config.modulesDir] : []),
        ...(managerDir ? [managerDir] : []),
      ])
    )
    const roots = candidates.filter(
      (candidate, index, candidates) =>
        !candidates.some(
          (parent, parentIndex) =>
            parentIndex !== index && candidate !== parent && candidate.startsWith(`${parent}${sep}`)
        )
    )
    const rebuild = (root: string, filename: string | Buffer | null) => {
      if (
        root === managerDir &&
        filename !== null &&
        filename.toString() !== MANAGER_BUILD_PENDING_FILE &&
        !/\.(?:js|css)$/.test(filename.toString())
      ) {
        return
      }
      if (filename === null) {
        this.pendingDevelopmentUnknown = true
      } else {
        this.pendingDevelopmentFiles.add(resolve(root, filename.toString()))
      }
      clearTimeout(this.developmentWatchTimer)
      // The preview runner emits TypeScript, rewrites imports and builds CSS in
      // separate steps. Keep serving the last bundle until that transaction ends.
      if (managerBuildPending && existsSync(managerBuildPending)) return
      this.developmentWatchTimer = setTimeout(
        () => {
          this.scheduleDevelopmentRebuild()
        },
        root === managerDir ? 250 : 75
      )
    }

    for (const root of roots) {
      mkdirSync(root, { recursive: true })
      this.watchers.push(
        watch(root, { recursive: true }, (eventType, filename) => rebuild(root, filename))
      )
    }
  }

  private scheduleDevelopmentRebuild(): void {
    if (this.developmentRebuild) {
      this.queuedDevelopmentRebuild = true
      return
    }

    this.developmentRebuild = this.rebuildForDevelopment().finally(() => {
      this.developmentRebuild = undefined
      if (!this.queuedDevelopmentRebuild || !this.server) return

      this.queuedDevelopmentRebuild = false
      this.scheduleDevelopmentRebuild()
    })
  }

  private async rebuildForDevelopment(): Promise<void> {
    try {
      const buildClient = await this.consumeDevelopmentClientBuild()
      const code = await buildRakunCode(this.config, {
        client: buildClient,
        previousManifest: this.manifest,
      })
      const managerChanged = this.manifest?.managerVersion !== code.manifest.managerVersion
      this.document = code.document
      this.registry = code.registry
      this.manifest = code.manifest
      this.staticPaths.clear()
      await writeRakunManifests(this.config.outDir, this.manifest)
      this.server?.publish('rakun-dev', 'update')
      if (managerChanged) this.server?.publish('rakun-dev', 'manager-update')
    } catch (error) {
      console.error('Rakun development rebuild failed.', error)
    }
  }

  private async consumeDevelopmentClientBuild(): Promise<boolean | string[]> {
    const unknown = this.pendingDevelopmentUnknown
    const files = Array.from(this.pendingDevelopmentFiles)
    this.pendingDevelopmentUnknown = false
    this.pendingDevelopmentFiles.clear()
    if (unknown) return true

    const clientModules = new Set<string>()
    for (const file of files) {
      const sourceRelative = relative(dirname(this.config.documentFile), file)
      const moduleRelative = relative(this.config.modulesDir, file)
      if (sourceRelative.startsWith('..') && moduleRelative.startsWith('..')) return true
      if (file === resolve(this.config.documentFile)) continue
      if (moduleRelative.startsWith('..') || moduleRelative.includes(`${sep}..${sep}`)) {
        continue
      }
      const parts = moduleRelative.split(sep)
      const isModuleEntry =
        parts.length === 1 || (parts.length === 2 && /^index\.[^.]+$/.test(parts.at(-1) ?? ''))
      if (!isModuleEntry) return true
      const source = await readFile(file, 'utf8').catch(() => undefined)
      if (source === undefined) {
        const previous = this.manifest?.modules.find((module) => module.file === file)
        if (previous?.client) clientModules.add(previous.name)
        continue
      }
      if (hasUseClientDirective(source)) {
        const previous = this.manifest?.modules.find((module) => module.file === file)
        if (!previous) return true
        clientModules.add(previous.name)
      }
    }

    return Array.from(clientModules)
  }

  private async stopRuntime(): Promise<void> {
    this.stopMemoryDiagnostics()
    for (const [signal, handler] of this.processSignalHandlers) {
      process.off(signal, handler)
    }
    this.processSignalHandlers.clear()
    clearTimeout(this.developmentWatchTimer)
    for (const watcher of this.watchers) watcher.close()
    this.watchers = []
    this.queuedDevelopmentRebuild = false
    this.pendingDevelopmentFiles.clear()
    this.pendingDevelopmentUnknown = false

    const server = this.server
    this.server = undefined
    if (server) await server.stop(true)
    if (this.developmentRebuild) await this.developmentRebuild.catch(() => undefined)

    this.cache.dispose()
    this.compressedAssets.dispose()
    this.staticPaths.clear()
    this.prepared = false
    if (this.bootstrapPrepared) {
      this.bootstrapPrepared = false
      await shutdownRakun()
    }
  }
}

export const createRakunBun = (
  config: RakunBunConfig,
  internal: RakunBunInternalOptions = {}
): RakunBunApplication => new RakunBunApplication(config, internal)

export const startRakunBun = async (
  config: RakunBunConfig,
  internal: RakunBunInternalOptions = {}
): Promise<RakunBunApplication> => {
  const application = createRakunBun(config, {
    ...internal,
    handleProcessSignals: true,
  })
  try {
    const server = await application.serve()
    console.log(`Rakun listening on ${server.url}`)
    return application
  } catch (error) {
    await application.stop()
    throw error
  }
}
