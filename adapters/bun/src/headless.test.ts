import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import { afterEach, expect, test } from 'bun:test'

import { buildRakunCode, buildRakunServerBundle } from './build'
import { resolveRakunConfig } from './config'
import { formatRakunBuildReport } from './report'
import { createRakunBun } from './server'

const directories: string[] = []

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true })
  }
})

for (const development of [true, false]) {
  test(`runs API and manager without web rendering in ${development ? 'development' : 'production'}`, async () => {
    const root = await mkdtemp(resolve(import.meta.dir, '..', '.tmp-rakun-headless-'))
    directories.push(root)
    await mkdir(resolve(root, 'src', 'modules'), { recursive: true })
    await mkdir(resolve(root, 'public'))
    await Promise.all([
      writeFile(resolve(root, 'src', 'document.tsx'), 'invalid document source'),
      writeFile(resolve(root, 'src', 'modules', 'Broken.tsx'), 'invalid module source'),
      writeFile(resolve(root, 'public', 'robots.txt'), 'web-only file'),
    ])
    const config = {
      apiBasePath: '/cms/api',
      manager: { basePath: '/cms', preview: { webBaseUrl: 'https://web.example/preview' } },
      rootDir: root,
      server: { development, hostname: '127.0.0.1', port: 0 },
      web: false as const,
    }
    const application = createRakunBun(config)
    try {
      const result = await application.build()
      expect(result.staticPaths).toEqual([])
      expect(result.routes).toEqual([])
      expect(result.manifest.modules).toEqual([])
      expect(result.manifest.client).toEqual({})
      expect(result.manifest.navigation).toBe('')
      expect(result.manifest.assets).toEqual([])
      expect(result.manifest.managerAssets.length).toBeGreaterThan(0)
      expect(await readdir(resolve(root, 'dist', 'assets'))).toEqual(['manager'])
      expect(await Bun.file(resolve(root, 'dist', 'public', 'robots.txt')).exists()).toBe(false)
      const managerScript = result.manifest.managerAssets.find((asset) => asset.endsWith('.js'))!
      expect(await readFile(resolve(root, 'dist', managerScript.slice(1)), 'utf8')).toContain(
        'https://web.example/preview'
      )

      const health = await application.fetch(new Request('http://localhost/cms/api/health'))
      expect(health.status).toBe(200)
      expect(await health.json()).toEqual({ ok: true })
      const manager = await application.fetch(new Request('http://localhost/cms/content'))
      expect(manager.status).toBe(200)
      expect(await manager.text()).toContain('rakun-manager-root')
      const asset = await application.fetch(new Request(`http://localhost${managerScript}`))
      expect(asset.status).toBe(200)
      for (const path of ['/', '/page', '/robots.txt', '/_rakun/rsc/page', '/_rakun/revalidate']) {
        expect((await application.fetch(new Request(`http://localhost${path}`))).status).toBe(404)
      }
      await expect(application.invalidatePath('/page')).rejects.toThrow('Bun web rendering')

      if (development) {
        // A restart may reuse manager assets without reintroducing a web graph.
        const restarted = createRakunBun(config)
        try {
          const cached = await restarted.build()
          expect(cached.manifest).toEqual(result.manifest)
        } finally {
          await restarted.stop()
        }
      } else {
        const configPath = resolve(root, 'rakun.config.ts')
        await writeFile(configPath, `export default ${JSON.stringify(config)}`)
        const serverPath = await buildRakunServerBundle({
          config: application.config,
          configPath,
          generatedRegistry: resolve(root, '.rakun', 'generated', 'modules.generated.ts'),
        })
        const report = await formatRakunBuildReport({
          config: application.config,
          result,
          serverPath,
        })
        expect(report).not.toContain('dynamic web fallback')
        const production = (await import(serverPath)) as { app: typeof application }
        try {
          expect((await production.app.fetch(new Request('http://localhost/cms'))).status).toBe(200)
          expect((await production.app.fetch(new Request('http://localhost/'))).status).toBe(404)
        } finally {
          await production.app.stop()
        }
      }
    } finally {
      await application.stop()
    }
  }, 20_000)
}

test('runs API alone without creating a web modules directory', async () => {
  const root = await mkdtemp(resolve(import.meta.dir, '..', '.tmp-rakun-api-only-'))
  directories.push(root)
  const application = createRakunBun({
    manager: false,
    modulesDir: './external-modules',
    rootDir: root,
    server: { development: true, hostname: '127.0.0.1', port: 0 },
    web: false,
  })
  try {
    const server = await application.serve()
    expect((await fetch(new URL('/api/health', server.url))).status).toBe(200)
    expect((await fetch(new URL('/manager', server.url))).status).toBe(404)
    expect(await readdir(resolve(root, 'dist', 'assets'))).toEqual([])
    expect(await readdir(root)).not.toContain('external-modules')
  } finally {
    await application.stop()
  }
})

test('switches between full stack and API-only development without reusing web assets', async () => {
  const root = await mkdtemp(resolve(import.meta.dir, '..', '.tmp-rakun-modes-'))
  directories.push(root)
  await mkdir(resolve(root, 'src', 'modules'), { recursive: true })
  await writeFile(
    resolve(root, 'src', 'modules', 'Page.tsx'),
    'export default function Page() { return <main /> }'
  )
  const fullStack = resolveRakunConfig({
    manager: false,
    rootDir: root,
    server: { development: true },
  })
  const first = await buildRakunCode(fullStack)
  expect(first.manifest.navigation).not.toBe('')
  expect(first.registry.Page).toBeDefined()

  const headless = await buildRakunCode(resolveRakunConfig({ ...fullStack, web: false }))
  expect(headless.manifest.navigation).toBe('')
  expect(headless.registry).toEqual({})
  expect(await readdir(resolve(root, 'dist', 'assets'))).toEqual([])

  const restored = await buildRakunCode(fullStack)
  expect(restored.manifest.navigation).not.toBe('')
  expect(restored.registry.Page).toBeDefined()
})
