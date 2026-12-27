import { resolveTenantUser } from '../../../../tenants/context'
import z from "zod";
import {
  getAppErrorStatusCode,
  isAppError,
  throwAppError,
} from "../../../../lib/errors";
import { Logger } from "../../../../lib/Logger";
import { getMediaService } from "../../../../media";
import { optimizeMediaUpload } from "../../../../media/mediaOptimization";
import { createRequestContext } from "../../../context";
import {
  recordApiError,
  recordApiOperationSuccess,
  setApiSuccessEventData,
} from "../../../operations/apiEventLog";
import { checkPermissions } from "../../../utils/checkPermissions";
import type { RakunRequestContext } from "../../../context";
import type { CookieOptions } from "../../../context";
import { verifyMediaUploadToken } from "../../../utils/mediaUploadToken";
import { decodeMediaUploadFileName } from "../../../utils/mediaUploadFileName";

const uploadHeadersSchema = z.object({
  key: z.string().min(1),
  access: z.enum(["public", "private"]).default("public"),
  fileName: z.string().min(1),
  fileNameEncoding: z.string().optional(),
  mime: z.string().min(1).optional(),
  optimizeRaw: z.string().optional(),
  purpose: z.enum(["profileAvatar"]).optional(),
  uploadToken: z.string().min(1),
});

const parseCookieHeader = (cookieHeader: string | undefined) => {
  if (!cookieHeader) return {};
  return Object.fromEntries(
    cookieHeader
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const idx = part.indexOf("=");
        if (idx === -1) return [part, ""];
        return [part.slice(0, idx), decodeURIComponent(part.slice(idx + 1))];
      }),
  );
};

export type MediaBinaryUploadRequest = {
  headers: Record<string, string | string[] | undefined>;
} & (
  | NodeJS.ReadableStream
  | {
      body: ReadableStream<Uint8Array> | null;
      signal?: AbortSignal;
    }
);

export type MediaBinaryUploadResponse = {
  statusCode?: number;
  setHeader: (name: string, value: string | string[]) => void;
  end: (chunk?: string | Uint8Array) => void;
  cookie?: (name: string, value: string, options?: CookieOptions) => void;
};

const getHeader = (
  req: MediaBinaryUploadRequest,
  name: string,
): string | undefined => {
  const header = req.headers[name.toLowerCase()];

  if (Array.isArray(header)) {
    return header[0];
  }

  return header;
};

class UploadBodyError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = "UploadBodyError";
  }
}

const readBodyBuffer = async (
  req: MediaBinaryUploadRequest,
  maxBytes: number,
): Promise<Buffer> => {
  const chunks: Buffer[] = [];
  let total = 0;
  const append = (chunk: Uint8Array | string) => {
    total +=
      typeof chunk === "string" ? Buffer.byteLength(chunk) : chunk.byteLength;
    if (total > maxBytes) {
      throw new UploadBodyError("Upload body exceeds signed size", 413);
    }
    const buffer =
      typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk);
    chunks.push(buffer);
  };

  // Express may add an undefined `body` property to an IncomingMessage.
  // Node streams are identified by their event API, not by that property.
  if (!("on" in req)) {
    if (req.signal?.aborted)
      throw new UploadBodyError("Upload body was aborted", 400);
    if (!req.body) return Buffer.alloc(0);
    const reader = req.body.getReader();
    const abort = () => {
      void reader.cancel().catch(() => undefined);
    };
    req.signal?.addEventListener("abort", abort, { once: true });
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (req.signal?.aborted)
          throw new UploadBodyError("Upload body was aborted", 400);
        if (done) break;
        append(value);
      }
    } catch (error) {
      // Cancel the producer before releasing the lock, without waiting on a
      // potentially uncooperative remote source to acknowledge cancellation.
      void reader.cancel().catch(() => undefined);
      if (error instanceof UploadBodyError) throw error;
      throw new UploadBodyError("Failed to read upload body", 400);
    } finally {
      req.signal?.removeEventListener("abort", abort);
      reader.releaseLock();
    }
    return Buffer.concat(chunks, total);
  }

  if (
    ("destroyed" in req && req.destroyed) ||
    ("aborted" in req && req.aborted)
  ) {
    throw new UploadBodyError("Upload body was aborted", 400);
  }
  if ("readableEnded" in req && req.readableEnded) return Buffer.alloc(0);

  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      req.removeListener("data", data);
      req.removeListener("end", end);
      req.removeListener("error", fail);
      req.removeListener("aborted", aborted);
      req.removeListener("close", aborted);
    };
    const fail = (error: unknown) => {
      req.pause();
      cleanup();
      reject(
        error instanceof UploadBodyError
          ? error
          : new UploadBodyError("Failed to read upload body", 400),
      );
    };
    const data = (chunk: Buffer | string) => {
      try {
        append(chunk);
      } catch (error) {
        fail(error);
      }
    };
    const end = () => {
      cleanup();
      resolve();
    };
    const aborted = () =>
      fail(new UploadBodyError("Upload body was aborted", 400));
    req.on("end", end);
    req.on("error", fail);
    req.on("aborted", aborted);
    req.on("close", aborted);
    req.on("data", data);
  });

  return Buffer.concat(chunks, total);
};

