import { getSpaceContext, inManagerSpace, withManagerSpace } from '../tenants/context'
import { z } from 'zod'
import { defineTask, PermanentTaskError, SkipTaskError } from './definitions'
import { getEventService } from './index'
import { scheduleInstant, scheduleOccurrenceId, type ScheduleOptions } from './schedules'
import type { TaskContext, JsonValue } from './types'
import type { RakunRequestContext } from '../api/context'
import type { DBService, DBTransaction } from '../orm/dbService'
import { ManagerUser, ManagerRole, RouteLocaleVariant } from '../internal-content-types'
import type { ManagerUserSchema } from '../internal-content-types/ManagerUser'
import { getRelationId, getDocumentRevisionToken } from '../api/utils/reviews'
import { checkPermissions } from '../api/utils/checkPermissions'
import { checkOwnership } from '../api/utils/checkOwnership'
import { requireContentType } from '../api/utils/requireContentType'
import { getAppErrorShape } from '../lib/errors'
import { promoteContentVersionHandler } from '../commands/manager/contentVersions'
import {
  getRouteForLocaleVariants,
  requireLanguagesByCode,
} from '../commands/manager/localeVariants'
import { runDomainCommand } from '../commands/run'
import { getCommandScope } from '../commands/context'

const target = z.object({
  tenantId: z
    .string()
    .regex(/^[a-f\d]{24}$/i)
    .optional(),
  contentType: z.string().min(1),
  documentId: z.string().min(1),
  routeKey: z.string().min(1).optional(),
  languageCodes: z.array(z.string().min(1)).min(1).optional(),
  withdrawalScope: z.literal('document').optional(),
})
const assignment = z.object({
  id: z.string(),
  token: z.string(),
  languageId: z.string(),
  routeId: z.string(),
})
type Target = z.infer<typeof target>

/** Resolve the live user and role, never the permissions captured when scheduling. */
const actorContext = async (
  db: DBTransaction | DBService,
  context: TaskContext
): Promise<RakunRequestContext> => {
  if (context.job.actor?.type !== 'manager-user' || !context.job.actor.id)
    throw new PermanentTaskError('schedule.actor_missing')
  const user = await db.find(ManagerUser, { _id: context.job.actor.id })
  const roleId = user && getRelationId(user.role)
  const role =
    getSpaceContext()?.user.role ?? (roleId ? await db.find(ManagerRole, { _id: roleId }) : null)
  if (!user || !role) throw new PermanentTaskError('schedule.actor_missing')
  const resolved = { ...user, role } as unknown as ManagerUserSchema
  return {
    tenantId: (context.job.input as { tenantId?: string }).tenantId,
    user: resolved,
    getUser: () => resolved,
    req: { headers: { 'x-correlation-id': context.job.correlationId ?? context.job.id } },
  }
}

const safeConflict = async <T>(run: () => Promise<T>): Promise<T> => {
  try {
    return await run()
  } catch (error) {
    const app = getAppErrorShape(error)
    if (app) throw new PermanentTaskError(`schedule.${app.key.toLowerCase()}`)
    throw error
  }
}

const checkExecution = async (db: DBTransaction, context: TaskContext) => {
  // Fence stale/expired owners inside the same transaction as the business write.
  const job = await db.events.getJob(context.job.id)
  if (
    !job ||
    job.state !== 'running' ||
    job.owner !== context.job.owner ||
    !job.leaseUntil ||
    job.leaseUntil <= new Date()
  )
    throw new SkipTaskError('schedule.execution_expired')
  if (job.deadline && job.deadline <= new Date()) throw new SkipTaskError('window.expired')
  if (job.scheduleId) {
    const schedule = await db.events.getSchedule(job.scheduleId)
    if (
      !schedule ||
      schedule.revision !== job.scheduleRevision ||
      ['cancelled', 'paused'].includes(schedule.state)
    )
      throw new SkipTaskError('schedule.changed')
  }
  // A write ensures that a concurrent lease recovery conflicts with this transaction.
  if (
    !(await db.events.renew({
      id: job.id,
      owner: job.owner!,
      now: new Date(),
      leaseUntil: job.leaseUntil,
    }))
  )
    throw new SkipTaskError('schedule.execution_expired')
}

const assignmentRecords = async (db: DBTransaction, input: Target) => {
  if (input.withdrawalScope === 'document')
    return (
      await db.list(RouteLocaleVariant, {
        filter: { contentType: input.contentType, documentId: input.documentId },
        options: { limit: 'all' },
      })
    ).items
  if (!input.languageCodes?.length) return []
  const { route } = await getRouteForLocaleVariants(input)
  const { selected } = await requireLanguagesByCode(input.languageCodes)
  const items = (
    await db.list(RouteLocaleVariant, {
      filter: {
        routeId: route._id,
        documentId: input.documentId,
        languageId: { $in: selected.map((item) => item._id) },
      },
      options: { limit: 'all' },
    })
  ).items
  return items
}
const assigned = async (db: DBTransaction, input: Target) => {
  return (await assignmentRecords(db, input))
    .filter((item) => item.assignmentToken)
    .map((item) => ({
      id: item._id,
      token: item.assignmentToken!,
      routeId: item.routeId,
      languageId: item.languageId,
    }))
}

