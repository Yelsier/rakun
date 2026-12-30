import type { Db } from 'mongodb'
import type { MongoOperationContext } from '../orm/mongoContext'
import { parseId } from '../orm/utils/parseId'
import { throwAppError } from '../lib/errors'

/** A persisted fence also works on standalone MongoDB. Crashed writers fail
 * closed: administrative recovery requires quiescing writers before clearing
 * activeWrites. A lease expiry must never authorize deletion of an active write.
 */
export const beginTenantContentWrite = async (
  db: Db,
  tenantId?: string,
  context?: MongoOperationContext
) => {
  if (!tenantId) return async () => undefined
  const token = crypto.randomUUID()
  const tenant = await db
    .collection('Tenant')
    .findOneAndUpdate(
      { _id: parseId(tenantId), deleting: { $ne: true } },
      { $addToSet: { activeWrites: token } },
      { ...context, returnDocument: 'after' }
    )
  if (!tenant) throwAppError('CONFLICT', { key: 'TENANT_UNAVAILABLE' })
  return async () => {
    await db
      .collection('Tenant')
      .updateOne({ _id: parseId(tenantId) }, { $pull: { activeWrites: token } } as never, context)
  }
}

export const beginTenantDeletion = async (
  db: Db,
  tenantId: string,
  context?: MongoOperationContext
) => {
  const token = crypto.randomUUID()
  const tenant = await db
    .collection('Tenant')
    .findOneAndUpdate(
      { _id: parseId(tenantId), deleting: { $ne: true }, 'activeWrites.0': { $exists: false } },
      { $set: { deleting: true, deletionToken: token } },
      { ...context, returnDocument: 'after' }
    )
  if (!tenant) throwAppError('CONFLICT', { key: 'TENANT_BUSY' })
  return async () => {
    await db
      .collection('Tenant')
      .updateOne(
        { _id: parseId(tenantId), deletionToken: token },
        { $unset: { deleting: '', deletionToken: '' } },
        context
      )
  }
}
