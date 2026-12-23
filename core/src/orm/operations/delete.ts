import { guardIdentityDeletion } from '../ownership'
import type { Db } from "mongodb";
import type { MongoOperationContext } from "../mongoContext";

import {
  checkFailureCase,
  type DBMutationOptions,
  type DBService,
} from "../dbService";
import { recordContentVersion } from "../versions";
import { transformObjectIdsToStrings } from "../utils/transformObjectIdsToStrings";
import { transformStringToObjectIds } from "../utils/transformStringToObjectIds";
import ContentType from "../../lib/ContentType";
import { DBOutput, Filter } from "../../lib/types";
import {
  hasContentHooks,
  runAfterDeleteHook,
  runBeforeDeleteHook,
} from "../../api/hooks/runContentHooks";

export const deleteHandler =
  (db: Db, getService: () => DBService, context?: MongoOperationContext) =>
  async <T extends ContentType>(
    contentType: T,
    filter: Filter<T>,
    options?: DBMutationOptions,
  ): Promise<void> => {
    checkFailureCase("DeletionError");
    const hookDb = getService();

    const transformedFilter = transformStringToObjectIds(filter);
    const versioned = !!contentType.versioning && !options?.skipVersioning;
    const needsDocuments =
      ["ManagerUser", "ManagerRole"].includes(contentType.name) ||
      versioned ||
      hasContentHooks(contentType, ["beforeDelete", "afterDelete"]);
    const before = needsDocuments
      ? await db
          .collection(contentType.name)
          .find(transformedFilter, context)
          .toArray()
      : [];
    const documents = transformObjectIdsToStrings(
      before,
    ) as unknown as DBOutput<T>[];

    await guardIdentityDeletion(db, contentType, before, context);

    await runBeforeDeleteHook({
      db: hookDb,
      contentType,
      filter,
      documents,
      options,
    });

    await db
      .collection(contentType.name)
      .deleteMany(transformedFilter, context);

    if (versioned) {
      const record = (document: (typeof before)[number]) =>
        recordContentVersion(
          db,
          contentType,
          {
            operation: "delete",
            actorId: options?.actorId,
            reason: options?.reason,
            before: document,
            after: null,
            revision: Number(document._revision ?? 0) + 1,
          },
          context,
        );
      if (context?.session) {
        for (const document of before) await record(document);
      } else {
        await Promise.all(before.map(record));
      }
    }

    await runAfterDeleteHook({
      db: hookDb,
      contentType,
      filter,
      documents,
      options,
    });
  };
