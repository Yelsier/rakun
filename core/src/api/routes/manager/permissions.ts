import { inManagerSpace } from '../../../tenants/context'
import { getPermissionList } from "../../../lib/Permissions";
import { RakunRequestContext } from "../../context";
import { checkAnyPermissions } from "../../utils/checkPermissions";

const permissionsHandlerImpl = async ({
  ctx,
}: {
  ctx: RakunRequestContext;
}) => {
  const user = ctx.getUser();
  checkAnyPermissions(user, ["content.ManagerRole.updateAny"]);

  return getPermissionList();
};

export const permissionsHandler = inManagerSpace(permissionsHandlerImpl)
