import { rakunNext } from '@rakun-kit/next'

import { createPreviewBootstrap } from '../../../server/bootstrap'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 30

export const { GET, POST, PUT } = rakunNext({
  bootstrap: createPreviewBootstrap,
  tasks: process.env.RAKUN_TASK_TOKEN?.trim()
    ? {
        token: process.env.RAKUN_TASK_TOKEN.trim(),
        budgetMs: Number(process.env.RAKUN_TASK_BUDGET_MS ?? 5000),
        limit: Number(process.env.RAKUN_TASK_BATCH_SIZE ?? 20),
      }
    : undefined,
})