const editorial = async (
  context: TaskContext,
  run: (db: DBTransaction, ctx: RakunRequestContext) => Promise<JsonValue>
) => {
  if (getEventService().mode !== 'durable')
    throw new PermanentTaskError('schedule.durable_required')
  // The domain scope resolves the actor again inside the transaction below.
  const initial = await actorContext(context.db, context)
  return safeConflict(() =>
    runDomainCommand(initial, async (db) => {
      const receipt = await db.events.getTaskEffect(context.job.id)
      if (receipt !== null) return receipt
      await checkExecution(db, context)
      const ctx = await actorContext(db, context)
      getCommandScope()!.scheduleDecision = 'keep'
      getCommandScope()!.afterPrepare.push(async () => {
        await checkExecution(db, context)
      })
      const result = await run(db, ctx)
      await db.events.saveTaskEffect(context.job.id, result)
      return result
    })
  )
}

export const PublishContentTask = defineTask({
  type: 'rakun.content.publish',
  version: 1,
  schema: target,
  resource: (input) => ({ type: input.contentType, id: input.documentId }),
  run: (input, context) =>
    editorial(context, async (db, ctx): Promise<JsonValue> => {
      const ct = requireContentType(input.contentType)
      const document = await db.find(ct, { _id: input.documentId })
      if (!document) throw new SkipTaskError('content.deleted')
      if (document._trashed) throw new SkipTaskError('content.trashed')
      await promoteContentVersionHandler({ input, ctx })
      const saved = await db.get(ct, input.documentId)
      return {
        documentId: input.documentId,
        revision: getDocumentRevisionToken(saved),
        assignments: await assigned(db, input),
      }
    }),
})

export const WithdrawContentTask = defineTask({
  type: 'rakun.content.withdraw',
  version: 1,
  schema: target.extend({
    publicationJobId: z.string().optional(),
    assignments: z.array(assignment).optional(),
    revision: z.string().optional(),
  }),
  resource: (input) => ({ type: input.contentType, id: input.documentId }),
  run: (input, context) =>
    editorial(context, async (db, ctx): Promise<JsonValue> => {
      const ct = requireContentType(input.contentType)
      await checkOwnership({ ctx, contentType: ct, id: input.documentId, permission: 'updateAny' })
      const document = await db.get(ct, input.documentId)
      let expected = { assignments: input.assignments, revision: input.revision }
      if (input.publicationJobId) {
        const effect = await db.events.getTaskEffect(input.publicationJobId)
        if (!effect) {
          const publication = await db.events.getJob(input.publicationJobId)
          if (publication && ['pending', 'running'].includes(publication.state))
            throw new Error('Publication not finished')
          throw new SkipTaskError('publication.not_completed')
        }
        const parsed = z
          .object({
            documentId: z.literal(input.documentId),
            assignments: z.array(assignment),
            revision: z.string(),
          })
          .parse(effect)
        expected = parsed
      }
      if (document._trashed) throw new SkipTaskError('content.trashed')
      if (input.languageCodes?.length && input.withdrawalScope !== 'document') {
        if (!expected.assignments?.length) throw new SkipTaskError('assignment.replaced')
        const current = await assigned(db, input)
        let removed = 0
        for (const previous of expected.assignments) {
          const match = current.find(
            (item) =>
              item.id === previous.id &&
              item.token === previous.token &&
              item.languageId === previous.languageId &&
              item.routeId === previous.routeId
          )
          if (!match) continue
          await db.delete(RouteLocaleVariant, { _id: match.id, documentId: input.documentId })
          removed++
        }
        if (!removed) throw new SkipTaskError('assignment.replaced')
        // A document without any remaining publication must not still appear published.
        if (
          ct.documentVisibility &&
          !(await db.find(RouteLocaleVariant, { documentId: input.documentId }))
        )
          await db.update(
            ct,
            input.documentId,
            { _visibility: 'draft' },
            { actorId: ctx.getUser()._id }
          )
        return { removed }
      }
      // Route publications are guarded by assignment identity, so confirmed content
      // edits can keep their dates without withdrawing a later replacement.
      const current =
        input.withdrawalScope === 'document' && expected.assignments?.length
          ? await assigned(db, input)
          : []
      const matchesPublication =
        input.withdrawalScope === 'document' && expected.assignments?.length
          ? current.length > 0 &&
            current.every((item) =>
              expected.assignments!.some(
                (previous) =>
                  previous.id === item.id &&
                  previous.token === item.token &&
                  previous.languageId === item.languageId &&
                  previous.routeId === item.routeId
              )
            )
          : expected.revision !== undefined &&
            getDocumentRevisionToken(document) === expected.revision
      if (
        !ct.documentVisibility ||
        !matchesPublication ||
        !['published', 'hidden'].includes(document._visibility as string)
      )
        throw new SkipTaskError('content.replaced')
      await db.update(
        ct,
        input.documentId,
        { _visibility: 'draft' },
        { actorId: ctx.getUser()._id }
      )
      return { withdrawn: true }
    }),
})

