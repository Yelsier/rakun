import { getSpaceContext } from '../../../../tenants/context'
import { inManagerSpace } from '../../../../tenants/context'
import { getMongoService } from "../../../../orm";
import { RakunRequestContext } from "../../../context";
import {
  ContentVersionRecord,
  GetVersionInput,
} from "../../../../schemas/manager/versions";
import { checkPermissions } from "../../../utils/checkPermissions";

const getVersionHandlerImpl = async ({
  input,
  ctx,
}: {
  input: GetVersionInput;
  ctx: RakunRequestContext;
}): Promise<ContentVersionRecord | null> => {
  const user = ctx.getUser();
  if (!getSpaceContext()?.tenantId) checkPermissions(user, ["content.ContentVersion.readAny"]);
  const db = await getMongoService();
  return db.versions.get(input.versionId);
};

export const getVersionHandler = inManagerSpace(getVersionHandlerImpl)
