import { expect, spyOn, test } from 'bun:test'
import * as core from '@rakun-kit/core'

import { rakunNext } from '../src/index'

test('passes the unread Fetch upload and maps status, headers and cookies', async () => {
  const initialized = spyOn(core, 'ensureRakunInitialized').mockResolvedValue(undefined)
  const config = spyOn(core, 'getRakunBootstrapOptions').mockReturnValue({
    media: {},
  } as core.RakunBootstrapOptions)
  let pulls = 0
  const request = new Request('https://cms.test/api/media/upload', {
    method: 'POST',
    headers: { cookie: 'session=example' },
    body: new ReadableStream(
      {
        pull() {
          pulls++
        },
      },
      { highWaterMark: 0 }
    ),
  })
  const arrayBuffer = spyOn(request, 'arrayBuffer').mockRejectedValue(new Error('must not buffer'))
  const upload = spyOn(core, 'handleMediaBinaryUpload').mockImplementation(async (req, res) => {
    expect('body' in req && req.body).toBe(request.body)
    expect('signal' in req && req.signal).toBe(request.signal)
    expect(req.headers.cookie).toBe('session=example')
    expect(pulls).toBe(0)
    res.statusCode = 403
    res.setHeader('Content-Type', 'application/json')
    res.cookie?.('session', 'renewed value', { httpOnly: true, maxAge: 1000 })
    res.end(JSON.stringify({ message: 'Forbidden' }))
  })
  try {
    const response = await rakunNext({ integrations: [] }).POST(request, {
      params: Promise.resolve({ slug: ['media', 'upload'] }),
    })
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ message: 'Forbidden' })
    expect(response.headers.get('Set-Cookie')).toContain('session=renewed%20value')
    expect(response.headers.get('Set-Cookie')).toContain('Max-Age=1')
    expect(arrayBuffer).not.toHaveBeenCalled()
    expect(upload).toHaveBeenCalledTimes(1)
  } finally {
    initialized.mockRestore()
    config.mockRestore()
    arrayBuffer.mockRestore()
    upload.mockRestore()
    await request.body?.cancel()
  }
})
