import { defineDomainCommand } from "../run";
import { regenerateAllRoutesMap } from "../../api/utils/routes/updateRoutesMap";
import type { RakunRequestContext } from "../../api/context";
import { checkPermissions } from "../../api/utils/checkPermissions";

const regenerateRoutesHandlerCommand = async ({
  ctx,
}: {
  ctx: RakunRequestContext;
}) => {
  const user = ctx.getUser();
  checkPermissions(user, ["content.Route.updateAny"]);

  await regenerateAllRoutesMap();
  return { ok: true };
};

export const regenerateRoutesHandler = defineDomainCommand(
  regenerateRoutesHandlerCommand,
);
