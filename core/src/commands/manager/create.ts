import { getSpaceContext, assertSpaceImmutable } from '../../tenants/context'
import { checkOwnership } from "../../api/utils/checkOwnership";
import { getLocaleVariantGroupId } from "../../lib/localeVariants";
import { userOwner, supportsOwnership } from '../../lib/ownership'
import { defineDomainCommand } from "../run";
import { z } from "zod";
import { throwAppError } from "../../lib/errors";
import { Logger } from "../../lib/Logger";
import { getCommandDatabase as getMongoService } from "../context";
import { DbErrorInvalidData, DbErrorConflict } from "../../orm/dbService";
import type { RakunRequestContext } from "../../api/context";
import type { CreateInput } from "../../schemas/manager/create";
import { checkPermissions } from "../../api/utils/checkPermissions";
import { requireContentType } from "../../api/utils/requireContentType";
import { getContentPermission } from "../../lib/Permissions";
import { sanitizeManagerOutput } from "../../api/utils/sanitizeManagerOutput";
import { forbidContentTemplateAccess } from "../../api/routes/manager/template";
import { initializePrimaryLocaleVariantAssignments } from "../../api/utils/localeVariants";

const createHandlerCommand = async ({
  input,
  ctx,
  familySource,
}: {
  input: CreateInput;
  ctx: RakunRequestContext;
  familySource?: Record<string, unknown>;
}) => {
  const db = await getMongoService();
  const { contentType: contentTypeName } = input;
  const user = ctx.getUser();

  const contentType = requireContentType(contentTypeName);
  forbidContentTemplateAccess(contentType);
  const data = { ...(input.data as Record<string, unknown>) };
  assertSpaceImmutable(data)
  if (familySource) {
    const sourceId = familySource._id;
    if (typeof sourceId !== "string") {
      throwAppError("VALIDATION", { errors: [{ message: "A saved variant source is required" }] });
    }
    await checkOwnership({ ctx, contentType, id: sourceId, permission: "updateAny" });
    familySource = await db.get(contentType, sourceId) as Record<string, unknown>;
    data._localeVariantGroupId = getLocaleVariantGroupId(familySource as Record<string, unknown> & { _id: string });
    data._localeVariantRole = "variant";
  }
  if (!familySource) {
    delete data._localeVariantGroupId
    delete data._localeVariantName
    delete data._localeVariantRole
  }

  const createPermission = getContentPermission(contentType, "own");

  if (createPermission) {
    checkPermissions(user, [createPermission]);
  }

  if (contentType.name === "Route") {
    throwAppError("FORBIDDEN", {
      reason:
        "Routes are defined in the API and cannot be created from manager",
    });
  }

  try {
    const parsedInput = contentType.validate({
      ...data,
      owner: supportsOwnership(contentType) ? familySource?.owner ?? (getSpaceContext()?.tenantId ? { type: 'tenant', id: getSpaceContext()!.tenantId! } : userOwner(user._id)) : undefined,
      createdBy: familySource ? familySource.createdBy : user._id,
      updatedBy: user._id,
    });
    Logger.addTrace("manager.create: input validated");

    const created = await db.create(contentType, parsedInput, {
      actorId: user._id,
    });
    Logger.addTrace("manager.create: db create success", { id: created._id });

    await initializePrimaryLocaleVariantAssignments({
      contentType,
      document: created,
    });

    return sanitizeManagerOutput(created, contentType);
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof DbErrorInvalidData) {
      throwAppError("VALIDATION", {
        errors: error.issues,
      });
    }
    if (error instanceof DbErrorConflict) {
      throwAppError("CONFLICT", {
        message: error.message,
        key: error.details as string,
      });
    }

    throw error;
  }
};

export const createHandler = defineDomainCommand(createHandlerCommand);
