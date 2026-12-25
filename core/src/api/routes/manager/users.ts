import { inManagerSpace } from '../../../tenants/context'
import { isTechnicalUser, UNKNOWN_USER_ID } from '../../../lib/ownership'
import { ManagerUser } from "../../../internal-content-types";
import { getMongoService } from "../../../orm";
import type { ListMentionUsersOutput, MentionUser } from "../../../schemas/manager/users";
import type { RakunRequestContext } from "../../context";

type ManagerUserMentionRecord = {
  _id: string;
  name?: string;
  user: string;
  avatarUrl?: string;
  avatarPreviewUrl?: string;
};

export const toMentionUser = (user: ManagerUserMentionRecord): MentionUser => isTechnicalUser(user) ? fallbackMentionUser(user._id) : ({
  _id: user._id,
  name: user.name,
  user: user.user,
  avatar:
    user.avatarUrl || user.avatarPreviewUrl
      ? {
          url: user.avatarUrl,
          previewUrl: user.avatarPreviewUrl,
        }
      : null,
});

export const fallbackMentionUser = (id: string): MentionUser => ({
  _id: id,
  user: "",
  missing: true,
  avatar: null,
});

const listMentionUsersHandlerImpl = async ({
  ctx,
}: {
  ctx: RakunRequestContext;
}): Promise<ListMentionUsersOutput> => {
  ctx.getUser();

  const db = await getMongoService();
  const result = await db.list(ManagerUser, {
    filter: { _id: { $ne: UNKNOWN_USER_ID } },
    options: {
      fields: ["name", "user", "avatarUrl", "avatarPreviewUrl"],
      limit: "all",
      sort: { user: "asc" } as never,
    },
  });

  return result.items.map((user) => toMentionUser(user));
};

export const listMentionUsersHandler = inManagerSpace(listMentionUsersHandlerImpl)
