import { getSpaceContext } from '../../../../tenants/context'
import { inManagerSpace } from '../../../../tenants/context'
import { getMongoService } from '../../../../orm'
import { RakunRequestContext } from '../../../context'
import { ListVersionsInput, ListVersionsOutput } from '../../../../schemas/manager/versions'
import { checkPermissions } from '../../../utils/checkPermissions'
import { Logger } from '../../../../lib/Logger'

const listVersionsHandlerImpl = async ({
  input,
  ctx,
}: {
  input: ListVersionsInput
  ctx: RakunRequestContext
}): Promise<ListVersionsOutput> => {
  const user = ctx.getUser()
  if (!getSpaceContext()?.tenantId) checkPermissions(user, ['content.ContentVersion.readAny'])
  const db = await getMongoService()
  return db.versions.list(input)
}

export const listVersionsHandler = inManagerSpace(listVersionsHandlerImpl)
