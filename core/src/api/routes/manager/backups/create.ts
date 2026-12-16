import { withOperationContext } from '../../../../commands/lifecycle'
import { getMongoService } from "../../../../orm";
import { RakunRequestContext } from "../../../context";
import {
  BackupRecord,
  CreateBackupInput,
} from "../../../../schemas/manager/backups";
import { checkPermissions } from "../../../utils/checkPermissions";

const createBackupHandlerCommand = async ({
  input,
  ctx,
}: {
  input: CreateBackupInput;
  ctx: RakunRequestContext;
}): Promise<BackupRecord> => {
  const user = ctx.getUser();
  checkPermissions(user, ["content.Backup.updateAny"]);
  const db = await getMongoService();
  return db.backups.create({
    ...input,
    actorId: user._id,
  });
};

export const createBackupHandler = (args: Parameters<typeof createBackupHandlerCommand>[0]) =>
  withOperationContext(args.ctx, () => createBackupHandlerCommand(args))
