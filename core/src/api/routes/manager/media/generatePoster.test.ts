import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { expect, spyOn, test } from 'bun:test'

import { Media } from '../../../../internal-content-types'
import { createLogger } from '../../../../lib/Logger'
import { registerInternalContentType } from '../../../../lib/Registry'
import { requirePeerDependency } from '../../../../lib/utils/peerDependencies'
import { createMediaService, resetMediaService } from '../../../../media'
import * as orm from '../../../../orm'
import { getPlatform } from '../../../../platform'
import { generatePosterHandler } from './generatePoster'
import { createEventService, setEventService } from '../../../../events'
import { builtinEvents } from '../../../../commands/events'

test('generates posters from public and private storage with relative browser URLs', async () => {
  createLogger({ level: 'fatal' })
  registerInternalContentType(Media)
  const directory = await mkdtemp(path.join(tmpdir(), 'rakun-poster-source-test-'))
  const videoPath = path.join(directory, 'video.mp4')
  const ffmpeg = requirePeerDependency<string>('ffmpeg-static', '', '')
  const user = {
    _id: 'poster-user',
    _type: 'ManagerUser' as const,
    user: 'test',
    email: 'test@example.test',
    twoFactorEnabled: false,
    role: {
      _id: 'role',
      _type: 'ManagerRole' as const,
      name: 'Editor',
      permissions: ['content.Media.own'],
    },
  }
  try {
    const result = await getPlatform().workers.runProcess(
      ffmpeg,
      [
        '-y',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=red:s=32x32:d=2',
        '-c:v',
        'mpeg4',
        videoPath,
      ],
      { windowsHide: true }
    )
    expect(result.exitCode).toBe(0)
    const source = await readFile(videoPath)
    for (const access of ['public', 'private'] as const) {
      const video = {
        _id: 'video-id',
        key: `${access}/video.mp4`,
        access,
        mime: 'video/mp4',
        name: 'Video',
        owner: { type: "user", id: user._id },
        createdBy: user._id,
      }
      const images: Uint8Array[] = []
      const reads: unknown[] = []
      const media = createMediaService({
        adapter: {
          createPresignedPut: async ({ key }) => ({ key, url: '/upload' }),
          createPresignedGet: async () => ({ url: '/api/private/signed', expiresAt: new Date() }),
          publicUrl: () => (access === 'public' ? '/api/media/video' : null),
          headObject: async () => ({ size: source.length }),
          readObject: async (input) => {
            reads.push(input)
            return source
          },
          putObject: async ({ content }) => {
            images.push(content)
          },
          deleteObject: async () => {},
        },
      })
      const database = {
        find: async () => video,
        get: async () => video,
        create: async () => ({ _id: 'poster-id' }),
        update: async () => ({}),
        findDependencies: async () => [],
        list: async () => ({ items: [video] }),
      }
      setEventService(
        createEventService(database as never, { events: builtinEvents }, undefined, 'inline')
      )
      const dbSpy = spyOn(orm, 'getMongoService').mockResolvedValue(
        database as unknown as Awaited<ReturnType<typeof orm.getMongoService>>
      )
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(() => {
        throw new Error('must not fetch')
      })
      try {
        const poster = await generatePosterHandler({
          input: { id: video._id, second: 1 },
          ctx: { user, getUser: () => user },
        })
        expect(poster.posterMediaId).toBe('poster-id')
        expect(poster.posterUrl?.startsWith('/api/')).toBe(true)
        expect(reads).toEqual([{ key: video.key, access }])
        expect(images).toHaveLength(1)
        expect(Array.from(images[0]!.slice(0, 2))).toEqual([0xff, 0xd8])
        expect(fetchSpy).not.toHaveBeenCalled()
        media.rawAdapter.readObject = async () => {
          throw Object.assign(new Error('missing'), { code: 'ENOENT' })
        }
        await expect(
          generatePosterHandler({
            input: { id: video._id, second: 1 },
            ctx: { user, getUser: () => user },
          })
        ).rejects.toThrow('NOT_FOUND')
        expect(images).toHaveLength(1)
      } finally {
        setEventService(undefined)
        fetchSpy.mockRestore()
        dbSpy.mockRestore()
        resetMediaService()
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
