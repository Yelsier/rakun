import { inManagerSpace } from '../../../tenants/context'
import type { z } from 'zod'
import type {
  listDomainEventsInput,
  listDomainEventsOutput,
} from '../../../schemas/manager/domainEvents'
import type { RakunRequestContext } from '../../context'
import { getEventService } from '../../../events'
import { getMongoService } from '../../../orm'
import { checkPermissions } from '../../utils/checkPermissions'
import { readableExecutionResource } from './schedules'

const listDomainEventsHandlerImpl = async ({
  ctx,
  input,
}: {
  ctx: RakunRequestContext
  input: z.infer<typeof listDomainEventsInput>
}): Promise<z.infer<typeof listDomainEventsOutput>> => {
  checkPermissions(ctx.getUser(), ['system.eventLog.read'])
  const enabled = getEventService().mode === 'durable'
  if (!enabled) return { enabled, items: [] }
  const db = await getMongoService()
  const rows = await db.events.listEvents({
    type: input.type,
    resource: input.resource,
    correlationId: input.correlationId,
    from: input.from ? new Date(input.from) : undefined,
    to: input.to ? new Date(input.to) : undefined,
    before: input.cursor ? { at: new Date(input.cursor.at), id: input.cursor.id } : undefined,
    limit: 50,
  })
  const items: z.infer<typeof listDomainEventsOutput>['items'] = []
  for (const event of rows) {
    if (!(await readableExecutionResource(ctx, event))) continue
    // Domain payloads can contain private subscription inputs. Return metadata only.
    items.push({
      id: event.id,
      type: event.type,
      version: event.version,
      occurredAt: event.occurredAt.toISOString(),
      actor: event.actor,
      resource: event.resource,
      correlationId: event.correlationId,
      causationId: event.causationId,
    })
  }
  return {
    enabled,
    items,
    nextCursor:
      rows.length === 50 ? { at: rows[49].occurredAt.toISOString(), id: rows[49].id } : undefined,
  }
}

export const listDomainEventsHandler = inManagerSpace(listDomainEventsHandlerImpl)
