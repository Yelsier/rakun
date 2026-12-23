import type { DBService } from './dbService'
import {
  connectDatabase,
  closeDatabase as closeDatabaseConnection,
  getDatabaseConnectionDiagnostics,
  type MongoConfig,
} from './database'
import { createMongoDBService } from './mongoService'
import { Logger } from '../lib/Logger'

const dbServices = new Map<string, DBService>()
const dbServicePromises = new Map<string, Promise<DBService>>()
let _config: MongoConfig | null = null

export const getMongoDiagnostics = () => ({
  ...getDatabaseConnectionDiagnostics(),
  pendingServices: dbServicePromises.size,
  services: dbServices.size,
})

export const createMongoConnection = (config: MongoConfig) => {
  _config = config
}

export async function createMongoService(config: MongoConfig): Promise<DBService> {
  _config = config
  const existing = dbServices.get(config.MONGO_URI)
  if (existing) {
    return existing
  }

  const existingPromise = dbServicePromises.get(config.MONGO_URI)
  if (existingPromise) {
    return await existingPromise
  }

  const promise = (async () => {
    Logger.addTrace('mongo service connect start')
    const { db, client } = await connectDatabase(config)
    const dbService = createMongoDBService(db, client)
    dbServices.set(config.MONGO_URI, dbService)
    Logger.addTrace('mongo service ready')

    return dbService
  })()
  dbServicePromises.set(config.MONGO_URI, promise)

  try {
    return await promise
  } finally {
    dbServicePromises.delete(config.MONGO_URI)
  }
}

export async function getMongoService(config?: MongoConfig): Promise<DBService> {
  const resolvedConfig = config ?? _config
  if (!resolvedConfig) {
    throw new Error('MongoDB service not initialized. Call createMongoConnection first.')
  }
  return await createMongoService(resolvedConfig)
}

export async function closeMongoService(): Promise<void> {
  await closeDatabase()
}

export async function closeDatabase(config?: MongoConfig): Promise<void> {
  const uri = config?.MONGO_URI ?? _config?.MONGO_URI
  if (config && uri) {
    dbServices.delete(uri)
    dbServicePromises.delete(uri)
  } else if (!config) {
    dbServices.clear()
    dbServicePromises.clear()
  }
  await closeDatabaseConnection(config)
}
