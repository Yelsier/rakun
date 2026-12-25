import { supportsOwnership } from '../../lib/ownership'
import { spaceFilter } from '../../tenants/context'
import { assertSpaceWrite } from '../../tenants/context'
import { getSpaceContext } from '../../tenants/context'
import { validateSpaceReferences } from '../../tenants/persistence'
import { scopedFilter } from '../../tenants/context'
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
  DbErrorUnknown,
} from "../dbService";
import type { DBService } from "../dbService";
import { transformObjectIdsToStrings } from "../utils/transformObjectIdsToStrings";
import { transformStringToObjectIds } from "../utils/transformStringToObjectIds";
import ContentType from "../../lib/ContentType";
import { DataInput, Filter } from "../../lib/types";
import {
  runAfterUpdateManyHook,
  runBeforeUpdateManyHook,
} from "../../api/hooks/runContentHooks";

export const updateManyHandler =
  (db: Db, getService: () => DBService, context?: MongoOperationContext) =>
  async <T extends ContentType>(
    contentType: T,
    filter: Filter<T>,
    data: Partial<DataInput<T>>,
    options?: DBMutationOptions,
  ): Promise<{ updatedCount: number }> => {
    checkFailureCase("UpdateError");
    assertSpaceWrite(contentType);
    filter = scopedFilter(contentType, filter, 'updateAny') as never;
    assertImmutableOwnership(data)
    if (['ManagerUser', 'ManagerRole'].includes(contentType.name)) {
      const identities = await db.collection(contentType.name).find(transformStringToObjectIds(filter), context).toArray()
      for (const identity of identities) assertMutableIdentity(contentType, String(identity._id))
    }
    const hookDb = getService();
    const effectiveData = await runBeforeUpdateManyHook({
      db: hookDb,
      contentType,
      filter,
      data,
      options,
    });

    assertImmutableOwnership(effectiveData);
    await validateSpaceReferences(db, contentType, effectiveData, getSpaceContext()?.tenantId, context);
    if (getSpaceContext() && supportsOwnership(contentType) && Object.keys(effectiveData).some((key) => !['updatedBy', '_visibility', '_trashed', '_visibilityBeforeTrash', 'trashedAt', 'trashedBy'].includes(key))) {
      (effectiveData as Record<string, unknown>)._editorialRoleId = getSpaceContext()!.user.role._id;
    }
    try {
      contentType.partialValidate(effectiveData);
    } catch (error) {
      if (error instanceof ZodError) {
        throw new DbErrorInvalidData("Invalid data for creation", error.issues);
      }
      throw error;
    }

    if (
      contentType.uniques?.length &&
      contentType.uniques.some((fields) =>
        fields.some((f) => f in effectiveData),
      )
    ) {
      try {
        const fullFilter: Record<string, unknown> = {
          $and: [
            // Excluir los documentos que se están actualizando
            { $nor: [transformStringToObjectIds(filter)] },
            {
              $or: contentType.uniques!.map((fields) => {
                const subFilter: Record<string, unknown> = getSpaceContext() ? spaceFilter(getSpaceContext()?.tenantId) : {};
                fields.forEach((field) => {
                  if (field in effectiveData) {
                    const fieldValue = (
                      effectiveData as Record<string, unknown>
                    )[field];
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
                  }
                });
                return subFilter;
              }),
            },
          ],
        };
        const checkUniques = await db
          .collection(contentType.name)
          .findOne(fullFilter, context);

        if (checkUniques) {
          throw new DbErrorConflict(
            `Unique constraint violation`,
            `The combination of fields ${contentType.uniques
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

    const noNullData = Object.fromEntries(
      Object.entries(effectiveData).filter(([_, value]) => value !== null),
    ) as Partial<DataInput<T>>;

    const nullData = Object.fromEntries(
      Object.entries(effectiveData).filter(([_, value]) => value === null),
    ) as Partial<DataInput<T>>;

    const result = transformObjectIdsToStrings(
      await db.collection(contentType.name).updateMany(
        transformStringToObjectIds(filter),
        {
          $set: {
            ...transformStringToObjectIds(noNullData),
            updatedAt: new Date(),
          },
          $unset: nullData,
        },
        context,
      ),
    );

    await runAfterUpdateManyHook({
      db: hookDb,
      contentType,
      filter,
      data: effectiveData,
      updatedCount: result.modifiedCount,
      options,
    });

    return { updatedCount: result.modifiedCount };
  };
