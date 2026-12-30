import { describe, expect, test } from 'bun:test'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { createManagerQueryOptions } from '@/client/react'
import { createManagerClient, type ManagerRequestFn } from '@/client/request'
import type { ManagerOperationOutput } from '@/client/operations'
import { proposalQueryOptions } from './proposal-query'

const id = '111111111111111111111111'
const proposal = (
  status: 'pending' | 'cancelled'
): ManagerOperationOutput<'manager.transfers.get'> => ({
  proposal: {
    id,
    contentType: 'Article',
    familyId: id,
    requestedBy: id,
    recipient: { type: 'user', id },
    sourceOwner: { type: 'user', id },
    status,
    version: 'reviewed',
    documentIds: [id],
    createdAt: new Date().toISOString(),
  },
  documents: [],
  canAccept: false,
  canCancel: status === 'pending',
  canDecline: false,
})

const observe = (request: ManagerRequestFn) => {
  const queryClient = new QueryClient()
  const client = createManagerClient(request)
  const observer = new QueryObserver(queryClient, {
    ...createManagerQueryOptions(
      client,
      'manager.transfers.get',
      { id },
      {
        consumeSignal: proposalQueryOptions.consumeSignal,
      }
    ),
    ...proposalQueryOptions,
    retryDelay: 0,
    gcTime: Infinity,
  })
  const unsubscribe = observer.subscribe(() => {})
  return {
    queryClient,
    observer,
    unsubscribe,
    close: () => {
      unsubscribe()
      queryClient.clear()
    },
  }
}

describe('transfer proposal reads', () => {
  for (const error of [
    { key: 'AUTH_REQUIRED', cause: {} },
    { key: 'FORBIDDEN', cause: {} },
    { key: 'NOT_FOUND', cause: {} },
    { status: 401 },
    { status: 403 },
    { status: 404 },
  ]) {
    test(`stops background requests after ${JSON.stringify(error)} and allows explicit retry`, async () => {
      let requests = 0
      let allowed = false
      const read = observe((async () => {
        requests++
        if (!allowed) throw error
        return proposal('pending')
      }) as ManagerRequestFn)
      try {
        expect((await read.observer.refetch()).isError).toBe(true)
        expect(requests).toBe(1)
        expect(read.observer.getCurrentQuery().isActive()).toBe(false)
        await read.queryClient.invalidateQueries()
        read.observer.getCurrentQuery().onFocus()
        read.observer.getCurrentQuery().onOnline()
        await Promise.resolve()
        expect(requests).toBe(1)
        allowed = true
        expect((await read.observer.refetch()).data?.proposal.status).toBe('pending')
        expect(requests).toBe(2)
        expect(read.observer.getCurrentQuery().isActive()).toBe(true)
      } finally {
        read.close()
      }
    })
  }

  test('stops polling and focus refreshes after cancellation, but rechecks access when reopened', async () => {
    let status: 'pending' | 'cancelled' = 'pending'
    let requests = 0
    const read = observe((async () => {
      requests++
      return proposal(status)
    }) as ManagerRequestFn)
    try {
      await read.observer.refetch()
      const query = read.observer.getCurrentQuery()
      expect(proposalQueryOptions.refetchInterval(query)).toBe(10_000)
      status = 'cancelled'
      await read.queryClient.invalidateQueries()
      expect(read.observer.getCurrentResult().data?.proposal.status).toBe('cancelled')
      expect(proposalQueryOptions.refetchInterval(query)).toBe(false)
      query.onFocus()
      query.onOnline()
      await Promise.resolve()
      expect(requests).toBe(2)
      read.unsubscribe()
      const reopened = new QueryObserver(read.queryClient, read.observer.options)
      const stop = reopened.subscribe(() => {})
      try {
        await reopened.refetch({ cancelRefetch: false })
        expect(requests).toBe(3)
      } finally {
        stop()
      }
    } finally {
      read.close()
    }
  })

  test('cancels the in-flight transport when leaving the details view', async () => {
    let signal: AbortSignal | undefined
    const read = observe((async (_name, _input, options) => {
      signal = options?.signal
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal?.reason), { once: true })
      })
    }) as ManagerRequestFn)
    try {
      await Promise.resolve()
      expect(signal).toBeDefined()
      expect(signal?.aborted).toBe(false)
      read.unsubscribe()
      expect(signal?.aborted).toBe(true)
      expect(read.observer.getCurrentQuery().state.fetchStatus).toBe('idle')
    } finally {
      read.close()
    }
  })

  test('retains automatic retries for temporary transport failures', async () => {
    let requests = 0
    const read = observe((async () => {
      if (++requests === 1) throw new Error('Temporary outage')
      return proposal('pending')
    }) as ManagerRequestFn)
    try {
      expect((await read.observer.refetch()).data?.proposal.status).toBe('pending')
      expect(requests).toBe(2)
    } finally {
      read.close()
    }
  })
})
