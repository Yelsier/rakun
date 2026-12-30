import { ownershipMutation } from '../transfers/persistence'
import { getContentTypeByName } from '../lib/Registry'
import { transformStringToObjectIds } from './utils/transformStringToObjectIds'
import { scopedFilter } from '../tenants/context'
import { assertGlobalAdministration } from '../tenants/context'
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Db, MongoClient } from 'mongodb'

import { createMongoBackupAdapter } from './backups'
import { DbErrorTransaction, type DBService, type DBTransaction } from './dbService'
import { createMongoMigrationAdapter } from './migrations'
import type { MongoOperationContext } from './mongoContext'
import { clearHandler } from './operations/clear'
import { createHandler } from './operations/create'
import { deleteHandler } from './operations/delete'
import { findHandler } from './operations/find'
import { findDependenciesHandler } from './operations/findDependencies'
import { getHandler } from './operations/get'
import { getAllHandler } from './operations/getAll'
import { listhandler } from './operations/list'
import { updateHandler } from './operations/update'
import { updateManyHandler } from './operations/updateMany'
import { upsertHandler } from './operations/upsert'
import { createMongoVersionAdapter } from './versions'
import { createMongoEventRepository } from '../events/mongo'

type TransactionScope = {
  active: boolean
  rootActive: boolean
  failed: boolean
  error?: unknown
  pending: Set<Promise<unknown>>
}

type OperationFrame = {
  scope: TransactionScope
  childActive: boolean
}

const operations = (
  db: Db,
  getService: () => DBService,
  context?: MongoOperationContext
): DBTransaction => {
  const service: DBTransaction = {
    versions: createMongoVersionAdapter(db, context),
    events: createMongoEventRepository(db, context),
    get: getHandler(db, context),
    list: listhandler(db, context),
    create: createHandler(db, getService, context),
    update: updateHandler(db, getService, context),
    delete: deleteHandler(db, getService, context),
    find: findHandler(db, context),
    clear: clearHandler(db, getService, context),
    updateMany: updateManyHandler(db, getService, context),
    findDependencies: findDependenciesHandler(db, context),
    upsert: upsertHandler(db, getService, context),
    getAll: getAllHandler(db, context),
  }
  const mutations = ['create', 'update', 'updateMany', 'delete', 'clear', 'upsert'] as const
  for (const method of mutations) {
    const original = service[method] as (...args: any[]) => Promise<any>
    service[method] = ((ct: import('../lib/ContentType').default, ...args: any[]) => {
      const filter =
        method === 'create'
          ? undefined
          : transformStringToObjectIds(
              scopedFilter(
                ct,
                method === 'update' ? { _id: args[0] } : method === 'clear' ? {} : args[0],
                method === 'delete' || method === 'clear' ? 'deleteAny' : 'updateAny'
              )
            )
      return ownershipMutation(
        db,
        ct,
        context,
        () => original(ct, ...args),
        filter,
        method === 'create' ? args[0] : args[1]
      )
    }) as never
  }
  const restore = service.versions.restore
  service.versions.restore = async (input) => {
    const version = await service.versions.get(input.versionId)
    const ct = version && getContentTypeByName(version.contentType)
    return ct && version
      ? ownershipMutation(db, ct, context, () => restore(input), {
          _id: transformStringToObjectIds(version.documentId),
        })
      : restore(input)
  }
  return service
}

