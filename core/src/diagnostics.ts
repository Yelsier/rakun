import { getAuthRateLimitDiagnostics } from './api/utils/authRateLimit'
import { getCollaborationDiagnostics } from './collaboration'
import type { CollaborationServiceDiagnostics } from './collaboration'
import { getMongoDiagnostics } from './orm'
import { getPlatform } from './platform'

export type RakunRuntimeDiagnostics = {
  authRateLimit: {
    buckets: number
  }
  collaboration?: CollaborationServiceDiagnostics
  mongo: ReturnType<typeof getMongoDiagnostics>
  realtime?: {
    subscribers: number
    topics?: number
  }
}

export const getRakunRuntimeDiagnostics = (): RakunRuntimeDiagnostics => ({
  authRateLimit: getAuthRateLimitDiagnostics(),
  collaboration: getCollaborationDiagnostics(),
  mongo: getMongoDiagnostics(),
  realtime: getPlatform().realtime.diagnostics?.(),
})
