import { beginTenantDeletion } from "../../tenants/writeGuard";
import { assertSpaceWrite } from "../../tenants/context";
import { guardTenantDeletion } from "../../tenants/persistence";
import { scopedFilter } from "../../tenants/context";
import { guardIdentityDeletion, beginOwnerDeletion } from "../ownership";
import type { Db } from "mongodb";
import type { MongoOperationContext } from "../mongoContext";

import { checkFailureCase, type DBMutationOptions, type DBService } from "../dbService";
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
    options?: DBMutationOptions
  ): Promise<void> => {
    checkFailureCase("DeletionError");
    assertSpaceWrite(contentType);
    const hookDb = getService();

    const transformedFilter = transformStringToObjectIds(
      scopedFilter(contentType, filter, "deleteAny")
    );
    const versioned = !!contentType.versioning && !options?.skipVersioning;
    const needsDocuments =
      ["Tenant", "ManagerUser", "ManagerRole"].includes(contentType.name) ||
      versioned ||
      hasContentHooks(contentType, ["beforeDelete", "afterDelete"]);
    const before = needsDocuments
      ? await db.collection(contentType.name).find(transformedFilter, context).toArray()
      : [];
    const documents = transformObjectIdsToStrings(before) as unknown as DBOutput<T>[];

    const releaseOwners = await beginOwnerDeletion(db, contentType, before, context);
    const releaseTenants: Array<() => Promise<void>> = [];
    let tenantDeletionSucceeded = false;
    try {
      await guardIdentityDeletion(db, contentType, before, context);
      if (contentType.name === "Tenant") {
        for (const tenant of before) {
          releaseTenants.push(await beginTenantDeletion(db, String(tenant._id), context));
          await guardTenantDeletion(db, String(tenant._id), context);
        }
      }

      await runBeforeDeleteHook({
        db: hookDb,
        contentType,
        filter,
        documents,
        options,
      });

      await db.collection(contentType.name).deleteMany(transformedFilter, context);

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
            context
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
      tenantDeletionSucceeded = true;
    } finally {
      if (tenantDeletionSucceeded || !context?.session) {
        for (const release of releaseTenants) await release();
        await releaseOwners();
      }
    }
  };
