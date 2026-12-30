import { getPublicContext } from '../../tenants/publicContext'
import { getSpaceContext } from '../../tenants/context'
import { validateManagerReferences } from '../../tenants/persistence'
import { getCommandScope } from "../../commands/context";
import type { Db } from "mongodb";

import { ContentTemplate } from "../../internal-content-types";
import type ContentType from "../../lib/ContentType";
import {
  composeTemplateModules,
  getTemplateModuleKey,
} from "../../lib/templateComposition";
import { isRecord } from "../../lib/utils/isRecord";
import { getPlatform } from "../../platform";
import { Logger } from "../../lib/Logger";
import { ITERATOR_FIELD_NAME } from "../../lib/systemFields";
import type { DBMutationOptions, DBService } from "../../orm/dbService";
import { DbErrorConflict } from "../../orm/dbService";
import { transformStringToObjectIds } from "../../orm/utils/transformStringToObjectIds";
import { parseId } from "../../orm/utils/parseId";
import { parsePreviewData, serializePreviewData } from "./previewData";

export type ContentTemplateState = {
  configured: boolean;
  modules?: unknown[];
  revision?: number;
};

export class ContentTemplateValidationError extends Error {}

export const validateContentTemplate = (
  contentType: ContentType,
  modules: unknown,
): unknown[] => {
  if (!contentType.hasTemplate || !contentType.hasIterator) {
    throw new ContentTemplateValidationError(
      `Content type "${contentType.name}" does not have a template.`,
    );
  }

  const templateField = contentType.fields[ITERATOR_FIELD_NAME];
  const normalized = templateField.getSchema().parse(modules);
  if (!Array.isArray(normalized)) {
    throw new ContentTemplateValidationError("Invalid template modules.");
  }
  const keys = normalized.map(getTemplateModuleKey);
  if (new Set(keys).size !== keys.length) {
    throw new ContentTemplateValidationError(
      "Template module IDs must be unique.",
    );
  }

  return normalized.map((module, index) => ({ ...module, uid: keys[index] }));
};

export const getContentTemplate = async (
  db: DBService,
  contentType: ContentType,
): Promise<ContentTemplateState> => {
  if (!contentType.hasTemplate) return { configured: false };

  const template = await db.find(ContentTemplate, {
    contentType: contentType.name,
    tenantId: getSpaceContext()?.tenantId ?? getPublicContext()?.contentTenantId ?? null,
  } as never);
  if (!template) return { configured: false };

  try {
    return {
      configured: true,
      modules: validateContentTemplate(
        contentType,
        parsePreviewData(template.payload),
      ),
      revision: template.revision,
    };
  } catch (error) {
    Logger.error(
      `contentTemplate: invalid template for ${contentType.name}`,
      error as Error,
    );
    return { configured: false };
  }
};

export const saveContentTemplate = async ({
  contentType,
  db,
  expectedRevision,
  modules,
  options,
}: {
  contentType: ContentType;
  db: DBService;
  expectedRevision?: number;
  modules: unknown;
  options?: DBMutationOptions;
}): Promise<ContentTemplateState> => {
  const modulesWithIds = Array.isArray(modules)
    ? modules.map((module) =>
        isRecord(module) && module.uid === undefined
          ? { ...module, uid: getPlatform().crypto.randomUUID() }
          : module,
      )
    : modules;
  const value = validateContentTemplate(contentType, modulesWithIds);
  await validateManagerReferences(contentType, { modules: value }, db);
  const current = await db.find(ContentTemplate, {
    contentType: contentType.name,
    tenantId: getSpaceContext()?.tenantId ?? getPublicContext()?.contentTenantId ?? null,
  } as never);

  if (!current) {
    const created = await db.create(
      ContentTemplate,
      {
        _type: ContentTemplate.name,
        contentType: contentType.name,
        payload: serializePreviewData(value),
        revision: 1,
        createdBy: options?.actorId,
        updatedBy: options?.actorId,
      },
      options,
    );

    return { configured: true, modules: value, revision: created.revision };
  }

  if (expectedRevision === undefined || current.revision !== expectedRevision) {
    throw new DbErrorConflict(
      `The template for "${contentType.name}" was modified by another user.`,
    );
  }

  const revision = current.revision + 1;
  const scoped = getCommandScope();
  const rawDb = scoped || getSpaceContext()?.tenantId ? undefined : (db.rawDB as Partial<Db> | undefined);
  if (scoped || getSpaceContext()?.tenantId) {
    const result = await db.updateMany(
      ContentTemplate,
      { _id: current._id, revision: expectedRevision },
      {
        payload: serializePreviewData(value),
        revision,
        updatedBy: options?.actorId,
      },
      options,
    );
    if (result.updatedCount !== 1)
      throw new DbErrorConflict(
        `The template for "${contentType.name}" was modified by another user.`,
      );
  } else if (rawDb?.collection) {
    const updated = await rawDb
      .collection(ContentTemplate.name)
      .findOneAndUpdate(
        {
          _id: parseId(current._id),
          revision: expectedRevision,
        },
        {
          $set: transformStringToObjectIds({
            payload: serializePreviewData(value),
            revision,
            updatedBy: options?.actorId,
            updatedAt: new Date(),
          }),
        },
        { returnDocument: "after" },
      );

    if (!updated) {
      throw new DbErrorConflict(
        `The template for "${contentType.name}" was modified by another user.`,
      );
    }
  } else {
    await db.update(
      ContentTemplate,
      current._id,
      {
        payload: serializePreviewData(value),
        revision,
        updatedBy: options?.actorId,
      },
      options,
    );
  }

  return { configured: true, modules: value, revision };
};

export const applyContentTemplate = (
  templateModules: unknown[],
  contentModules: unknown[],
  templateOrder: readonly string[] = [],
): unknown[] => {
  return composeTemplateModules(
    templateModules,
    contentModules,
    templateOrder,
  ).map(({ module }) => module);
};
