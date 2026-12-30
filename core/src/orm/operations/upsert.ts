import type { Db } from "mongodb";
import type { MongoOperationContext } from "../mongoContext";

import {
  checkFailureCase,
  type DBMutationOptions,
  type DBService,
} from "../dbService";
import { findHandler } from "./find";
import { updateHandler } from "./update";
import { createHandler } from "./create";
import ContentType from "../../lib/ContentType";
import { DataInput, DBOutput, Filter } from "../../lib/types";

export const upsertHandler =
  (db: Db, getService: () => DBService, context?: MongoOperationContext) =>
  async <T extends ContentType>(
    contentType: T,
    filter: Filter<T>,
    data: DataInput<T>,
    options?: DBMutationOptions,
  ): Promise<DBOutput<T>> => {
    checkFailureCase("UpdateError");

    const exists = await findHandler(db, context)(contentType, filter);

    if (exists) {
      const updateData = { ...data };
      delete (updateData as Record<string, unknown>).owner;
      delete (updateData as Record<string, unknown>).tenantId;
      delete (updateData as Record<string, unknown>)._editorialRoleId;
      return updateHandler(db, getService, context)(
        contentType,
        exists._id,
        {
          ...updateData,
          createdAt: undefined,
          createdBy: undefined,
        },
        options,
      );
    }

    return createHandler(db, getService, context)(contentType, data, options);
  };
