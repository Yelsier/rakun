import {
  ensureRakunInitialized,
  getRakunBootstrapOptions,
  handleMediaBinaryUpload,
  handlePublicMediaRequest,
  type RakunBootstrapOptions,
  type MediaBinaryUploadResponse,
  runWithRakunRequestTrace,
} from "@rakun-kit/core";

import { rakunNextCrud } from "./crud";
import { rakunNextRealtime } from "./realtime";
import { applyRakunBootstrap } from "./bootstrap";
import { createRakunTaskHandler, type RakunTaskHandlerOptions } from "./tasks";
import { getLocalMediaServiceConfig, rakunNextLocalService } from "./media";
import type {
  RakunNextHandler,
  RakunNextIntegration,
  RakunNextRouteContext,
} from "./shared";
import {
  createResponseHeaderAdapter,
  getRouteSegments,
  headersToObject,
  normalizePathSegments,
} from "./shared";

export * from "@rakun-kit/core";
export * from "./translation";

export type RakunNextOptions = {
  bootstrap?: RakunBootstrapOptions | (() => RakunBootstrapOptions);
  healthPath?: string | false;
  integrations?: RakunNextIntegration[];
  tasks?: Omit<RakunTaskHandlerOptions, "bootstrap"> & { path?: string };
};

const jsonResponse = (status: number, body: unknown) => {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
    },
  });
};

const handleNextMediaBinaryUpload = async (request: Request) => {
  const responseHeaders = new Headers();
  let statusCode = 200;
  let body: string | Uint8Array | undefined;
  const headerAdapter = createResponseHeaderAdapter(responseHeaders);

  const responseAdapter = {
    get statusCode() {
      return statusCode;
    },
    set statusCode(value: number | undefined) {
      statusCode = value ?? 200;
    },
    setHeader: headerAdapter.setHeader,
    cookie: headerAdapter.cookie,
    end: (chunk?: string | Uint8Array) => {
      body = chunk;
    },
  } satisfies MediaBinaryUploadResponse;

  await handleMediaBinaryUpload(
    {
      headers: headersToObject(request.headers),
      body: request.body,
      signal: request.signal,
    },
    responseAdapter,
  );

  const responseBody =
    typeof body === "string" ? body : body ? Buffer.from(body) : undefined;

  return new Response(responseBody, {
    status: statusCode,
    headers: responseHeaders,
  });
};

const createHandler = (options: RakunNextOptions = {}): RakunNextHandler => {
  const {
    bootstrap,
    healthPath = "health",
    integrations = [rakunNextCrud()],
  } = options;
  const healthSegments =
    healthPath === false ? null : normalizePathSegments(healthPath);
  const taskSegments = normalizePathSegments(options.tasks?.path ?? "tasks");
  const taskHandler = options.tasks
    ? createRakunTaskHandler({ ...options.tasks, bootstrap })
    : undefined;

  return async (request: Request, context: RakunNextRouteContext) => {
    const segments = await getRouteSegments(context);
    if (taskHandler && segments.join("/") === taskSegments.join("/")) {
      return runWithRakunRequestTrace(
        request.method,
        new URL(request.url).pathname,
        () => taskHandler(request),
      );
    }
    if (bootstrap) {
      applyRakunBootstrap(bootstrap);
    }

    await ensureRakunInitialized();
    const bootstrapOptions = getRakunBootstrapOptions();
    const localMediaConfig = getLocalMediaServiceConfig(
      bootstrapOptions?.media,
    );
    const localMediaIntegration = localMediaConfig
      ? rakunNextLocalService(localMediaConfig)
      : null;
    const realtimeIntegration = rakunNextRealtime();

    return await runWithRakunRequestTrace(
      request.method,
      new URL(request.url).pathname,
      async () => {
        if (
          request.method === "GET" &&
          healthSegments &&
          segments.join("/") === healthSegments.join("/")
        ) {
          const headers = new Headers();
          headers.set("Cache-Control", "no-store");
          headers.set("Content-Type", "application/json; charset=utf-8");

          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers,
          });
        }

        const realtimeResponse = await realtimeIntegration({
          request,
          context,
          segments,
        });

        if (realtimeResponse) {
          return realtimeResponse;
        }

        const localMediaResponse = await localMediaIntegration?.({
          request,
          context,
          segments,
        });

        if (localMediaResponse) {
          return localMediaResponse;
        }

        if (
          (request.method === "GET" || request.method === "HEAD") &&
          segments[0] === "media"
        ) {
          const publicMediaResponse = await handlePublicMediaRequest({
            request,
            pathSegments: segments.slice(1),
          });
          if (publicMediaResponse) {
            return publicMediaResponse;
          }
        }

        if (
          bootstrapOptions?.media &&
          request.method === "POST" &&
          segments.join("/") === "media/upload"
        ) {
          return handleNextMediaBinaryUpload(request);
        }

        for (const integration of integrations) {
          const response = await integration({
            request,
            context,
            segments,
          });

          if (response) {
            return response;
          }
        }

        return jsonResponse(404, {
          message: "Route not found",
        });
      },
    );
  };
};

export const rakunNext = (options: RakunNextOptions = {}) => {
  const handler = createHandler(options);

  return {
    GET: handler,
    POST: handler,
    PUT: handler,
  };
};

export { rakunNextCrud } from "./crud";
export {
  authorizeRakunRealtimeRequest,
  createRakunSseResponse,
  rakunNextRealtime,
  type RakunNextRealtimeOptions,
} from "./realtime";
export { rakunNextLocalService } from "./media";
export * from "./media";
export * from "./shared";
export * from "./platform";
export * from "./tasks";
