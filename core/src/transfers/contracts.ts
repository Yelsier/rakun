import { z } from 'zod'
import { defineOperationContract } from '../api/operations/types'

const id = z.string().regex(/^[a-f\d]{24}$/i)
export const transferOwner = z.object({ type: z.enum(['user', 'tenant']), id })
export const transferManifestEntry = z.object({
  contentType: z.string(),
  sourceId: id,
  destinationId: id,
  action: z.enum(['move', 'copy']),
})
export const transferSummary = z.object({
  id,
  contentType: z.string(),
  familyId: id,
  tenantId: id.optional(),
  destinationTenantId: id.nullable().optional(),
  manifest: z.array(transferManifestEntry).optional(),
  requestedBy: id,
  recipient: transferOwner,
  sourceOwner: transferOwner,
  status: z.enum(['pending', 'accepted', 'invalidated', 'cancelled', 'declined']),
  version: z.string(),
  documentIds: z.array(id),
  createdAt: z.string(),
  resolvedAt: z.string().optional(),
  acceptedBy: id.optional(),
})
const proposalId = z.object({ id })
export const transferOperationContracts = () => ({
  'manager.transfers.capabilities': defineOperationContract({
    access: 'auth',
    kind: 'query',
    method: 'get',
    output: z.object({ acceptance: z.boolean(), types: z.array(z.string()) }),
  }),
  'manager.transfers.request': defineOperationContract({
    access: 'auth',
    kind: 'mutation',
    method: 'post',
    input: z.object({
      id,
      contentType: z.string(),
      documentId: id,
      recipient: transferOwner,
      // Omission preserves the existing same-space ownership workflow.
      destinationTenantId: id.nullable().optional(),
    }),
    output: transferSummary,
  }),
  'manager.transfers.list': defineOperationContract({
    access: 'auth',
    kind: 'query',
    method: 'post',
    input: z
      .object({ before: id.optional(), limit: z.number().int().min(1).max(100).default(30) })
      .default({ limit: 30 }),
    output: z.object({ items: z.array(transferSummary), nextCursor: id.optional() }),
  }),
  'manager.transfers.get': defineOperationContract({
    access: 'auth',
    kind: 'query',
    method: 'post',
    input: proposalId,
    output: z.object({
      proposal: transferSummary,
      documents: z.array(z.record(z.string(), z.unknown())),
      canAccept: z.boolean(),
      canCancel: z.boolean(),
      canDecline: z.boolean(),
    }),
  }),
  'manager.transfers.accept': defineOperationContract({
    access: 'auth',
    kind: 'mutation',
    method: 'post',
    input: z.object({ id, version: z.string().min(1) }),
    output: transferSummary,
  }),
  'manager.transfers.cancel': defineOperationContract({
    access: 'auth',
    kind: 'mutation',
    method: 'post',
    input: proposalId,
    output: transferSummary,
  }),
  'manager.transfers.decline': defineOperationContract({
    access: 'auth',
    kind: 'mutation',
    method: 'post',
    input: proposalId,
    output: transferSummary,
  }),
})
