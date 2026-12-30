import { getSpaceContext, inManagerSpace } from '../../../tenants/context'
import type { z } from 'zod'
import { getRakunBootstrapOptions } from '../../../bootstrapState'
import { getEventService, nextScheduleInstant, scheduleOccurrenceId } from '../../../events'
import type { TaskJob, TaskSchedule, ScheduleOptions } from '../../../events'
import {
  PublishContentTask,
  WithdrawContentTask,
  CreateBackupTask,
  scheduleContentWithdrawal,
  schedulePublicationWindow,
} from '../../../events/builtinTasks'
import { getMongoService } from '../../../orm'
import { getContentTypes } from '../../../lib/Registry'
import { getContentPermission } from '../../../lib/Permissions'
import { getAppErrorShape, throwAppError } from '../../../lib/errors'
import type {
  ListSchedulesInput,
  ListSchedulesOutput,
  SaveScheduleInput,
  ListJobsInput,
  ListJobsOutput,
  changeScheduleInput,
  changeJobInput,
} from '../../../schemas/manager/schedules'
import { managerScheduleTarget } from '../../../schemas/manager/schedules'
import { scheduleTimezone } from '../../../events/schedules'
import type { RakunRequestContext } from '../../context'
import { checkPermissions } from '../../utils/checkPermissions'
import { checkOwnership } from '../../utils/checkOwnership'
import { requireContentType } from '../../utils/requireContentType'
import { setApiCorrelationId, setApiSuccessEventData } from '../../operations/apiEventLog'

