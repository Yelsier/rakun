import { withOperationContext } from '../../../../commands/lifecycle'
import { Logger } from "../../../../lib/Logger";
import { syncAdminRole } from "../../../../internal-content-types/syncAdminRole";
import { getMongoService } from "../../../../orm";
import { RakunRequestContext } from "../../../context";
import {
  RestoreBackupInput,
  RestoreBackupOutput,
} from "../../../../schemas/manager/backups";
import { checkPermissions } from "../../../utils/checkPermissions";

const restoreBackupHandlerCommand = async ({
  input,
  ctx,
}: {
  input: RestoreBackupInput;
  ctx: RakunRequestContext;
}): Promise<RestoreBackupOutput> => {
  const user = ctx.getUser();
  checkPermissions(user, ["content.Backup.updateAny"]);
  const db = await getMongoService();
  const result = await db.backups.restore({
    ...input,
    actorId: user._id,
  });
  await syncAdminRole(db);
  Logger.addTrace("manager.backups.restore: backup restored", {
    backupId: result.backup._id,
    safetyBackupId: result.safetyBackup._id,
    restoredCount: result.restoredCount,
  });
  return result;
};

export const restoreBackupHandler = (args: Parameters<typeof restoreBackupHandlerCommand>[0]) =>
  withOperationContext(args.ctx, () => restoreBackupHandlerCommand(args))
