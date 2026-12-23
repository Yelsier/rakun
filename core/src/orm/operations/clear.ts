import type { Db } from "mongodb";
import type { MongoOperationContext } from "../mongoContext";

import type { DBService } from "../dbService";
import ContentType from "../../lib/ContentType";
import { deleteHandler } from "./delete";

export const clearHandler =
  (db: Db, getService: () => DBService, context?: MongoOperationContext) =>
  async <T extends ContentType>(contentType: T): Promise<void> => {
    await deleteHandler(db, getService, context)(contentType, {});
  };