const sanitizeMime = (value: string | undefined): string => {
  if (!value) return "application/octet-stream";
  return value.split(";")[0]?.trim() || "application/octet-stream";
};

export const isMissingStorageObjectError = (error: unknown): boolean => {
  if (!error || typeof error !== "object") return false;
  const value = error as {
    name?: string;
    code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    value.$metadata?.httpStatusCode === 404 ||
    value.name === "NotFound" ||
    value.name === "NoSuchKey" ||
    value.code === "NotFound" ||
    value.code === "NoSuchKey" ||
    value.code === "ENOENT"
  );
};

const assertObjectDoesNotExist = async ({
  key,
  access,
}: {
  key: string;
  access: "public" | "private";
}) => {
  const media = getMediaService();
  try {
    await media.rawAdapter.headObject({ key, access });
  } catch (error) {
    if (isMissingStorageObjectError(error)) return;
    throw error;
  }

  throwAppError("CONFLICT", {
    message: "Media object already exists",
    key,
  });
};

const sendJson = (
  res: MediaBinaryUploadResponse,
  statusCode: number,
  body: unknown,
) => {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
};

const sendUploadError = async ({
  res,
  ctx,
  statusCode,
  body,
}: {
  res: MediaBinaryUploadResponse;
  ctx: RakunRequestContext;
  statusCode: number;
  body: { message: string };
}) => {
  const error = new Error(body.message);
  error.name = "MediaUploadError";
  await recordApiError({
    name: "manager.media.uploadBinary",
    operation: { kind: "mutation", method: "POST" },
    ctx,
    error,
    statusCode,
    boundary: true,
  });
  sendJson(res, statusCode, body);
};

