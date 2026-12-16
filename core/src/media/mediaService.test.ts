import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import type { StorageAdapter } from './adapters'
import {
  createMediaServiceFromAdapter,
  MediaErrorInvalidData,
  MediaErrorNotFound,
  MediaErrorUnknown,
} from './mediaService'

const adapter = (): StorageAdapter => ({
  createPresignedPut: async ({ key }) => ({ key, url: '/upload' }),
  putObject: async () => {},
  headObject: async () => ({ size: 2 }),
  createPresignedGet: async () => ({ url: 'https://storage.test/signed', expiresAt: new Date() }),
  deleteObject: async () => {},
  publicUrl: () => '/api/media/example',
})

describe('trusted media reads', () => {
  let fetchSpy: ReturnType<typeof spyOn<typeof globalThis, 'fetch'>> | undefined
  afterEach(() => {
    fetchSpy?.mockRestore()
  })

  for (const access of ['public', 'private'] as const) {
    test(`reads ${access} storage without fetching its browser URL`, async () => {
      const storage = adapter()
      const reads: unknown[] = []
      storage.readObject = async (input) => {
        reads.push(input)
        return new Uint8Array([1, 2])
      }
      storage.createPresignedGet = async () => {
        throw new Error('must not sign a URL')
      }
      fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(() => {
        throw new Error('must not fetch')
      })
      const media = createMediaServiceFromAdapter({ adapter: storage })
      expect(await media.readMedia({ key: `${access}/example`, access })).toEqual(
        new Uint8Array([1, 2])
      )
      expect(reads).toEqual([{ key: `${access}/example`, access }])
      expect(fetchSpy).not.toHaveBeenCalled()
    })
  }

  test('uses the default access and retains missing versus failed reads', async () => {
    const storage = adapter()
    storage.readObject = async ({ access }) => {
      expect(access).toBe('private')
      throw Object.assign(new Error('internal path'), { code: 'ENOENT' })
    }
    const media = createMediaServiceFromAdapter({ adapter: storage, defaultAccess: 'private' })
    await expect(media.readMedia({ key: 'example' })).rejects.toBeInstanceOf(MediaErrorNotFound)
    storage.readObject = async () => {
      throw new Error('credentials or internal path')
    }
    await expect(media.readMedia({ key: 'example' })).rejects.toBeInstanceOf(MediaErrorUnknown)
    await expect(media.readMedia({ key: '' })).rejects.toBeInstanceOf(MediaErrorInvalidData)
  })

  test('supports older adapters through their absolute signed storage origin', async () => {
    const storage = adapter()
    fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Uint8Array([3, 4])))
    const media = createMediaServiceFromAdapter({ adapter: storage })
    expect(await media.readMedia({ key: 'public/example' })).toEqual(new Uint8Array([3, 4]))
    expect(fetchSpy).toHaveBeenCalledWith('https://storage.test/signed')
    storage.createPresignedGet = async () => ({ url: '/relative', expiresAt: new Date() })
    await expect(media.readMedia({ key: 'example' })).rejects.toBeInstanceOf(MediaErrorInvalidData)
  })
})
