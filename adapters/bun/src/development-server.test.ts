import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import { afterEach, expect, spyOn, test } from 'bun:test'

import { createRakunBun } from './server'
import { MANAGER_BUILD_PENDING_FILE } from './manager-build-state'

const directories: string[] = []

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true })
  }
})

test('treats development routes as dynamic without loading or populating the route cache', async () => {
  const root = await mkdtemp(resolve(import.meta.dir, '..', '.tmp-rakun-development-'))
  directories.push(root)
  const modulesDir = resolve(root, 'src', 'modules')
  await mkdir(modulesDir, { recursive: true })
  await writeFile(
    resolve(modulesDir, 'Page.tsx'),
    `export default function Page({ request }) { return <p>{request}</p> }`
  )
  await writeFile(
    resolve(modulesDir, 'Client.tsx'),
    `'use client'\nexport default function Client({ label }) { return <span>{label}</span> }`
  )
  let pageRequests = 0
  let staticPathRequests = 0
  const application = createRakunBun({
    manager: false,
    rootDir: root,
    server: { development: true },
    web: {
      getPage: () => ({
        layout: [
          {
            modules: [
              { _id: 'page', _type: 'Page', request: ++pageRequests },
              { _id: 'client', _type: 'Client', label: 'Hydrated' },
            ],
            type: 'content',
          },
        ],
        renderMode: 'static',
      }),
      getStaticPaths: () => {
        staticPathRequests += 1
        return { items: [{ path: '/', ttl: 60 }] }
      },
    },
  })

  const first = await application.fetch(new Request('http://localhost/'))
  const second = await application.fetch(new Request('http://localhost/'))
  await application.invalidatePath('/')
  const third = await application.fetch(new Request('http://localhost/'))

  expect(first.headers.get('cache-control')).toBe('no-store')
  const firstHtml = await first.text()
  expect(firstHtml).toContain('<p>1</p>')
  expect(firstHtml).toContain('data-rakun-devtools')
  expect(firstHtml).not.toContain('data-rakun-preview')
  expect(firstHtml).toContain('<!--rakun-module-start:0--><p>1</p><!--rakun-module-end-->')
  expect(firstHtml).toContain('data-rakun-client-index="0"')
  expect(firstHtml.match(/data-rakun-page>/g)).toHaveLength(1)
  expect(firstHtml).not.toContain('<rakun-dev-boundary')
  expect(await second.text()).toContain('<p>2</p>')
  expect(await third.text()).toContain('<p>3</p>')
  expect(staticPathRequests).toBe(0)

  const navigationPath = /<script type="module" src="([^"]+)"><\/script>/.exec(firstHtml)?.[1]
  if (!navigationPath) throw new Error('Expected the development navigation bundle.')
  expect(await readFile(resolve(root, 'dist', navigationPath.slice(1)), 'utf8')).toContain(
    'Open Rakun development toolbar'
  )

  const flight = await application.fetch(
    new Request('http://localhost/_rakun/rsc/', {
      headers: { Accept: 'text/x-component' },
    })
  )
  const flightPayload = (await flight.json()) as { devtools?: { modules?: unknown[] } }
  expect(flightPayload.devtools?.modules).toHaveLength(2)

  const preview = await application.fetch(
    new Request('http://localhost/?rakun_preview=development-test')
  )
  const previewHtml = await preview.text()
  expect(previewHtml).toContain('data-rakun-preview')
  expect(previewHtml).not.toContain('data-rakun-devtools')
}, 10_000)

