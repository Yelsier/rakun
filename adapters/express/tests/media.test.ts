import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { expect, test } from 'bun:test'
import { createMediaServiceFromAdapter, MediaErrorNotFound } from '@rakun-kit/core'

import { LocalAdapter } from '../src/media'

test('reads public and private local objects when browser URLs are relative', async () => {
  const rootDir = await mkdtemp(path.join(tmpdir(), 'rakun-express-source-'))
  try {
    const adapter = new LocalAdapter({ rootDir, baseUrl: '/api', tokenSecret: 'test-secret' })
    const media = createMediaServiceFromAdapter({ adapter })
    for (const access of ['public', 'private'] as const) {
      const key = `${access}/example.txt`
      await adapter.putObject({
        key,
        access,
        mime: 'text/plain',
        content: new TextEncoder().encode('hello'),
      })
      expect((await media.getMediaUrl({ key, access })).url.startsWith('/api/')).toBe(true)
      expect(new TextDecoder().decode(await media.readMedia({ key, access }))).toBe('hello')
      await adapter.deleteObject({ key, access })
      await expect(media.readMedia({ key, access })).rejects.toBeInstanceOf(MediaErrorNotFound)
    }
    await expect(adapter.readObject({ key: '../outside', access: 'private' })).rejects.toThrow(
      'Invalid key'
    )
  } finally {
    await rm(rootDir, { recursive: true, force: true })
  }
})