export const CreateBackupTask = defineTask({
  type: 'rakun.backup.create',
  version: 1,
  persistent: true,
  schema: z.object({ contentTypes: z.array(z.string()).optional() }),
  run: async (input, context) =>
    safeConflict(async () => {
      const ctx = await actorContext(context.db, context)
      checkPermissions(ctx.getUser(), ['content.Backup.updateAny'])
      const backup = await context.db.backups.create({
        ...input,
        actorId: ctx.getUser()._id,
        idempotencyKey: context.idempotencyKey,
      })
      return { backupId: backup._id, documentCount: backup.documentCount }
    }),
})

export const builtinTasks = [PublishContentTask, WithdrawContentTask, CreateBackupTask]

/** Captures the current variant/assignment identity for an independent withdrawal. */
export const scheduleContentWithdrawal = async (options: {
  ctx: RakunRequestContext
  input: Target
  schedule: Omit<ScheduleOptions, 'actor' | 'resource'>
}) => {
  const input = await captureWithdrawalTarget(options.ctx, options.input)
  return getEventService().schedules.create(WithdrawContentTask, input, {
    ...options.schedule,
    tenantId: getSpaceContext()?.tenantId ?? options.ctx.tenantId,
    actor: { type: 'manager-user', id: options.ctx.getUser()._id },
  })
}

/** Internal manager helper for creating or replacing independent withdrawals. */
const captureWithdrawalTargetImpl = async (ctx: RakunRequestContext, input: Target) => {
  const options = { ctx, input }
  const expected = await runDomainCommand(options.ctx, async (db) => {
    const ct = requireContentType(options.input.contentType)
    await checkOwnership({
      ctx: options.ctx,
      contentType: ct,
      id: options.input.documentId,
      permission: 'updateAny',
    })
    const document = await db.get(ct, options.input.documentId)
    // Legacy assignments acquire a stable identity before it is captured.
    if (options.input.languageCodes?.length || options.input.withdrawalScope === 'document') {
      const items = await assignmentRecords(db, options.input)
      for (const item of items)
        if (!item.assignmentToken)
          await db.update(RouteLocaleVariant, item._id, { assignmentToken: crypto.randomUUID() })
    }
    return {
      assignments: await assigned(db, options.input),
      revision: getDocumentRevisionToken(document),
    }
  })
  return {
    ...input,
    ...((getSpaceContext()?.tenantId ?? ctx.tenantId)
      ? { tenantId: getSpaceContext()?.tenantId ?? ctx.tenantId }
      : {}),
    ...expected,
  }
}

/** Trusted server helper; manager authorization/screens are provided separately. */
const schedulePublicationWindowImpl = async (options: {
  ctx: RakunRequestContext
  input: Target
  startAt: Date
  endAt: Date
  timezone?: string
}) => {
  const startAt = scheduleInstant(options.startAt)
  const endAt = scheduleInstant(options.endAt)
  if (endAt <= startAt) throw new Error('Publication window must end after it starts')
  const service = getEventService()
  const id = crypto.randomUUID()
  const metadata = {
    tenantId: getSpaceContext()?.tenantId ?? options.ctx.tenantId,
    correlationId: crypto.randomUUID(),
    actor: { type: 'manager-user', id: options.ctx.getUser()._id },
    resource: { type: options.input.contentType, id: options.input.documentId },
    ...(options.timezone ? { timezone: options.timezone } : {}),
    group: `content:${options.input.contentType}:${options.input.documentId}`,
    overlap: 'wait' as const,
  }
  // Check permissions now as well as when each action executes.
  await checkOwnership({
    ctx: options.ctx,
    contentType: requireContentType(options.input.contentType),
    id: options.input.documentId,
    permission: 'updateAny',
  })
  return service.schedules.createPair(
    {
      task: PublishContentTask,
      input: {
        ...options.input,
        ...((getSpaceContext()?.tenantId ?? options.ctx.tenantId)
          ? { tenantId: (getSpaceContext()?.tenantId ?? options.ctx.tenantId)! }
          : {}),
      },
      options: {
        ...metadata,
        id,
        trigger: { at: startAt },
        timing: { mode: 'window', durationMs: endAt.getTime() - startAt.getTime() },
      },
    },
    {
      task: WithdrawContentTask,
      input: {
        ...options.input,
        ...((getSpaceContext()?.tenantId ?? options.ctx.tenantId)
          ? { tenantId: (getSpaceContext()?.tenantId ?? options.ctx.tenantId)! }
          : {}),
        publicationJobId: scheduleOccurrenceId(id, startAt),
      },
      options: { ...metadata, trigger: { at: endAt } },
    }
  )
}

export const captureWithdrawalTarget = (ctx: RakunRequestContext, input: Target) =>
  withManagerSpace(ctx, (scoped) => captureWithdrawalTargetImpl(scoped, input))
export const schedulePublicationWindow = inManagerSpace(schedulePublicationWindowImpl)