type Args<T> = { ctx: RakunRequestContext; input: T }
const durable = () => {
  const service = getEventService()
  if (service.mode !== 'durable') throwAppError('FEATURE_UNSUPPORTED', { feature: 'scheduling' })
  return service
}
const authorizeResource = async (
  ctx: RakunRequestContext,
  item: Pick<TaskJob, 'type' | 'resource'> & { input?: unknown; tenantId?: string },
  manage: boolean
) => {
  if (getSpaceContext() && String(item.tenantId ?? (item.input as { tenantId?: string } | undefined)?.tenantId ?? '') !== String(getSpaceContext()?.tenantId ?? '')) throwAppError('FORBIDDEN', { reason: 'Execution belongs to another space' })
  if (item.type === CreateBackupTask.type) {
    checkPermissions(ctx.getUser(), [
      manage ? 'content.Backup.updateAny' : 'content.Backup.readAny',
    ])
  }
  if (!item.resource) return
  const ct = getContentTypes().find((ct) => ct.name === item.resource!.type)
  if (!ct) return // Application-defined resources have no core content permission mapping.
  requireContentType(ct.name)
  const action = manage ? 'updateAny' : 'readAny'
  if (!item.resource.id) {
    const permission = getContentPermission(ct, action)
    if (permission) checkPermissions(ctx.getUser(), [permission])
    return
  }
  try {
    await checkOwnership({ ctx, contentType: ct, id: item.resource.id, permission: action })
  } catch (error) {
    // History remains visible to resource-wide readers after deletion.
    if (manage || getAppErrorShape(error)?.key !== 'NOT_FOUND') throw error
    const permission = getContentPermission(ct, 'readAny')
    if (permission) checkPermissions(ctx.getUser(), [permission])
  }
}
export const readableExecutionResource = async (
  ctx: RakunRequestContext,
  item: Pick<TaskJob, 'type' | 'resource'> & { input?: unknown; tenantId?: string },
  manage = false
) => {
  try {
    await authorizeResource(ctx, item, manage)
    return true
  } catch (error) {
    if (['FORBIDDEN', 'NOT_FOUND'].includes(getAppErrorShape(error)?.key ?? '')) return false
    throw error
  }
}
const linked = async (schedule: TaskSchedule) => {
  const input = schedule.input as Record<string, unknown>
  if (schedule.type === WithdrawContentTask.type) return typeof input.publicationJobId === 'string'
  if (schedule.type !== PublishContentTask.type || !('at' in schedule.trigger)) return false
  // An execution deadline alone does not make a publication a linked window.
  // Also recognize windows created by older server helpers without new metadata.
  const publicationJobId = scheduleOccurrenceId(schedule.id, schedule.trigger.at)
  const db = await getMongoService()
  let afterId: string | undefined
  for (;;) {
    const rows = await db.events.listSchedules({
      resource: schedule.resource,
      type: WithdrawContentTask.type,
      afterId,
      limit: 200,
      includeDeleted: true,
    })
    if (
      rows.some(
        (item) => (item.input as Record<string, unknown>).publicationJobId === publicationJobId
      )
    )
      return true
    if (rows.length < 200) return false
    afterId = rows[rows.length - 1].id
  }
}
const scheduleRecord = async (
  schedule: TaskSchedule
): Promise<ListSchedulesOutput['items'][number]> => {
  const target = managerScheduleTarget.safeParse(schedule.input)
  const backup = CreateBackupTask.schema.safeParse(schedule.input)
  const isLinked = await linked(schedule)
  return {
    id: schedule.id,
    revision: schedule.revision,
    type: schedule.type,
    state: schedule.state,
    timezone: schedule.timezone,
    timing: schedule.timing,
    overlap: schedule.overlap,
    persistent: schedule.persistent,
    resource: schedule.resource,
    correlationId: schedule.correlationId,
    createdAt: schedule.createdAt.toISOString(),
    updatedAt: schedule.updatedAt.toISOString(),
    nextAt: schedule.nextAt?.toISOString(),
    trigger:
      'at' in schedule.trigger
        ? { at: schedule.trigger.at.toISOString() }
        : {
            cron: schedule.trigger.cron,
            startAt: schedule.trigger.startAt?.toISOString(),
            endAt: schedule.trigger.endAt?.toISOString(),
          },
    editable:
      !isLinked &&
      [PublishContentTask.type, WithdrawContentTask.type, CreateBackupTask.type].includes(
        schedule.type
      ),
    manageable: false,
    reactivatable: !isLinked,
    ...(target.success &&
    [PublishContentTask.type, WithdrawContentTask.type].includes(schedule.type)
      ? { target: target.data }
      : {}),
    ...(schedule.type === CreateBackupTask.type && backup.success
      ? { contentTypes: backup.data.contentTypes }
      : {}),
  }
}

const listSchedulesHandlerImpl = async ({
  ctx,
  input,
}: Args<ListSchedulesInput>): Promise<ListSchedulesOutput> => {
  checkPermissions(ctx.getUser(), ['system.schedules.read'])
  const timezone = getRakunBootstrapOptions()?.eventSystem?.timezone ?? 'UTC'
  const result: ListSchedulesOutput = {
    enabled: getEventService().mode === 'durable',
    timezone,
    items: [],
    occurrences: [],
    forecastTruncated: false,
  }
  if (!result.enabled) return result
  const rows = await durable().schedules.list({
    afterId: input.afterId,
    resource: input.resource,
    type: input.type,
    states: input.states,
    limit: 50,
  })
  if (rows.length === 50) result.nextCursor = rows[rows.length - 1].id
  for (const schedule of rows) {
    if (!(await readableExecutionResource(ctx, schedule))) continue
    result.items.push({
      ...(await scheduleRecord(schedule)),
      manageable: await readableExecutionResource(ctx, schedule, true),
    })
    const from = new Date(input.from)
    const to = new Date(input.to)
    // Calendar entries come from definitions, independently of executor progress.
    let at = nextScheduleInstant(
      schedule.trigger,
      schedule.timezone,
      new Date(from.getTime() - 1),
      schedule.id
    )!
    let count = 0
    while (at && at <= to) {
      if (count++ >= 100 || result.occurrences.length >= 500) {
        result.forecastTruncated = true
        break
      }
      result.occurrences.push({
        id: scheduleOccurrenceId(schedule.id, at),
        scheduleId: schedule.id,
        scheduledAt: at.toISOString(),
      })
      at = nextScheduleInstant(schedule.trigger, schedule.timezone, at, schedule.id)!
    }
  }
  return result
}

