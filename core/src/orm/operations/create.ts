import { beginTenantContentWrite } from "../../tenants/writeGuard";
import { scopedUniqueGroups, getSpaceContext } from "../../tenants/context";
import { supportsOwnership } from "../../lib/ownership";
import { getContentPermission, hasPermissions } from "../../lib/Permissions";
import { assertSpaceWrite } from "../../tenants/context";
import { validateSpaceReferences } from "../../tenants/persistence";
import { prepareOwnership, assertMutableIdentity } from "../ownership";
import { UNKNOWN_USER_ID } from "../../lib/ownership";
import { throwAppError } from "../../lib/errors";
import type { Db } from "mongodb";
import type { MongoOperationContext } from "../mongoContext";
import { ZodError } from "zod";

import {
  checkFailureCase,
  type DBMutationOptions,
  DbError,
  DbErrorConflict,
  DbErrorInvalidData,
  DbErrorNotFound,
  DbErrorUnknown,
} from "../dbService";
import type { DBService } from "../dbService";
import { recordContentVersion } from "../versions";
import { transformStringToObjectIds } from "../utils/transformStringToObjectIds";
import { transformObjectIdsToStrings } from "../utils/transformObjectIdsToStrings";
import { deepDeleteNulls } from "../utils/deepDeleteNulls";
import ContentType from "../../lib/ContentType";
import { DataInput, DBOutput } from "../../lib/types";
import { getPersistedUniqueGroups } from "../../lib/routeableContent";
import { runAfterInsertHook, runBeforeInsertHook } from "../../api/hooks/runContentHooks";

export const createHandler =
  (db: Db, getService: () => DBService, context?: MongoOperationContext) =>
  async <T extends ContentType>(
    contentType: T,
    data: DataInput<T>,
    options?: DBMutationOptions
  ): Promise<DBOutput<T>> => {
    checkFailureCase("CreationError");
    assertSpaceWrite(contentType);
    const scope = getSpaceContext();
    const own = getContentPermission(contentType, "own");
    if (
      scope &&
      supportsOwnership(contentType) &&
      ((scope.tenantId && !own) || (own && !hasPermissions(scope.user, [own])))
    )
      throwAppError("FORBIDDEN", { reason: "Content creation is unavailable" });
    const hookDb = getService();
    const hookedData = await runBeforeInsertHook({
      db: hookDb,
      contentType,
      data,
      options,
    });

    const record = hookedData as Record<string, unknown>;
    if (record._id) assertMutableIdentity(contentType, String(record._id));
    if (
      ["Session", "MfaChallenge"].includes(contentType.name) &&
      String((record.user as { _id?: unknown } | undefined)?._id) === UNKNOWN_USER_ID
    ) {
      throwAppError("FORBIDDEN", { reason: "Technical users cannot authenticate" });
    }
    const effectiveData = (await prepareOwnership(
      db,
      contentType,
      hookedData,
      options?.actorId,
      context
    )) as DataInput<T>;

    const releaseTenant = await beginTenantContentWrite(
      db,
      (supportsOwnership(contentType) || contentType.name === "TenantRouteMapping")
        ? ((effectiveData as Record<string, unknown>).tenantId as string | undefined)
        : undefined,
      context
    );
    let tenantWriteSucceeded = false;
    try {
      await validateSpaceReferences(
        db,
        contentType,
        effectiveData,
        (effectiveData as Record<string, unknown>).tenantId as string | undefined,
        context
      );
      try {
        contentType.validate(effectiveData);
      } catch (error) {
        if (error instanceof ZodError) {
          throw new DbErrorInvalidData("Invalid data for creation", error.issues);
        }
        throw error;
      }

      const uniqueGroups = scopedUniqueGroups(
        contentType,
        getPersistedUniqueGroups(contentType.name, contentType.uniques)
      );

      if (uniqueGroups.length) {
        try {
          const filter: Record<string, unknown> = {
            $or: uniqueGroups.map((fields) => {
              const subFilter: Record<string, unknown> = {};
              fields.forEach((field) => {
                const fieldValue = (effectiveData as Record<string, unknown>)[field];
                const fieldSchema = contentType.fields[field];

                // Si el campo es translatable, necesitamos comparar cada idioma
                if (
                  fieldSchema &&
                  fieldSchema.getIsTranslatable() &&
                  typeof fieldValue === "object" &&
                  fieldValue !== null
                ) {
                  // Para campos translatables, creamos condiciones para cada idioma
                  Object.entries(fieldValue as Record<string, unknown>).forEach(([lang, value]) => {
                    if (value !== undefined && value !== null && value !== "") {
                      subFilter[`${field}.${lang}`] = value;
                    }
                  });
                } else {
                  // Para campos normales, comparación directa
                  subFilter[field] = field === "tenantId" ? (fieldValue ?? null) : fieldValue;
                }
              });
              return subFilter;
            }),
          };
          const checkUniques = await db.collection(contentType.name).findOne(filter, context);

          if (checkUniques) {
            throw new DbErrorConflict(
              `Unique constraint violation`,
              `The combination of fields ${uniqueGroups
                .map((fields) => fields.join(", "))
                .join(" or ")} must be unique. CT: ${contentType.name}`
            );
          }
        } catch (error) {
          if (context?.session) throw error;
          if (error instanceof DbError) throw error;
          throw new DbErrorUnknown(String(error));
        }
      }

      const versioned = !!contentType.versioning && !options?.skipVersioning;
      const metadata = {
        ...(contentType.schemaVersion ? { _schemaVersion: contentType.schemaVersion } : {}),
        ...(contentType.documentVisibility
          ? {
              _visibility: (effectiveData as Record<string, unknown>)._visibility ?? "draft",
            }
          : {}),
        ...(versioned ? { _revision: 1 } : {}),
      };
      const noNullData = deepDeleteNulls({
        ...effectiveData,
        ...metadata,
      }) as DataInput<T>;

      const result = await db.collection(contentType.name).insertOne(
        {
          ...transformStringToObjectIds(noNullData),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        context?.session ? context : { writeConcern: { w: "majority" } }
      );

      const document = transformObjectIdsToStrings(
        await db
          .collection(contentType.name)
          .findOne<DBOutput<T>>({ _id: result.insertedId }, context)
      );

      if (!document) {
        throw new DbErrorNotFound("Document not found after creation");
      }

      if (versioned) {
        await recordContentVersion(
          db,
          contentType,
          {
            operation: "create",
            actorId: options?.actorId,
            reason: options?.reason,
            before: null,
            after: transformStringToObjectIds(document) as Record<string, unknown>,
            revision: 1,
          },
          context
        );
      }

      await runAfterInsertHook({
        db: hookDb,
        contentType,
        document,
        input: effectiveData,
        options,
      });

      tenantWriteSucceeded = true;
      return document;
    } finally {
      if (tenantWriteSucceeded || !context?.session) await releaseTenant();
    }
  };