/** Assemble a service around an already connected client. */
export const createMongoDBService = (db: Db, client: MongoClient): DBService => {
  const storage = new AsyncLocalStorage<TransactionScope>()
  const operationStorage = new AsyncLocalStorage<OperationFrame>()
  let supported: Promise<void> | undefined

  const fail = (error: unknown, scope = storage.getStore()): never => {
    if (scope?.active && !scope.failed) {
      scope.failed = true
      scope.error = error
    }
    throw error
  }

  const assertRoot = () => {
    const scope = storage.getStore()
    if (scope) {
      fail(
        new DbErrorTransaction(
          scope.active ? 'unsupported-operation' : 'closed',
          'Use the transaction callback handle for all ORM operations inside a transaction'
        ),
        scope
      )
    }
  }

  const guard = <T extends object>(target: T, check: () => void): T =>
    Object.fromEntries(
      Object.entries(target).map(([key, value]) => [
        key,
        async (...args: unknown[]) => {
          check()
          return value(...args)
        },
      ])
    ) as T

  const unsupported = () => {
    fail(
      new DbErrorTransaction(
        'unsupported-operation',
        'Raw database access, backups and migrations are not available inside ORM transactions'
      )
    )
  }
  const unavailable = new Proxy({}, { get: unsupported })

  const ensureSupported = () => {
    supported ??= db
      .admin()
      .command({ hello: 1 })
      .then((hello) => {
        if (!hello.setName && hello.msg !== 'isdbgrid') {
          throw new DbErrorTransaction(
            'unsupported',
            'ORM transactions require a MongoDB replica set or sharded cluster'
          )
        }
      })
      .catch((error) => {
        supported = undefined
        throw error
      })
    return supported
  }

  const transaction: DBService['transaction'] = async (callback) => {
    if (storage.getStore()) {
      fail(new DbErrorTransaction('nested', 'Nested ORM transactions are not supported'))
    }
    await ensureSupported()
    const session = client.startSession()
    try {
      return await session.withTransaction(
        async () => {
          const scope: TransactionScope = {
            active: true,
            rootActive: false,
            failed: false,
            pending: new Set(),
          }
          const check = () => {
            if (!scope.active) {
              throw new DbErrorTransaction('closed', 'The ORM transaction callback has finished')
            }
            if (scope.failed) throw scope.error
            if (storage.getStore() !== scope) {
              fail(
                new DbErrorTransaction(
                  'unsupported-operation',
                  'Use the ORM transaction handle only inside its callback'
                ),
                scope
              )
            }
          }
          const wrap = <T extends object>(target: T): T =>
            Object.fromEntries(
              Object.entries(target).map(([key, value]) => [
                key,
                async (...args: unknown[]) => {
                  check()
                  const inherited = operationStorage.getStore()
                  const parent = inherited?.scope === scope ? inherited : undefined
                  if (parent ? parent.childActive : scope.rootActive) {
                    fail(
                      new DbErrorTransaction(
                        'parallel-operation',
                        'Await ORM transaction operations sequentially; parallel operations are not supported'
                      ),
                      scope
                    )
                  }
                  if (parent) parent.childActive = true
                  else scope.rootActive = true
                  const frame: OperationFrame = { scope, childActive: false }
                  const operation = Promise.resolve().then(() =>
                    operationStorage.run(frame, () => value(...args))
                  )
                  scope.pending.add(operation)
                  try {
                    return await operation
                  } catch (error) {
                    return fail(error, scope)
                  } finally {
                    scope.pending.delete(operation)
                    if (parent) parent.childActive = false
                    else scope.rootActive = false
                  }
                },
              ])
            ) as T

          let scoped: DBService
          const bound = operations(db, () => scoped, { session })
          const { versions, events, ...crud } = bound
          scoped = {
            ...wrap(crud),
            versions: wrap(versions),
            events: wrap(events),
            rawDB: unavailable,
            backups: unavailable as DBService['backups'],
            migrations: unavailable as DBService['migrations'],
            transaction,
          }
          try {
            const result = await storage.run(scope, () => callback(scoped))
            if (scope.failed) throw scope.error
            if (scope.pending.size) {
              throw new DbErrorTransaction(
                'unawaited-operation',
                'Await every ORM operation before returning from the transaction callback'
              )
            }
            return result
          } finally {
            scope.active = false
            await Promise.allSettled([...scope.pending])
          }
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
          readPreference: 'primary',
        }
      )
    } finally {
      await session.endSession()
    }
  }

  let service: DBService
  const root = operations(db, () => service)
  const { versions, events, ...crud } = root
  service = {
    ...guard(crud, assertRoot),
    versions: guard(versions, assertRoot),
    events: guard(events, assertRoot),
    backups: guard(createMongoBackupAdapter(db), () => {
      assertRoot()
      assertGlobalAdministration()
    }),
    migrations: guard(createMongoMigrationAdapter(db), () => {
      assertRoot()
      assertGlobalAdministration()
    }),
    get rawDB() {
      assertRoot()
      assertGlobalAdministration()
      return db
    },
    transaction,
  }
  return service
}
