import { isTechnicalUser } from '../../lib/ownership'
import { RakunRequestContext } from "../context";
import { getSessionCookie } from "../sessionCookie";
import { ManagerUser, Session } from "../../internal-content-types";
import { getMongoService } from "../../orm";
import { populateRelations } from "./populates/populateRelations";

export const getUser = async (ctx: RakunRequestContext) => {
  const token = getSessionCookie(ctx);
  if (!token) return null;

  const db = await getMongoService();

  const session = await db.find(Session, {
    token,
  });

  if (!session) return null;

  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    await db.delete(Session, { token });
    return null;
  }

  const user = await db.find(ManagerUser, { _id: session.user._id });

  if (!user || isTechnicalUser(user)) return null;

  return await populateRelations<ManagerUser>(user, {
    exposePrivateMedia: true,
  });
};
