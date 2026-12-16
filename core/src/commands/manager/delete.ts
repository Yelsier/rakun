import {
  getCommandScope,
  mapSequential,
  getCommandDatabase as getMongoService,
} from "../context";
import { defineDomainCommand } from "../run";
import { throwAppError } from "../../lib/errors";
import { Logger } from "../../lib/Logger";
import {
  ContentComment,
  ContentCommentReadState,
  ContentReview,
  ContentReviewDecision,
  ManagerNotification,
  Media,
} from "../../internal-content-types";
import type { RakunRequestContext } from "../../api/context";
import type { DeleteInput } from "../../schemas/manager/delete";
import { checkOwnership } from "../../api/utils/checkOwnership";
import { deleteMediaStorage } from "../../api/routes/manager/media/deleteMediaStorage";
import { requireContentType } from "../../api/utils/requireContentType";
import { checkRevalidatePath } from "../../api/utils/routes/revalidatePath";
import {
  publishDeletedContentChanges,
  publishLocaleVariantChanges,
} from "../../api/utils/realtime";
import { prepareLocaleVariantRemoval } from "../../api/utils/localeVariants";
import { forbidContentTemplateAccess } from "../../api/routes/manager/template";
import {
  getLocaleVariantGroupId,
  getLocaleVariantRole,
  LOCALE_VARIANT_GROUP_FIELD,
} from "../../lib/localeVariants";
import { isRouteableContentType } from "../../lib/routeableContent";
import { getCollaborationService } from "../../collaboration";
import { getContentCollaborationRoomId } from "../../api/routes/manager/contentCollaboration";

const deleteHandlerCommand = async ({
  input,
  ctx,
}: {
  input: DeleteInput;
  ctx: RakunRequestContext;
}) => {
  const db = await getMongoService();
  const { contentType: contentTypeName, id } = input;
  const contentType = requireContentType(contentTypeName);
  forbidContentTemplateAccess(contentType);

  await checkOwnership({
    ctx,
    contentType,
    id,
    permission: "deleteAny",
  });

  if (contentType.name === "Route") {
    throwAppError("FORBIDDEN", {
      reason:
        "Routes are defined in the API and cannot be deleted from manager",
    });
  }

  const current = isRouteableContentType(contentType.name)
    ? ((await db.get(contentType, id)) as Record<string, unknown> & {
        _id: string;
      })
    : undefined;
  const groupedTrashedVariants =
    current?._trashed === true && getLocaleVariantRole(current) === "primary"
      ? ((
          await db.list(contentType, {
            filter: {
              _trashed: true,
              [LOCALE_VARIANT_GROUP_FIELD]: getLocaleVariantGroupId(current),
            },
            options: { limit: "all", fields: ["_id"] },
          })
        ).items as Array<{ _id: string }>)
      : [];
  const documentIds = [
    id,
    ...groupedTrashedVariants
      .map((document) => document._id)
      .filter((documentId) => documentId !== id),
  ];
  const documentIdSet = new Set(documentIds);
  const documentIdFilter =
    documentIds.length === 1 ? id : ({ $in: documentIds } as const);

  for (const documentId of documentIds.slice(1)) {
    await checkOwnership({
      ctx,
      contentType,
      id: documentId,
      permission: "deleteAny",
    });
  }

  const dependencies = (
    await mapSequential(documentIds, async (documentId) => ({
      documentId,
      dependencies: await db.findDependencies(contentType, documentId),
    }))
  ).flatMap(({ documentId, dependencies: items }) =>
    items
      .filter(
        (dependency) =>
          dependency.contentType !== contentType.name ||
          !documentIdSet.has(dependency._id),
      )
      .map((dependency) => ({ documentId, dependency })),
  );
  Logger.addTrace("manager.delete: dependencies resolved", {
    count: dependencies.length,
    documents: documentIds.length,
  });

  if (contentType.name === Media.name) {
    const videosUsingPoster = await db.list(Media, {
      filter: { posterMediaId: id },
      options: { limit: "all", fields: ["_id"] },
    });
    if (videosUsingPoster.items.length > 0) {
      throwAppError("CONFLICT", {
        key: "DEPENDENCIES_FOUND",
        message: "Remove this image from video posters before deleting it",
      });
    }
  }

  if (dependencies.length > 0) {
    throwAppError("CONFLICT", {
      message: `Cannot delete item. It is referenced by other items: ${dependencies
        .map(
          ({ documentId, dependency }) =>
            `${dependency.contentType} (${dependency._id}) -> ${documentId}`,
        )
        .join(", ")}`,
      key: "DEPENDENCIES_FOUND",
    });
  }

  if (contentType.name === Media.name) {
    const media = await db.get(Media, id);
    await deleteMediaStorage({
      mediaItems: [media],
      traceName: "manager.delete.media",
    });
  }

  const localeVariantRemoval = await prepareLocaleVariantRemoval({
    contentType,
    id,
  });
  const user = ctx.getUser();
  const reviews = await db.list(ContentReview, {
    filter: {
      contentType: contentType.name,
      documentId: documentIdFilter,
    } as never,
    options: { limit: "all", fields: ["_id"] },
  });

  await db.delete(contentType, { _id: documentIdFilter } as never, {
    actorId: user._id,
  });
  await db.delete(
    ContentComment,
    {
      contentType: contentType.name,
      documentId: documentIdFilter,
    } as never,
    { actorId: user._id },
  );
  await db.delete(
    ContentCommentReadState,
    {
      contentType: contentType.name,
      documentId: documentIdFilter,
    } as never,
    { actorId: user._id },
  );
  await db.delete(
    ManagerNotification,
    {
      contentType: contentType.name,
      documentId: documentIdFilter,
    } as never,
    { actorId: user._id },
  );
  if (reviews.items.length > 0) {
    await db.delete(
      ContentReviewDecision,
      { reviewId: { $in: reviews.items.map((review) => review._id) } } as never,
      { actorId: user._id },
    );
  }
  await db.delete(
    ContentReview,
    {
      contentType: contentType.name,
      documentId: documentIdFilter,
    } as never,
    { actorId: user._id },
  );
  Logger.addTrace("manager.delete: db delete success", {
    documents: documentIds.length,
  });
  if (!getCommandScope()) {
    const collaborationCleanup = await Promise.allSettled(
      documentIds.map((documentId) =>
        getCollaborationService().delete(
          getContentCollaborationRoomId(contentType.name, documentId),
        ),
      ),
    );
    const collaborationCleanupFailures = collaborationCleanup.filter(
      (result) => result.status === "rejected",
    ).length;
    if (collaborationCleanupFailures > 0) {
      Logger.warn("Could not remove deleted content collaboration rooms", {
        contentType: contentType.name,
        failures: collaborationCleanupFailures,
      });
    }
  }
  await checkRevalidatePath({
    contentType: contentType.name,
    contentTypeId: localeVariantRemoval.revalidateContentTypeId,
    operation:
      localeVariantRemoval.revalidateContentTypeId === id ? "delete" : "update",
  });

  publishDeletedContentChanges(contentType.name, documentIds);
  if (current) {
    publishLocaleVariantChanges(contentType.name);
  }

  return { ok: true };
};

export const deleteHandler = defineDomainCommand(deleteHandlerCommand);