const conflict = (): never => throwAppError('CONFLICT', { key: 'SCHEDULE_CHANGED' })
const safeChange = async <T>(run: () => Promise<T>) => {
  try {
    return await run()
  } catch (error) {
    if (
      error instanceof Error &&
      [
        'Schedule revision conflict',
        'Only active schedules can be paused',
        'Only paused schedules can be resumed',
        'Cancelled schedules cannot be edited',
        'Only cancelled schedules can be deleted',
        'Only cancelled schedules can be reactivated',
      ].includes(error.message)
    )
      conflict()
    if (
      error instanceof Error &&
      [
        'Reactivation requires a future schedule date',
        'Reactivation has no future occurrences',
      ].includes(error.message)
    )
      throwAppError('VALIDATION', { errors: [] })
    if (error instanceof Error && error.message === 'Schedule task unavailable')
      throwAppError('FEATURE_UNSUPPORTED', { feature: 'schedule.task' })
    throw error
  }
}

const saveScheduleHandlerImpl = async ({ ctx, input }: Args<SaveScheduleInput>) => {
  checkPermissions(ctx.getUser(), ['system.schedules.manage'])
  const service = durable()
  const current = input.id ? await service.schedules.get(input.id) : null
  if (input.id && (!current || current.revision !== input.revision || (await linked(current))))
    conflict()
  if (current) await authorizeResource(ctx, current, true)
  const taskType = {
    publish: PublishContentTask.type,
    withdraw: WithdrawContentTask.type,
    backup: CreateBackupTask.type,
  }[input.action]
  if (current && current.type !== taskType)
    throwAppError('FEATURE_UNSUPPORTED', { feature: 'schedule.taskTypeChange' })
  if (input.action !== 'backup' && !input.target) throwAppError('VALIDATION', { errors: [] })
  const target = input.target ? { ...managerScheduleTarget.parse(input.target), ...(getSpaceContext()?.tenantId ? { tenantId: getSpaceContext()!.tenantId! } : {}) } : undefined
  if (input.target && input.action !== 'backup') {
    const ct = requireContentType(input.target.contentType)
    if (!ct.documentVisibility)
      throwAppError('FEATURE_UNSUPPORTED', { feature: 'documentVisibility' })
    await checkOwnership({
      ctx,
      contentType: ct,
      id: input.target.documentId,
      permission: 'updateAny',
    })
  }
  if (input.action === 'backup') checkPermissions(ctx.getUser(), ['content.Backup.updateAny'])
  const trigger =
    'at' in input.trigger
      ? { at: new Date(input.trigger.at) }
      : {
          cron: input.trigger.cron,
          startAt: input.trigger.startAt ? new Date(input.trigger.startAt) : undefined,
          endAt: input.trigger.endAt ? new Date(input.trigger.endAt) : undefined,
        }
  const timezone = input.timezone ?? getRakunBootstrapOptions()?.eventSystem?.timezone ?? 'UTC'
  try {
    scheduleTimezone(timezone)
    nextScheduleInstant(trigger, timezone, new Date(), input.id)
  } catch {
    throwAppError('VALIDATION', { errors: [] })
  }
  const options: ScheduleOptions = {
    tenantId: getSpaceContext()?.tenantId,
    trigger,
    timezone,
    timing: input.timing,
    overlap: input.overlap,
    actor: { type: 'manager-user', id: ctx.getUser()._id },
    group:
      input.action === 'backup'
        ? 'project:backup'
        : `content:${input.target!.contentType}:${input.target!.documentId}`,
    correlationId: current?.correlationId ?? crypto.randomUUID(),
  }
  setApiCorrelationId(ctx, options.correlationId!)
  if (input.withdrawAt) {
    if (
      input.id ||
      input.action !== 'publish' ||
      !trigger.at ||
      new Date(input.withdrawAt) <= trigger.at
    )
      throwAppError('VALIDATION', { errors: [] })
    const pair = await schedulePublicationWindow({
      ctx,
      input: target!,
      startAt: trigger.at!,
      endAt: new Date(input.withdrawAt),
      timezone,
    })
    if (pair[0].correlationId) setApiCorrelationId(ctx, pair[0].correlationId)
    setApiSuccessEventData(ctx, { scheduleIds: pair.map((item) => item.id) })
    return { ids: pair.map((schedule) => schedule.id) }
  }
  if (input.action === 'withdraw') {
    // Capture assignment identities again when replacing an independent withdrawal.
    if (current) {
      // Capture using the same domain helper without leaving an orphan definition.
      const { captureWithdrawalTarget } = await import('../../../events/builtinTasks')
      const captured = await captureWithdrawalTarget(ctx, target!)
      const saved = await safeChange(() =>
        service.schedules.update(
          current.id,
          input.revision!,
          WithdrawContentTask,
          captured,
          options
        )
      )
      setApiSuccessEventData(ctx, { scheduleId: saved.id, revision: saved.revision })
      return { ids: [saved.id] }
    }
    const saved = await scheduleContentWithdrawal({ ctx, input: target!, schedule: options })
    setApiSuccessEventData(ctx, { scheduleId: saved.id, revision: saved.revision })
    return { ids: [saved.id] }
  }
  const save = async <T>(task: import('../../../events').TypedTaskDefinition<T>, data: T) => {
    const saved = await safeChange(() =>
      current
        ? service.schedules.update(current.id, input.revision!, task, data, options)
        : service.schedules.create(task, data, options)
    )
    setApiSuccessEventData(ctx, { scheduleId: saved.id, revision: saved.revision })
    return { ids: [saved.id] }
  }
  return input.action === 'backup'
    ? save(CreateBackupTask, input.contentTypes ? { contentTypes: input.contentTypes } : {})
    : save(PublishContentTask, target!)
}

