import { assertImmutableOwnership, assertMutableIdentity } from '../ownership'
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
import { parseId } from "../utils/parseId";
import { transformObjectIdsToStrings } from "../utils/transformObjectIdsToStrings";
import { transformStringToObjectIds } from "../utils/transformStringToObjectIds";
import { deepDeleteNulls } from "../utils/deepDeleteNulls";
import ContentType from "../../lib/ContentType";
import { DataInput, DBOutput } from "../../lib/types";
import { Id } from "../../lib/utils/id";
import { getPersistedUniqueGroups } from "../../lib/routeableContent";
import {
  hasContentHooks,
  runAfterUpdateHook,
  runBeforeUpdateHook,
} from "../../api/hooks/runContentHooks";

export const updateHandler =
  (db: Db, getService: () => DBService, context?: MongoOperationContext) =>
  async <T extends ContentType>(
    contentType: T,
    id: Id,
    data: Partial<DataInput<T>> | DataInput<T>,
    options?: DBMutationOptions,
  ): Promise<DBOutput<T>> => {
    checkFailureCase("UpdateError");
    assertImmutableOwnership(data);
    assertMutableIdentity(contentType, String(id));
    const hookDb = getService();
    const parsedId = parseId(id);
    const versioned = !!contentType.versioning && !options?.skipVersioning;
    const uniqueGroups = getPersistedUniqueGroups(
      contentType.name,
      contentType.uniques,
    );
    const requestedUniqueGroups = uniqueGroups.filter((fields) =>
      fields.some((field) => field in data),
    );
    const needsPrevious =
      versioned ||
      requestedUniqueGroups.length > 0 ||
      hasContentHooks(contentType, ["beforeUpdate", "afterUpdate"]);
    const rawBefore = needsPrevious
      ? await db
          .collection(contentType.name)
          .findOne({ _id: parsedId }, context)
      : null;
    const current = rawBefore
      ? (transformObjectIdsToStrings(rawBefore) as unknown as DBOutput<T>)
      : undefined;
    const effectiveData = await runBeforeUpdateHook({
      db: hookDb,
      contentType,
      id: String(id),
      data,
      current,
      options,
    });

    assertImmutableOwnership(effectiveData);
    try {
      contentType.partialValidate(effectiveData);
    } catch (error) {
      if (error instanceof ZodError) {
        throw new DbErrorInvalidData("Invalid data for creation", error.issues);
      }
      throw error;
    }

    const affectedUniqueGroups = uniqueGroups.filter((fields) =>
      fields.some((field) => field in effectiveData),
    );

    if (affectedUniqueGroups.length) {
      try {
        const filter: Record<string, unknown> = {
          $and: [
            { _id: { $ne: parseId(id) } },
            {
              $or: affectedUniqueGroups.map((fields) => {
                const subFilter: Record<string, unknown> = {};
                fields.forEach((field) => {
                  const fieldValue =
                    field in effectiveData
                      ? (effectiveData as Record<string, unknown>)[field]
                      : (current as Record<string, unknown> | undefined)?.[
                          field
                        ];
                  const fieldSchema = contentType.fields[field];

                  // Si el campo es translatable, necesitamos comparar cada idioma
                  if (
                    fieldSchema &&
                    fieldSchema.getIsTranslatable() &&
                    typeof fieldValue === "object" &&
                    fieldValue !== null
                  ) {
                    // Para campos translatables, creamos condiciones para cada idioma
                    Object.entries(
                      fieldValue as Record<string, unknown>,
                    ).forEach(([lang, value]) => {
                      if (
                        value !== undefined &&
                        value !== null &&
                        value !== ""
                      ) {
                        subFilter[`${field}.${lang}`] = value;
                      }
                    });
                  } else {
                    // Para campos normales, comparación directa
                    subFilter[field] = fieldValue;
                  }
                });
                return subFilter;
              }),
            },
          ],
        };
        const checkUniques = await db
          .collection(contentType.name)
          .findOne(filter, context);

        if (checkUniques) {
          throw new DbErrorConflict(
            `Unique constraint violation`,
            `The combination of fields ${affectedUniqueGroups
              .map((fields) => fields.join(", "))
              .join(" or ")} must be unique.`,
          );
        }
      } catch (error) {
        if (context?.session) throw error;
        if (error instanceof DbError) throw error;
        throw new DbErrorUnknown(String(error));
      }
    }

    const nextRevision = versioned
      ? Number(rawBefore?._revision ?? 0) + 1
      : undefined;
    const noNullData = deepDeleteNulls(effectiveData) as Partial<DataInput<T>>;

    const nullData = Object.fromEntries(
      Object.entries(effectiveData).filter(([_, value]) => value === null),
    ) as Partial<DataInput<T>>;

    const rawResult = await db.collection(contentType.name).findOneAndUpdate(
      { _id: parsedId },
      {
        $set: {
          ...transformStringToObjectIds(noNullData),
          ...(contentType.schemaVersion
            ? { _schemaVersion: contentType.schemaVersion }
            : {}),
          ...(versioned ? { _revision: nextRevision } : {}),
          updatedAt: new Date(),
        },
        $unset: nullData,
      },
      { ...context, returnDocument: "after" },
    );

    const result = transformObjectIdsToStrings(rawResult) as DBOutput<T> | null;

    if (result === null) {
      throw new DbErrorNotFound("Document not found for update");
    }

    if (versioned) {
      await recordContentVersion(
        db,
        contentType,
        {
          operation: "update",
          actorId: options?.actorId,
          reason: options?.reason,
          before: rawBefore,
          after: rawResult,
          revision: nextRevision,
        },
        context,
      );
    }

    await runAfterUpdateHook({
      db: hookDb,
      contentType,
      id: String(id),
      document: result,
      previous: current,
      input: effectiveData,
      options,
    });

    return result;
  };
