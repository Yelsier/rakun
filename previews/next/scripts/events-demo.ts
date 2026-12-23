import {
  createNextPlatform,
  ensureRakunBootstrap,
  ensureRakunInitialized,
  getEventService,
  getMongoService,
  shutdownRakun,
} from '@rakun-kit/next'
import { createPreviewBootstrap } from '../server/bootstrap'
import { PreviewPingTask, PreviewPersistentTask } from '../server/tasks'

if (process.env.RAKUN_EVENT_SYSTEM_ENABLED !== 'true') {
  throw new Error('Enable RAKUN_EVENT_SYSTEM_ENABLED=true to run the event demo')
}

// This producer must not consume work: HTTP ticks or the worker demonstrate delivery.
ensureRakunBootstrap({ ...createPreviewBootstrap(), platform: createNextPlatform() })
try {
  await ensureRakunInitialized()
  const events = getEventService()
  if (process.argv.includes('--health')) {
    console.log(
      JSON.stringify(
        {
          health: await events.health(),
          jobs: await (
            await getMongoService()
          ).events.listJobs({ type: 'preview.ping', limit: 10 }),
          persistentJobs: await (
            await getMongoService()
          ).events.listJobs({ type: 'preview.persistent', limit: 10 }),
        },
        null,
        2
      )
    )
  } else {
    const immediate = await events.enqueue(PreviewPingTask, { source: 'immediate' })
    const persistent = await events.enqueue(PreviewPersistentTask, {})
    const schedule = await events.schedules.create(
      PreviewPingTask,
      { source: 'scheduled' },
      {
        trigger: { at: new Date(Date.now() + 10_000) },
      }
    )
    console.log(
      JSON.stringify(
        {
          immediateJobId: immediate.id,
          persistentJobId: persistent.id,
          scheduleId: schedule.id,
          scheduledAt: schedule.nextAt,
        },
        null,
        2
      )
    )
  }
} finally {
  await shutdownRakun()
}
