import { inManagerSpace } from '../../../../tenants/context'
import { getMongoService } from "../../../../orm";
import { RakunRequestContext } from "../../../context";
import { ListMigrationsOutput } from "../../../../schemas/manager/migrations";
import { checkPermissions } from "../../../utils/checkPermissions";

const listMigrationsHandlerImpl = async ({
  ctx,
}: {
  ctx: RakunRequestContext;
}): Promise<ListMigrationsOutput> => {
  const user = ctx.getUser();
  checkPermissions(user, ["content.Migration.readAny"]);
  const db = await getMongoService();
  return db.migrations.list();
};

export const listMigrationsHandler = inManagerSpace(listMigrationsHandlerImpl)
