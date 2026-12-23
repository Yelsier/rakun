import { createMongoMemoryProfilerAdapter } from './mongo'
import { createMemoryProfilerService } from './service'
import type { Db } from 'mongodb'
import type { MemoryProfilerConfig, MemoryProfilerService } from './types'

let memoryProfilerService: MemoryProfilerService | null = null

export const createMemoryProfilerConnection = (
  config: MemoryProfilerConfig,
  db: Db
): MemoryProfilerService => {
  memoryProfilerService = createMemoryProfilerService(config, createMongoMemoryProfilerAdapter(db))
  return memoryProfilerService
}

export const getMemoryProfilerService = (): MemoryProfilerService | undefined =>
  memoryProfilerService ?? undefined

export const hasMemoryProfilerService = (): boolean => memoryProfilerService !== null

export const resetMemoryProfilerService = (): void => {
  memoryProfilerService?.dispose()
  memoryProfilerService = null
}

export { createMongoMemoryProfilerAdapter, createMemoryProfilerService }
export * from './types'