export async function handleMediaBinaryUpload(
  req: MediaBinaryUploadRequest,
  res: MediaBinaryUploadResponse,
) {
  let requestContext: RakunRequestContext | undefined;

  try {
    let ctx = await createRequestContext({
      headers: req.headers,
      cookies: parseCookieHeader(getHeader(req, "cookie")),
      res,
    });
    requestContext = ctx;
    const tenantId = getHeader(req, 'x-rakun-tenant');
    if (tenantId) {
      const effective = await resolveTenantUser(ctx.getUser(), tenantId);
      ctx = { ...ctx, tenantId, user: effective, getUser: () => effective };
      requestContext = ctx;
    }
    const user = ctx.getUser();

    const rawHeaders = uploadHeadersSchema.parse({
      key: getHeader(req, "x-cms-upload-key"),
      access: getHeader(req, "x-cms-upload-access") || undefined,
      fileName: getHeader(req, "x-cms-upload-file-name"),
      fileNameEncoding:
        getHeader(req, "x-cms-upload-file-name-encoding") || undefined,
      mime: getHeader(req, "x-cms-upload-mime") || undefined,
      optimizeRaw: getHeader(req, "x-cms-upload-optimize") || undefined,
      purpose: getHeader(req, "x-cms-upload-purpose") || undefined,
      uploadToken: getHeader(req, "x-cms-upload-token"),
    });
    const parsedHeaders = {
      ...rawHeaders,
      fileName: decodeMediaUploadFileName(
        rawHeaders.fileName,
        rawHeaders.fileNameEncoding,
      ),
    };
    const tokenPayload = verifyMediaUploadToken(parsedHeaders.uploadToken);
    if (
      !tokenPayload ||
      !Number.isSafeInteger(tokenPayload.size) ||
      tokenPayload.size <= 0
    ) {
      await sendUploadError({
        res,
        ctx,
        statusCode: 403,
        body: {
          message: "Invalid or expired upload token",
        },
      });
      return;
    }

    const mime = sanitizeMime(
      parsedHeaders.mime || getHeader(req, "content-type") || undefined,
    );
    if (
      tokenPayload.userId !== user._id ||
      (tokenPayload.tenantId ?? undefined) !== ctx.tenantId ||
      tokenPayload.key !== parsedHeaders.key ||
      tokenPayload.access !== parsedHeaders.access ||
      tokenPayload.mime !== mime ||
      (tokenPayload.purpose ?? undefined) !==
        (parsedHeaders.purpose ?? undefined)
    ) {
      await sendUploadError({
        res,
        ctx,
        statusCode: 403,
        body: {
          message: "Upload token does not match upload metadata",
        },
      });
      return;
    }

    Logger.addTrace("manager.media.uploadBinary: headers parsed", {
      key: parsedHeaders.key,
      access: parsedHeaders.access,
      fileName: parsedHeaders.fileName,
      mime: parsedHeaders.mime,
      optimize: Boolean(parsedHeaders.optimizeRaw),
    });

    if (parsedHeaders.purpose === "profileAvatar") {
      if (!mime.startsWith("image/")) {
        await sendUploadError({
          res,
          ctx,
          statusCode: 400,
          body: { message: "Profile avatars must be images." },
        });
        return;
      }
    } else {
      checkPermissions(user, ["content.Media.own"]);
    }

    const rawBody = await readBodyBuffer(req, tokenPayload.size);
    Logger.addTrace("manager.media.uploadBinary: body read", {
      size: rawBody.length,
    });
    if (rawBody.length === 0) {
      await sendUploadError({
        res,
        ctx,
        statusCode: 400,
        body: { message: "Empty upload body" },
      });
      return;
    }
    if (rawBody.length !== tokenPayload.size) {
      await sendUploadError({
        res,
        ctx,
        statusCode: 400,
        body: { message: "Upload size does not match signed size" },
      });
      return;
    }

    const optimizeOptions = parsedHeaders.optimizeRaw
      ? (() => {
          try {
            return JSON.parse(parsedHeaders.optimizeRaw);
          } catch {
            throw new z.ZodError([
              {
                code: "custom",
                message: "Invalid optimize options JSON",
                path: ["x-cms-upload-optimize"],
              },
            ]);
          }
        })()
      : undefined;
    const optimized = await optimizeMediaUpload({
      buffer: rawBody,
      mime,
      fileName: parsedHeaders.fileName,
      key: parsedHeaders.key,
      optimizeOptions,
    });
    Logger.addTrace("manager.media.uploadBinary: media optimization resolved", {
      key: optimized.key,
      mime: optimized.mime,
      size: optimized.size,
      optimized: optimized.optimized,
      hasPreview: Boolean(optimized.preview),
    });

    const media = getMediaService();
    Logger.addTrace("manager.media.uploadBinary: media service ready");
    const additionalSources = (optimized.sources ?? []).filter(
      (source) => source.key !== optimized.key,
    );
    const objects = [
      {
        key: optimized.key,
        mime: optimized.mime,
        content: optimized.content,
      },
      ...(optimized.sizes ?? []),
      ...additionalSources,
    ];
    await Promise.all(
      objects.map((object) =>
        assertObjectDoesNotExist({
          key: object.key,
          access: parsedHeaders.access,
        }),
      ),
    );

    const storedKeys: string[] = [];
    try {
      for (const object of objects) {
        await media.rawAdapter.putObject({
          key: object.key,
          access: parsedHeaders.access,
          mime: object.mime,
          content: object.content,
        });
        storedKeys.push(object.key);
      }
    } catch (error) {
      await Promise.allSettled(
        storedKeys.map((key) =>
          media.rawAdapter.deleteObject({
            key,
            access: parsedHeaders.access,
          }),
        ),
      );
      throw error;
    }
    Logger.addTrace("manager.media.uploadBinary: objects stored", {
      count: objects.length,
      responsiveSizes: optimized.sizes?.length ?? 0,
      videoSources: optimized.sources?.length ?? 0,
    });

    setApiSuccessEventData(ctx, {
      inputMime: mime,
      outputMime: optimized.mime,
      optimized: optimized.optimized,
      format: optimized.optimizedFormat ?? null,
      generatedSizes: optimized.sizes?.length ?? 0,
      generatedSources: optimized.sources?.length ?? 0,
    });
    await recordApiOperationSuccess({
      name: "manager.media.uploadBinary",
      operation: { kind: "mutation", method: "POST" },
      ctx,
    });

    Logger.addTrace("manager.media.uploadBinary: response ready");
    sendJson(res, 200, {
      key: optimized.key,
      access: parsedHeaders.access,
      size: optimized.size,
      mime: optimized.mime,
      fileName: optimized.fileName,
      width: optimized.width,
      height: optimized.height,
      orientation: optimized.orientation,
      sizes: optimized.sizes?.map(({ content: _, ...size }) => size),
      sources: optimized.sources?.map(({ content: _, ...source }) => source),
      previewUrl: optimized.preview?.dataUrl,
      previewMime: optimized.preview?.mime,
      optimized: optimized.optimized,
      optimizedFormat: optimized.optimizedFormat,
      optimizationQuality: optimized.optimizationQuality,
      originalSize: optimized.originalSize,
    });
  } catch (error) {
    Logger.addTrace("manager.media.uploadBinary: handler failed");
    Logger.error("manager.media.uploadBinary failed", {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });

    const statusCode = isAppError(error)
      ? (getAppErrorStatusCode(error) ?? 500)
      : error instanceof z.ZodError
        ? 400
        : error instanceof UploadBodyError
          ? error.statusCode
          : 500;
    await recordApiError({
      name: "manager.media.uploadBinary",
      operation: { kind: "mutation", method: "POST" },
      ctx: requestContext,
      error,
      statusCode,
      boundary: true,
    });

    if (isAppError(error)) {
      sendJson(res, getAppErrorStatusCode(error) ?? 500, {
        message: error.message,
      });
      return;
    }

    if (error instanceof z.ZodError) {
      sendJson(res, 400, {
        message: "Invalid upload headers",
        issues: error.issues,
      });
      return;
    }

    if (error instanceof UploadBodyError) {
      sendJson(res, error.statusCode, {
        message: error.message,
      });
      return;
    }

    if (error instanceof Error) {
      sendJson(res, 500, {
        message: error.message,
      });
      return;
    }

    sendJson(res, 500, {
      message: "Unknown upload error",
    });
  } finally {
    if (!("on" in req)) {
      if (req.body && !req.body.locked)
        void req.body.cancel().catch(() => undefined);
    } else {
      // Stop an incomplete Node request without destroying the response socket.
      req.pause();
    }
  }
}
