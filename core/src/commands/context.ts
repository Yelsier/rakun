import { AsyncLocalStorage } from 'node:async_hooks'
import { getMongoService } from '../orm'
import type { DBService, DBTransaction } from '../orm/dbService'
import type { EventTransaction, EventMetadata } from '../events/types'
import type { RakunRequestContext } from '../api/context'

export type CommandScope = {
  db: DBTransaction
  transaction: EventTransaction
  metadata: EventMetadata
  reacting: boolean
  rebuildRoutes?: boolean
  notifications: NotificationRequest[]
  topics: Set<string>
  afterPrepare: Array<() => Promise<void>>
  scheduleDecision?: 'keep' | 'cancel'
}

export type NotificationRequest = {
  tenantId?: string
  userId: string
  authorId: string
  eventId: string
  kind:
    | 'comment_mention'
    | 'review_requested'
    | 'review_approved'
    | 'review_changes_requested'
    | 'review_feedback'
    | 'redirect_enable_requested'
  reviewId?: string
  contentType: string
  documentId: string
  text: string
}

export const commandStorage = new AsyncLocalStorage<CommandScope>()
export const getCommandScope = () => commandStorage.getStore()

// Only domain helpers opt into this scope. The root ORM keeps rejecting access
// from transaction callbacks, including callbacks supplied by applications.
export const getCommandDatabase = async (): Promise<DBService> =>
  (getCommandScope()?.db as DBService | undefined) ?? (await getMongoService())

export const commandMetadata = (ctx: RakunRequestContext): EventMetadata => {
  const headers = ctx.req?.headers
  const header = headers?.['x-correlation-id'] ?? headers?.['x-request-id']
  return {
    ...(ctx.tenantId ? { tenantId: ctx.tenantId } : {}),
    actor: { type: 'manager-user', id: ctx.getUser()._id },
    correlationId: (Array.isArray(header) ? header[0] : header) ?? crypto.randomUUID(),
  }
}

export const mapSequential = async <T, R>(
  values: readonly T[],
  callback: (value: T, index: number) => R | Promise<R>
): Promise<Awaited<R>[]> => {
  const result: Awaited<R>[] = []
  for (let index = 0; index < values.length; index++) {
    result.push(await callback(values[index], index))
  }
  return result
}

export const sequence = async <T extends readonly (() => unknown)[]>(
  operations: readonly [...T]
): Promise<{ [K in keyof T]: Awaited<ReturnType<T[K]>> }> => {
  const result: unknown[] = []
  for (const operation of operations) result.push(await operation())
  return result as { [K in keyof T]: Awaited<ReturnType<T[K]>> }
}