test('rebuilds manager dependency JavaScript and CSS without restarting the server', async () => {
  const root = await mkdtemp(resolve(import.meta.dir, '..', '.tmp-rakun-manager-watch-'))
  directories.push(root)
  const managerDir = resolve(root, 'node_modules', '@rakun-kit', 'manager-react')
  const managerDist = resolve(managerDir, 'dist')
  const entryDir = resolve(managerDist, 'esm')
  const modulesDir = resolve(root, 'src', 'modules')
  const lucideDir = resolve(managerDir, 'node_modules', 'lucide-react')
  await Promise.all([
    mkdir(entryDir, { recursive: true }),
    mkdir(modulesDir, { recursive: true }),
    mkdir(lucideDir, { recursive: true }),
  ])
  await Promise.all([
    writeFile(
      resolve(lucideDir, 'package.json'),
      JSON.stringify({ exports: { './dynamic': './dynamic.js' } })
    ),
    writeFile(resolve(lucideDir, 'dynamic.js'), ''),
    writeFile(
      resolve(managerDir, 'package.json'),
      JSON.stringify({
        name: '@rakun-kit/manager-react',
        type: 'module',
        exports: {
          '.': './dist/esm/index.js',
          './app/runtime-app': './dist/esm/runtime-app.js',
          './client/http': './dist/esm/http.js',
          './styles.css': './dist/styles.css',
        },
      })
    ),
    writeFile(
      resolve(entryDir, 'index.js'),
      'export const preloadManagerPath = () => {}; export const useOptionalManagerNavigation = () => undefined'
    ),
    writeFile(resolve(entryDir, 'http.js'), 'export const createHttpManagerClient = () => ({})'),
    writeFile(
      resolve(entryDir, 'runtime-app.js'),
      'export const ManagerBrowserApp = () => "First"'
    ),
    writeFile(resolve(managerDist, 'styles.css'), 'body { color: red }'),
    writeFile(
      resolve(modulesDir, 'Page.tsx'),
      'export default function Page() { return <p>Page</p> }'
    ),
  ])
  const application = createRakunBun({
    rootDir: root,
    server: { development: true, hostname: '127.0.0.1', port: 0 },
    web: {
      getPage: () => ({ layout: [{ type: 'content', modules: [{ _type: 'Page' }] }] }),
      getStaticPaths: () => ({ items: [] }),
    },
  })
  const server = await application.serve()
  const socket = new WebSocket(new URL('/_rakun/dev', server.url).href.replace('http:', 'ws:'))
  const messages: string[] = []
  socket.addEventListener('message', (event) => messages.push(String(event.data)))
  const waitForMessage = (expected: string) =>
    new Promise<void>((resolve, reject) => {
      const onMessage = (event: MessageEvent) => {
        if (event.data !== expected) return
        clearTimeout(timer)
        socket.removeEventListener('message', onMessage)
        resolve()
      }
      const timer = setTimeout(() => {
        socket.removeEventListener('message', onMessage)
        reject(new Error(`Timed out waiting for ${expected}`))
      }, 5000)
      socket.addEventListener('message', onMessage)
    })
  try {
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true })
      socket.addEventListener('error', () => reject(new Error('WebSocket failed')), { once: true })
    })
    const first = await (await fetch(new URL('/manager', server.url))).text()
    expect(first).toMatch(/\?v=[a-f0-9]{16}/)
    const buildPending = resolve(managerDist, MANAGER_BUILD_PENDING_FILE)
    const errors = spyOn(console, 'error').mockImplementation(() => {})
    try {
      await writeFile(buildPending, '')
      // TypeScript emits files before the import rewrite makes them bundleable.
      await writeFile(resolve(entryDir, 'runtime-app.js'), 'import "@/unfinished-build"')
      await Bun.sleep(700)
      expect(errors).not.toHaveBeenCalled()
      expect(messages).not.toContain('manager-update')
      expect(await (await fetch(new URL('/manager', server.url))).text()).toBe(first)
    } finally {
      errors.mockRestore()
    }
    const javascriptUpdate = waitForMessage('manager-update')
    await writeFile(
      resolve(entryDir, 'runtime-app.js'),
      'export const ManagerBrowserApp = () => "Second"'
    )
    await rm(buildPending)
    await javascriptUpdate
    const second = await (await fetch(new URL('/manager', server.url))).text()
    expect(second).not.toBe(first)
    const entry = /<script type="module" src="([^"]+)"/.exec(second)?.[1]
    expect(entry).toBeDefined()
    expect(await (await fetch(new URL(entry!, server.url))).text()).toContain('Second')

    messages.length = 0
    const cssUpdate = waitForMessage('manager-update')
    await writeFile(resolve(managerDist, 'styles.css'), 'body { color: blue }')
    await cssUpdate
    const third = await (await fetch(new URL('/manager', server.url))).text()
    expect(third).not.toBe(second)

    messages.length = 0
    const webUpdate = waitForMessage('update')
    await writeFile(
      resolve(modulesDir, 'Page.tsx'),
      'export default function Page() { return <p>Updated</p> }'
    )
    await webUpdate
    expect(messages).not.toContain('manager-update')
    expect(await (await fetch(new URL('/', server.url))).text()).toContain('<p>Updated</p>')
    expect(await (await fetch(new URL('/manager', server.url))).text()).toBe(third)
  } finally {
    socket.close()
    await application.stop()
  }
}, 20_000)
