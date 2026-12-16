import express from "express";

import { defineOperation, sseRealtime } from "@rakun-kit/core";
import {
  createExpressPlatform,
  initializeRakunExpress,
  rakunExpress,
  shutdownRakun,
} from "@rakun-kit/express";
import type { ServerResponse } from "node:http";
import { createLocalMediaServiceConfig } from "@rakun-kit/express/media";
import { createResendMailServiceConfig } from "@rakun-kit/resend";
import { z } from "zod";

import { Footer, Header, Page, previewContentTypes } from "./content-types";
import { env } from "./env";
import { previewManagerLanguages } from "./manager-locales";
import { seedPreviewData } from "./seed";

await initializeRakunExpress({
  literals: {},
  internalContentTypes: {
    Page,
  },
  contentTypes: previewContentTypes,
  managerLanguages: previewManagerLanguages,
  platform: createExpressPlatform({
    realtime: sseRealtime(),
  }),
  eventSystem: {
    enabled: process.env.RAKUN_EVENT_SYSTEM_ENABLED === "true",
    executor: { intervalMs: 1000, batchSize: 20, leaseMs: 30_000 },
  },
  routes: [
    {
      key: "pages",
      contentType: Page.name,
      field: "slug",
      hasPage: true,
      dynamic: false,
      defaultBasePath: "",
      layout: [
        { key: "header", contentType: Header.name },
        { type: "content" },
        { key: "footer", contentType: Footer.name },
      ],
    },
  ],
  mongo: {
    MONGO_URI: env.mongoUri,
    ENVIRONMENT: "development",
  },
  media: createLocalMediaServiceConfig({
    rootDir: env.mediaDir,
    baseUrl: env.apiBasePath,
    publicBaseUrl: env.apiBasePath,
    tokenSecret: env.mediaTokenSecret,
    defaultAccess: "private",
  }),
  mail:
    env.resendApiKey && env.mailFrom
      ? createResendMailServiceConfig({
          apiKey: env.resendApiKey,
          defaultFrom: env.mailFrom,
        })
      : undefined,
  accountRecovery:
    env.resendApiKey && env.mailFrom
      ? {
          passwordReset: {
            createUrl: (token) =>
              `${env.managerPublicUrl.replace(/\/+$/, "")}/reset-password?token=${encodeURIComponent(token)}`,
          },
        }
      : undefined,
  apiOperations: {
    "demo.helloWorld": defineOperation<
      { text: string },
      { message: string },
      "query",
      "get",
      "public"
    >({
      access: "public",
      kind: "query",
      method: "get",
      description: "Return a hello world message with the provided text",
      input: z.object({
        text: z.string().default("world"),
      }),
      output: z.object({
        message: z.string(),
      }),
      resolve: ({ input }) => ({
        message: `Hello ${input.text}`,
      }),
    }),
  },
  logger: {
    level: "debug",
    prettify: true,
  },
});

const app = express();

app.use(env.apiBasePath, (req, res, next) => {
  const originalCookie = res.cookie.bind(res);

  res.cookie = ((name, value, options) =>
    originalCookie(name, value, {
      ...(typeof options === "object" ? options : {}),
      secure: false,
      domain: undefined,
    })) as typeof res.cookie;

  next();
});

app.use(env.apiBasePath, rakunExpress());

const server = app.listen(env.port, () => {
  console.log(
    `[preview] Rakun API listening on http://localhost:${env.port}${env.apiBasePath}`,
  );
});

const seed = seedPreviewData().catch((error) => {
  console.warn("[preview] seed skipped or failed. Check MONGO_URI in previews/express/.env.");
  console.warn(error);
});

// Drain SSE explicitly so long-lived UI streams do not prevent server.close().
const responses = new Set<ServerResponse>();
server.on("request", (_request, response) => {
  responses.add(response);
  response.once("close", () => responses.delete(response));
});

let stopping: Promise<void> | undefined;
const stop = () => {
  stopping ??= (async () => {
    const drained = new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    for (const response of responses) {
      if (String(response.getHeader("content-type")).startsWith("text/event-stream"))
        response.end();
    }
    try {
      await drained;
      await seed;
    } finally {
      await shutdownRakun();
    }
  })();
  return stopping;
};
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void stop().catch((error) => {
      console.error("[preview] shutdown failed", error);
      process.exitCode = 1;
    });
  });
}
