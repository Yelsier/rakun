import { timingSafeEqual, createHash } from 'node:crypto'
import {
  ensureRakunInitialized,
  getEventService,
  recordApiError,
  recordApiOperationSuccess,
} from '@rakun-kit/core'
import type { RakunBootstrapOptions } from '@rakun-kit/core'
import { applyRakunBootstrap } from './bootstrap'

export type RakunTaskHandlerOptions = {
  bootstrap?: RakunBootstrapOptions | (() => RakunBootstrapOptions)
  token: string
  budgetMs?: number
  limit?: number
}

/** Protected, provider-neutral tick (POST) and shared executor health (GET). */
export const createRakunTaskHandler = (options: RakunTaskHandlerOptions) => {
  const { token, budgetMs = 5000, limit = 20 } = options
  if (!token || token.trim() !== token) throw new Error('A task endpoint token is required')
  if (
    !Number.isInteger(budgetMs) ||
    budgetMs < 1 ||
    budgetMs > 2_147_000_000 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 1000
  )
    throw new Error('Invalid task endpoint budget or batch size')
  const digest = (value: string) => createHash('sha256').update(value).digest()
  const expected = digest(`Bearer ${token}`)
  const respond = (status: number, body: unknown) =>
    Response.json(body, {
      status,
      headers: { 'Cache-Control': 'no-store', ...(status === 405 ? { Allow: 'GET, POST' } : {}) },
    })

  return async (request: Request): Promise<Response> => {
    const name = request.method === 'GET' ? 'tasks.health' : 'tasks.process'
    const failure = async (statusCode: number) => {
      await recordApiError({
        name,
        error: new Error('Task endpoint failure'),
        statusCode,
        boundary: true,
      })
      return respond(statusCode, { ok: false })
    }
    try {
      if (options.bootstrap) applyRakunBootstrap(options.bootstrap)
      await ensureRakunInitialized()
      if (!timingSafeEqual(expected, digest(request.headers.get('authorization') ?? '')))
        return await failure(401)
      if (request.method !== 'POST' && request.method !== 'GET') return await failure(405)
      const events = getEventService()
      if (events.mode !== 'durable') return await failure(409)
      if (request.method === 'GET') return respond(200, await events.health())
      const result = await events.processPending({ budgetMs, limit })
      await recordApiOperationSuccess({
        name,
        operation: { kind: 'mutation', method: 'POST' },
        ctx: {
          getUser() {
            throw new Error('Scheduler has no manager identity')
          },
        },
      })
      return respond(200, result)
    } catch {
      return await failure(500)
    }
  }
}