const changeScheduleHandlerImpl = async ({
  ctx,
  input,
}: Args<z.infer<typeof changeScheduleInput>>) => {
  checkPermissions(ctx.getUser(), ['system.schedules.manage'])
  const service = durable()
  const current = await service.schedules.get(input.id)
  if (!current) throwAppError('NOT_FOUND', { resource: 'schedule', id: input.id })
  await authorizeResource(ctx, current, true)
  if (current.revision !== input.revision) conflict()
  if (['reactivate', 'delete'].includes(input.action) && current.state !== 'cancelled') conflict()
  if (current.correlationId) setApiCorrelationId(ctx, current.correlationId)
  setApiSuccessEventData(ctx, { scheduleId: current.id, action: input.action })
  if (input.action === 'reactivate') {
    if (await linked(current))
      throwAppError('FEATURE_UNSUPPORTED', { feature: 'schedule.linkedWindow' })
    const refreshedInput =
      current.type === WithdrawContentTask.type
        ? await (
            await import('../../../events/builtinTasks')
          ).captureWithdrawalTarget(ctx, managerScheduleTarget.parse(current.input))
        : current.input
    await safeChange(() =>
      service.schedules.reactivate(input.id, input.revision, {
        at: input.at ? new Date(input.at) : undefined,
        input: JSON.parse(JSON.stringify(refreshedInput)),
        actor: { type: 'manager-user', id: ctx.getUser()._id },
      })
    )
    return { changed: true }
  }
  await safeChange(() => service.schedules[input.action](input.id, input.revision))
  return { changed: true }
}
const listJobsHandlerImpl = async ({
  ctx,
  input,
}: Args<ListJobsInput>): Promise<ListJobsOutput> => {
  checkPermissions(ctx.getUser(), ['system.jobs.read'])
  const db = await getMongoService()
  const rows = input.id
    ? [await db.events.getJob(input.id)].filter((job): job is TaskJob => !!job)
    : await db.events.listJobs({
        resource: input.resource,
        type: input.type,
        states: input.states,
        scheduleId: input.scheduleId,
        eventId: input.eventId,
        correlationId: input.correlationId,
        from: input.from ? new Date(input.from) : undefined,
        to: input.to ? new Date(input.to) : undefined,
        before: input.cursor ? { at: new Date(input.cursor.at), id: input.cursor.id } : undefined,
        limit: 50,
      })
  const health = await getEventService().health()
  const result: ListJobsOutput = {
    items: [],
    health: {
      lastActivatedAt: health.lastActivatedAt?.toISOString(),
      lastFailureAt: health.lastFailureAt?.toISOString(),
      oldestPendingAgeMs: 'oldestPendingAgeMs' in health ? health.oldestPendingAgeMs : 0,
      pending: health.pending,
      failed: health.failed,
    },
  }
  if (!input.id && rows.length === 50)
    result.nextCursor = {
      at: rows[rows.length - 1].scheduledAt.toISOString(),
      id: rows[rows.length - 1].id,
    }
  for (const job of rows) {
    if (!(await readableExecutionResource(ctx, job))) continue
    result.items.push({
      timezone:
        job.timezone ??
        (job.scheduleId ? (await db.events.getSchedule(job.scheduleId))?.timezone : undefined) ??
        'UTC',
      id: job.id,
      type: job.type,
      state: job.state,
      resource: job.resource,
      correlationId: job.correlationId,
      manageable: await readableExecutionResource(ctx, job, true),
      scheduleId: job.scheduleId,
      persistent: job.persistent,
      errorCode: job.errorCode,
      result: job.result,
      scheduledAt: job.scheduledAt.toISOString(),
      availableAt: job.availableAt.toISOString(),
      startedAt: job.startedAt?.toISOString(),
      finishedAt: job.finishedAt?.toISOString(),
      delayMs: Math.max(
        0,
        (job.startedAt ?? job.finishedAt ?? new Date()).getTime() - job.scheduledAt.getTime()
      ),
      attempts: job.attempts.map((attempt) => ({
        ...attempt,
        startedAt: attempt.startedAt.toISOString(),
        finishedAt: attempt.finishedAt?.toISOString(),
      })),
    })
  }
  return result
}
const changeJobHandlerImpl = async ({ ctx, input }: Args<z.infer<typeof changeJobInput>>) => {
  checkPermissions(ctx.getUser(), ['system.jobs.manage'])
  const service = durable()
  const db = await getMongoService()
  const job = await db.events.getJob(input.id)
  if (!job) throwAppError('NOT_FOUND', { resource: 'job', id: input.id })
  await authorizeResource(ctx, job, true)
  if (job.correlationId) setApiCorrelationId(ctx, job.correlationId)
  setApiSuccessEventData(ctx, { jobId: job.id, action: input.action })
  if (input.action === 'retry' && job.scheduleId) {
    const schedule = await service.schedules.get(job.scheduleId)
    if (
      !schedule ||
      schedule.state === 'paused' ||
      schedule.state === 'cancelled' ||
      schedule.revision !== job.scheduleRevision
    )
      conflict()
  }
  const changed = await service[input.action](input.id)
  if (!changed) conflict()
  return { changed }
}

export const listSchedulesHandler = inManagerSpace(listSchedulesHandlerImpl)
export const saveScheduleHandler = inManagerSpace(saveScheduleHandlerImpl)
export const changeScheduleHandler = inManagerSpace(changeScheduleHandlerImpl)
export const listJobsHandler = inManagerSpace(listJobsHandlerImpl)
export const changeJobHandler = inManagerSpace(changeJobHandlerImpl)
