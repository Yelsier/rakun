import { AsyncLocalStorage } from 'node:async_hooks'
import { getEventService, hasEventService } from '../events'
import { getEventLogService, hasEventLogService } from '../eventLog'
import { Logger } from '../lib/Logger'
import type { EventMetadata } from '../events/types'
import type { RakunRequestContext } from '../api/context'
import { setApiCorrelationId } from '../api/operations/apiEventLog'
import { OperationLifecycle } from './events'

const operationContext = new AsyncLocalStorage<EventMetadata>()

export const withOperationContext = <T>(
  ctx: RakunRequestContext | undefined,
  run: () => Promise<T>
) => {
  const header = ctx?.req?.headers?.['x-correlation-id'] ?? ctx?.req?.headers?.['x-request-id']
  const correlationId = (Array.isArray(header) ? header[0] : header) ?? crypto.randomUUID()
  if (ctx) setApiCorrelationId(ctx, correlationId)
  return operationContext.run(
    {
      correlationId,
      actor: ctx?.user?._id ? { type: 'manager-user', id: ctx.user._id } : { type: 'anonymous' },
    },
    run
  )
}

export const observeOperation = async <T>(
  operation: string,
  run: () => Promise<T>,
  metadata: EventMetadata = {}
): Promise<T> => {
  const context = {
    correlationId: crypto.randomUUID(),
    ...metadata,
    ...operationContext.getStore(),
  }
  const phase = async (value: 'attempted' | 'succeeded' | 'failed') => {
    if (hasEventService()) {
      await getEventService().transaction(async ({ emit }) => {
        await emit(OperationLifecycle, { operation, phase: value }, context)
      })
    } else if (hasEventLogService()) {
      await getEventLogService().record({
        type: `${operation}.${value}`,
        category: 'system',
        outcome: value === 'failed' ? 'failure' : value === 'attempted' ? 'pending' : 'success',
        ...context,
      })
    }
  }
  await phase('attempted')
  let result: T
  try {
    result = await run()
  } catch (error) {
    try {
      await phase('failed')
    } catch {
      Logger.error('Could not persist operation failure', { operation })
    }
    throw error
  }
  await phase('succeeded')
  return result
}

export const observeSecurityCommand =
  <A extends { ctx?: RakunRequestContext }, R>(
    operation: string,
    command: (args: A) => Promise<R>
  ) =>
  (args: A): Promise<R> =>
    withOperationContext(args.ctx, () => observeOperation(operation, () => command(args)))
