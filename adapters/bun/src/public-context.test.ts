import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test } from 'bun:test'
import { createRakunBun } from './server'

test('isolates explicit public tenant HTML and flight from a shared static cache', async () => {
  const root = await mkdtemp(resolve(import.meta.dir, '..', '.tmp-rakun-public-context-'))
  const modules = resolve(root, 'src', 'modules')
  await mkdir(modules, { recursive: true })
  await writeFile(
    resolve(modules, 'Scope.tsx'),
    'export default function Scope({ title }) { return <p>{title}</p> }'
  )
  const app = createRakunBun({
    rootDir: root,
    manager: false,
    server: { development: false },
    web: {
      getStaticPaths: () => ({ items: [{ path: '/', ttl: 60 }] }),
      getPage: ({ headers }) => ({
        renderMode: 'static',
        layout: [
          {
            type: 'content',
            modules: [
              {
                _type: 'Scope',
                _id: 'scope',
                title: headers?.['x-rakun-public-tenant'] ?? 'Shared',
              },
            ],
          },
        ],
      }),
    },
  })
  try {
    await app.build()
    const shared = await app.fetch(new Request('http://localhost/'))
    expect(await shared.text()).toContain('<p>Shared</p>')
    const headers = { 'x-rakun-public-tenant': 'Acme' }
    const scoped = await app.fetch(new Request('http://localhost/', { headers }))
    expect(scoped.headers.get('cache-control')).toBe('no-store')
    expect(await scoped.text()).toContain('<p>Acme</p>')
    const flight = await app.fetch(new Request('http://localhost/_rakun/rsc/', { headers }))
    expect(flight.headers.get('cache-control')).toBe('no-store')
    expect((await flight.json()).html).toContain('<p>Acme</p>')
    const sharedAgain = await app.fetch(new Request('http://localhost/'))
    expect(sharedAgain.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate')
    expect(await sharedAgain.text()).toContain('<p>Shared</p>')
  } finally {
    await app.stop()
    await rm(root, { recursive: true, force: true })
  }
})
