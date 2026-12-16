import { defineTask } from '@rakun-kit/core'
import { z } from 'zod'

// Both tasks are intentionally free of external effects, so repeating the demo is safe.
export const PreviewPingTask = defineTask({
  type: 'preview.ping',
  version: 1,
  schema: z.object({ source: z.enum(['immediate', 'scheduled']) }),
  async run(input) {
    return { source: input.source, processed: true }
  },
})

export const PreviewPersistentTask = defineTask({
  type: 'preview.persistent',
  version: 1,
  schema: z.object({}),
  persistent: true,
  async run() {
    return { processed: true, persistent: true }
  },
})

export const previewTasks = [PreviewPingTask, PreviewPersistentTask]
