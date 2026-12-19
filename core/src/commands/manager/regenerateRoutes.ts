import { defineDomainCommand } from "../run";
import { getCommandScope } from '../context'
import type { RakunRequestContext } from "../../api/context";
import { checkPermissions } from "../../api/utils/checkPermissions";

const regenerateRoutesHandlerCommand = async ({
  ctx,
}: {
  ctx: RakunRequestContext;
}) => {
  const user = ctx.getUser();
  checkPermissions(user, ["content.Route.updateAny"]);

  getCommandScope()!.rebuildRoutes = true;
  return { ok: true };
};

export const regenerateRoutesHandler = defineDomainCommand(
  regenerateRoutesHandlerCommand,
);
