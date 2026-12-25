import { inManagerSpace } from '../../../../tenants/context'
import { spaceOwnershipFilter } from '../../../../tenants/context'
import { MediaFolder } from "../../../../internal-content-types";
import { hasPermissions } from "../../../../lib/Permissions";
import { getMongoService } from "../../../../orm";
import { RakunRequestContext } from "../../../context";
import {
  ListFoldersInput,
  ListFoldersOutput,
} from "../../../../schemas/manager/media/listFolders";
import { checkAnyPermissions } from "../../../utils/checkPermissions";

const listFoldersHandlerImpl = async ({
  input,
  ctx,
}: {
  input: ListFoldersInput;
  ctx: RakunRequestContext;
}): Promise<ListFoldersOutput> => {
  const user = ctx.getUser();
  const db = await getMongoService();

  checkAnyPermissions(user, ["content.Media.own", "content.Media.readAny"]);

  const filter: Record<string, unknown> = input.parentId
    ? { "parent._id": input.parentId }
    : { parent: { $exists: false } };

  if (!hasPermissions(user, ["content.Media.readAny"])) {
    Object.assign(filter, spaceOwnershipFilter(user._id));
  }

  const result = await db.list(MediaFolder, {
    filter,
    options: {
      limit: "all",
    },
  });

  return {
    items: result.items.map((item) => ({
      _id: item._id,
      owner: item.owner,
      tenantId: item.tenantId,
      name: item.name,
      slug: item.slug,
      path: item.path,
      parentId: item.parent?._id,
      description: item.description ?? undefined,
    })),
  };
};

export const listFoldersHandler = inManagerSpace(listFoldersHandlerImpl)
