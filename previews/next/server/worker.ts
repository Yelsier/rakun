import {
  createNextPlatform,
  ensureRakunBootstrap,
  ensureRakunInitialized,
  getEventService,
  shutdownRakun,
} from '@rakun-kit/next'
import { createPreviewBootstrap } from './bootstrap'

if (process.env.RAKUN_EVENT_SYSTEM_ENABLED !== 'true') {
  throw new Error('Enable RAKUN_EVENT_SYSTEM_ENABLED=true to run the preview worker')
}

// Share the API bootstrap/database, but start the persistent loop explicitly.
ensureRakunBootstrap({ ...createPreviewBootstrap(), platform: createNextPlatform() })
let stopping: Promise<void> | undefined
const stop = () => (stopping ??= shutdownRakun())
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void stop().catch((error) => {
      console.error('[preview-worker] shutdown failed', error)
      process.exitCode = 1
    })
  })
}

try {
  await ensureRakunInitialized()
  if (!stopping) {
    getEventService().start()
    console.log('[preview-worker] processing short and persistent tasks; Ctrl+C to stop')
  }
} catch (error) {
  await stop()
  throw error
}
