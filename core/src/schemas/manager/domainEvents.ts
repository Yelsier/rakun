import { z } from 'zod'
import { eventLogReference } from './eventLogs'

const id = z.string().min(1).max(200)
export const domainEventCursor = z.object({ at: z.iso.datetime(), id })
export const listDomainEventsInput = z.object({
  type: id.optional(),
  correlationId: id.optional(),
  resource: z.object({ type: id, id: id.optional() }).optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  cursor: domainEventCursor.optional(),
})
export const managerDomainEvent = z.object({
  id,
  type: id,
  version: z.number().int().positive(),
  occurredAt: z.iso.datetime(),
  actor: eventLogReference.optional(),
  resource: eventLogReference.optional(),
  correlationId: z.string().optional(),
  causationId: z.string().optional(),
})
export const listDomainEventsOutput = z.object({
  enabled: z.boolean(),
  items: z.array(managerDomainEvent),
  nextCursor: domainEventCursor.optional(),
})
