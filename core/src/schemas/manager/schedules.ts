import { z } from 'zod'

const instant = z.string().datetime({ offset: true })
const id = z.string().min(1).max(200)
const reference = z.object({ type: id, id: id.optional() })
export const managerScheduleState = z.enum(['active', 'paused', 'completed', 'cancelled'])
export const managerJobState = z.enum([
  'pending',
  'running',
  'completed',
  'failed',
  'cancelled',
  'skipped',
])
export const integratedScheduleAction = z.enum(['publish', 'withdraw', 'backup'])
export const managerScheduleTarget = z.object({
  contentType: id,
  documentId: id,
  routeKey: id.optional(),
  languageCodes: z.array(id).min(1).max(100).optional(),
  withdrawalScope: z.literal('document').optional(),
})
export const managerScheduleTrigger = z.union([
  z.object({ at: instant }).strict(),
  z
    .object({
      cron: z.string().min(1).max(200),
      startAt: instant.optional(),
      endAt: instant.optional(),
    })
    .strict(),
])
export const saveScheduleInput = z
  .object({
    id: id.optional(),
    revision: z.number().int().positive().optional(),
    action: integratedScheduleAction,
    target: managerScheduleTarget.optional(),
    contentTypes: z.array(id).max(200).optional(),
    trigger: managerScheduleTrigger,
    timezone: z.string().min(1).max(100).optional(),
    timing: z
      .union([
        z.object({ mode: z.literal('from') }),
        z.object({
          mode: z.literal('window'),
          durationMs: z.number().int().positive().max(31_536_000_000),
        }),
      ])
      .optional(),
    overlap: z.enum(['skip', 'wait']).optional(),
    /** A linked, one-off publication window. */
    withdrawAt: instant.optional(),
  })
  .refine((value) => Boolean(value.id) === Boolean(value.revision), { path: ['revision'] })

export const listSchedulesInput = z
  .object({
    afterId: id.optional(),
    resource: reference.optional(),
    type: id.optional(),
    states: z.array(managerScheduleState).max(4).optional(),
    from: instant,
    to: instant,
  })
  .refine(
    (value) => {
      const duration = Date.parse(value.to) - Date.parse(value.from)
      return duration >= 0 && duration <= 93 * 86_400_000
    },
    { path: ['to'] }
  )

export const managerScheduleRecord = z.object({
  id,
  revision: z.number(),
  type: id,
  state: managerScheduleState,
  timezone: z.string(),
  trigger: managerScheduleTrigger,
  timing: z.union([
    z.object({ mode: z.literal('from') }),
    z.object({ mode: z.literal('window'), durationMs: z.number() }),
  ]),
  overlap: z.enum(['skip', 'wait']),
  persistent: z.boolean(),
  resource: reference.optional(),
  correlationId: z.string().optional(),
  nextAt: instant.optional(),
  createdAt: instant,
  updatedAt: instant,
  editable: z.boolean(),
  target: managerScheduleTarget.optional(),
  contentTypes: z.array(z.string()).optional(),
  manageable: z.boolean(),
  reactivatable: z.boolean(),
})
export const listSchedulesOutput = z.object({
  enabled: z.boolean(),
  timezone: z.string(),
  items: z.array(managerScheduleRecord),
  nextCursor: z.string().optional(),
  occurrences: z.array(z.object({ id, scheduleId: id, scheduledAt: instant })),
  forecastTruncated: z.boolean(),
})
export const saveScheduleOutput = z.object({ ids: z.array(id) })
export const changeScheduleInput = z
  .object({
    id,
    revision: z.number().int().positive(),
    action: z.enum(['pause', 'resume', 'cancel', 'delete', 'reactivate']),
    at: instant.optional(),
  })
  .refine((value) => value.at === undefined || value.action === 'reactivate', { path: ['at'] })
export const jobCursor = z.object({ at: instant, id })
export const listJobsInput = z.object({
  cursor: jobCursor.optional(),
  resource: reference.optional(),
  type: id.optional(),
  states: z.array(managerJobState).max(6).optional(),
  scheduleId: id.optional(),
  eventId: id.optional(),
  correlationId: id.optional(),
  id: id.optional(),
  from: instant.optional(),
  to: instant.optional(),
})
const json: z.ZodType<import('../../events/types').JsonValue> = z.lazy(() =>
  z.union([
    z.null(),
    z.string(),
    z.number().finite(),
    z.boolean(),
    z.array(json),
    z.record(z.string(), json),
  ])
)
export const managerJobRecord = z.object({
  timezone: z.string(),
  manageable: z.boolean(),
  id,
  type: id,
  state: managerJobState,
  scheduledAt: instant,
  availableAt: instant,
  startedAt: instant.optional(),
  finishedAt: instant.optional(),
  resource: reference.optional(),
  correlationId: z.string().optional(),
  scheduleId: id.optional(),
  persistent: z.boolean(),
  errorCode: z.string().optional(),
  result: json.optional(),
  delayMs: z.number(),
  attempts: z.array(
    z.object({
      number: z.number(),
      startedAt: instant,
      finishedAt: instant.optional(),
      outcome: z.enum(['completed', 'failed', 'expired', 'skipped']).optional(),
      code: z.string().optional(),
    })
  ),
})
export const listJobsOutput = z.object({
  items: z.array(managerJobRecord),
  nextCursor: jobCursor.optional(),
  health: z.object({
    lastActivatedAt: instant.optional(),
    lastFailureAt: instant.optional(),
    oldestPendingAgeMs: z.number(),
    pending: z.number(),
    failed: z.number(),
  }),
})
export const changeJobInput = z.object({ id, action: z.enum(['cancel', 'retry']) })
export const changeJobOutput = z.object({ changed: z.boolean() })
export type SaveScheduleInput = z.infer<typeof saveScheduleInput>
export type ListSchedulesInput = z.infer<typeof listSchedulesInput>
export type ListSchedulesOutput = z.infer<typeof listSchedulesOutput>
export type ListJobsInput = z.infer<typeof listJobsInput>
export type ListJobsOutput = z.infer<typeof listJobsOutput>
