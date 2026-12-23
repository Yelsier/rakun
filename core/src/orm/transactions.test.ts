import { describe, expect, it } from 'bun:test'
import type { Db, MongoClient } from 'mongodb'

import type { DBTransaction } from './dbService'
import { createMongoDBService } from './mongoService'

const fakeConnection = (replicaSet: boolean, retry = false) => {
  let sessions = 0
  let ended = 0
  let callbacks = 0
  let committed = 0
  const db = {
    admin: () => ({ command: async () => (replicaSet ? { setName: 'test' } : {}) }),
  } as unknown as Db
  const client = {
    startSession: () => {
      sessions++
      return {
        withTransaction: async (callback: () => Promise<unknown>) => {
          callbacks++
          if (retry) {
            try {
              await callback()
            } catch {
              /* Simulate a driver retry. */
            }
            callbacks++
          }
          const result = await callback()
          committed++
          return result
        },
        endSession: async () => {
          ended++
        },
      }
    },
  } as unknown as MongoClient
  return {
    service: createMongoDBService(db, client),
    state: () => ({ sessions, ended, callbacks, committed }),
  }
}

describe('ORM transaction lifecycle', () => {
  it('rejects standalone before invoking application code or opening a session', async () => {
    const { service, state } = fakeConnection(false)
    let invoked = false
    await expect(
      service.transaction(async () => {
        invoked = true
      })
    ).rejects.toMatchObject({
      code: 'unsupported',
    })
    expect(invoked).toBe(false)
    expect(state().sessions).toBe(0)
  })

  it('returns the callback result and ends its session', async () => {
    const { service, state } = fakeConnection(true)
    expect(await service.transaction(async () => ({ value: 42 }))).toEqual({ value: 42 })
    expect(state()).toEqual({ sessions: 1, ended: 1, callbacks: 1, committed: 1 })
  })

  it('preserves application errors and always ends the session', async () => {
    const { service, state } = fakeConnection(true)
    const error = new Error('application failure')
    await expect(
      service.transaction(async () => {
        throw error
      })
    ).rejects.toBe(error)
    expect(state()).toEqual({ sessions: 1, ended: 1, callbacks: 1, committed: 0 })
  })

  it('expires the handle of a retried callback before creating its replacement', async () => {
    const { service, state } = fakeConnection(true, true)
    let previous: DBTransaction | undefined
    await service.transaction(async (tx) => {
      if (!previous) {
        previous = tx
        throw new Error('retry')
      }
      await expect(previous.versions.get('unused')).rejects.toMatchObject({ code: 'closed' })
    })
    expect(state()).toEqual({ sessions: 1, ended: 1, callbacks: 2, committed: 1 })
  })

  it('aborts even when a nested transaction error is caught', async () => {
    const { service, state } = fakeConnection(true)
    await expect(
      service.transaction(async () => {
        await service.transaction(async () => 1).catch(() => undefined)
      })
    ).rejects.toMatchObject({ code: 'nested' })
    expect(state().committed).toBe(0)
    expect(state().sessions).toBe(1)
    expect(state().ended).toBe(1)
  })
})
