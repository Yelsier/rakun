import {
  createManagerOperationDefinitions,
  getMongoService,
  type ManagerUserSchema,
  type RakunRequestContext,
} from '@rakun-kit/core'
import { ManagerRole, ManagerUser } from '@rakun-kit/core/internal-content-types'
import type {
  ManagerOperationInput,
  ManagerOperationName,
  ManagerOperationOutput,
} from '@rakun-kit/core/manager'

// Trusted seed/check code acting as a fixture account through the real operations.
export const managerAs = (userId: string, tenantId?: string) => {
  const operations = createManagerOperationDefinitions()
  return async <T extends ManagerOperationName>(
    name: T,
    input: ManagerOperationInput<T>
  ): Promise<ManagerOperationOutput<T>> => {
    const db = await getMongoService()
    const account = await db.get(ManagerUser, userId)
    const role = await db.get(ManagerRole, account.role._id)
    const user = { ...account, role } as unknown as ManagerUserSchema
    const ctx: RakunRequestContext = { user, tenantId, getUser: () => user }
    const operation = operations[name]
    const result = await operation.resolve({
      ctx,
      input: operation.input?.parse(input),
    } as never)
    const output = operation.output.parse(result)
    await operation.onSuccess?.({ ctx, result: output } as never)
    return output as ManagerOperationOutput<T>
  }
}
