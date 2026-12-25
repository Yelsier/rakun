import { inManagerSpace } from '../../../tenants/context'
import { getMemoryProfilerService } from '../../../memoryProfiler'
import {
  MEMORY_PROFILER_MANAGE_PERMISSION,
  MEMORY_PROFILER_READ_PERMISSION,
} from '../../../memoryProfiler/types'
import type { MemoryProfilerSession, MemoryProfilerSessionDetail } from '../../../memoryProfiler/types'
import {
  deleteMemoryProfilerSessionOutput,
  listMemoryProfilerSessionsOutput,
  memoryProfilerSessionOutput,
  memoryProfilerSessionSummaryOutput,
  memoryProfilerStatusOutput,
} from '../../../schemas/manager/memoryProfiler'
import type { RakunRequestContext } from '../../context'
import { checkPermissions } from '../../utils/checkPermissions'
import { throwAppError } from '../../../lib/errors/throwAppError'
import { recordEvent } from '../../../eventLog'

const toSession = (session: MemoryProfilerSession) => {
  const { latestSample, startedAt, stoppedAt, ...rest } = session
  return {
    ...rest,
    startedAt: startedAt.toISOString(),
    ...(stoppedAt ? { stoppedAt: stoppedAt.toISOString() } : {}),
    ...(latestSample
      ? {
          latestSample: {
            ...latestSample,
            capturedAt: latestSample.capturedAt.toISOString(),
          },
        }
      : {}),
  }
}

const toDetail = (session: MemoryProfilerSessionDetail) => ({
  ...toSession(session),
  samples: session.samples.map((sample) => ({
    ...sample,
    capturedAt: sample.capturedAt.toISOString(),
  })),
})

const getService = () => {
  const service = getMemoryProfilerService()
  if (!service) {
    throwAppError('FEATURE_UNSUPPORTED', { feature: 'memoryProfiler' })
  }
  return service
}

const recordProfilerEvent = async ({
  ctx,
  session,
  type,
}: {
  ctx: RakunRequestContext
  session: MemoryProfilerSession
  type:
    | 'memoryProfiler.session.started'
    | 'memoryProfiler.session.stopped'
    | 'memoryProfiler.session.deleted'
}) => {
  await recordEvent({
    type,
    category: 'memory-profiler',
    severity: 'info',
    outcome: 'success',
    actor: { type: 'manager-user', id: String(ctx.getUser()._id) },
    resource: { type: 'memory-profiler-session', id: session.id },
    tags: ['memory-profiler'],
    data: { sampleCount: session.sampleCount, status: session.status },
  })
}

const memoryProfilerStatusHandlerImpl = async ({ ctx }: { ctx: RakunRequestContext }) => {
  checkPermissions(ctx.getUser(), [MEMORY_PROFILER_READ_PERMISSION])
  const service = getMemoryProfilerService()
  if (!service) return memoryProfilerStatusOutput.parse({ available: false })
  const activeSession = await service.getActiveSession()
  return memoryProfilerStatusOutput.parse({
    available: true,
    ...(activeSession ? { activeSession: toSession(activeSession) } : {}),
  })
}

const listMemoryProfilerSessionsHandlerImpl = async ({ ctx }: { ctx: RakunRequestContext }) => {
  checkPermissions(ctx.getUser(), [MEMORY_PROFILER_READ_PERMISSION])
  const page = await getService().list()
  return listMemoryProfilerSessionsOutput.parse({ items: page.items.map(toSession) })
}

const getMemoryProfilerSessionHandlerImpl = async ({
  ctx,
  input,
}: {
  ctx: RakunRequestContext
  input: { id: string; sampleLimit: number }
}) => {
  checkPermissions(ctx.getUser(), [MEMORY_PROFILER_READ_PERMISSION])
  const session = await getService().get(input.id, input.sampleLimit)
  if (!session) throwAppError('NOT_FOUND', { resource: 'memoryProfilerSession', id: input.id })
  return memoryProfilerSessionOutput.parse(toDetail(session))
}

const startMemoryProfilerHandlerImpl = async ({ ctx }: { ctx: RakunRequestContext }) => {
  checkPermissions(ctx.getUser(), [MEMORY_PROFILER_MANAGE_PERMISSION])
  const session = await getService().start()
  await recordProfilerEvent({ ctx, session, type: 'memoryProfiler.session.started' })
  return memoryProfilerSessionSummaryOutput.parse(toSession(session))
}

const stopMemoryProfilerHandlerImpl = async ({
  ctx,
  input,
}: {
  ctx: RakunRequestContext
  input: { id: string }
}) => {
  checkPermissions(ctx.getUser(), [MEMORY_PROFILER_MANAGE_PERMISSION])
  const session = await getService().stop(input.id)
  if (!session) throwAppError('NOT_FOUND', { resource: 'memoryProfilerSession', id: input.id })
  await recordProfilerEvent({ ctx, session, type: 'memoryProfiler.session.stopped' })
  return memoryProfilerSessionSummaryOutput.parse(toSession(session))
}

const deleteMemoryProfilerSessionHandlerImpl = async ({
  ctx,
  input,
}: {
  ctx: RakunRequestContext
  input: { id: string }
}) => {
  checkPermissions(ctx.getUser(), [MEMORY_PROFILER_MANAGE_PERMISSION])
  const service = getService()
  const session = await service.get(input.id, 1)
  if (!session) throwAppError('NOT_FOUND', { resource: 'memoryProfilerSession', id: input.id })
  const deleted = await service.delete(input.id)
  if (deleted) await recordProfilerEvent({ ctx, session, type: 'memoryProfiler.session.deleted' })
  return deleteMemoryProfilerSessionOutput.parse({ deleted })
}

export const memoryProfilerStatusHandler = inManagerSpace(memoryProfilerStatusHandlerImpl)
export const listMemoryProfilerSessionsHandler = inManagerSpace(listMemoryProfilerSessionsHandlerImpl)
export const getMemoryProfilerSessionHandler = inManagerSpace(getMemoryProfilerSessionHandlerImpl)
export const startMemoryProfilerHandler = inManagerSpace(startMemoryProfilerHandlerImpl)
export const stopMemoryProfilerHandler = inManagerSpace(stopMemoryProfilerHandlerImpl)
export const deleteMemoryProfilerSessionHandler = inManagerSpace(deleteMemoryProfilerSessionHandlerImpl)
