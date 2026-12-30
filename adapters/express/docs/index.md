# `@rakun-kit/express` AI usage manual

Use this package to expose a bootstrapped Rakun instance through Express 5. It
provides the REST-style operation router, health endpoint, and local media handlers.
Read the core manual first at
`node_modules/@rakun-kit/core/dist/docs/index.md`.

## Install

```sh
bun add @rakun-kit/core @rakun-kit/express express
```

## Canonical setup

```ts
import express from 'express'
import { rakunBootstrap } from '@rakun-kit/core'
import { rakunExpress } from '@rakun-kit/express'

rakunBootstrap({ literals, contentTypes, routes, mongo })

const app = express()
app.use('/api/rakun', rakunExpress())
```

`rakunExpress()` initializes Rakun on demand, installs `express.json()`, exposes
`GET /health`, mounts core operation routes and mounts configured media routes.
Set `healthPath: false` to disable health or `useJsonMiddleware: false` when the
host owns JSON parsing.

Use `integrations` to compose extra handlers on the same router. If listing
integrations explicitly, add `rakunExpressCrud()` to retain standard Rakun API
operations.

`createExpressPlatform()` composes the same runtime capabilities with
`framework: 'express'` and a `persistent` deployment default:

```ts
import { createExpressPlatform } from '@rakun-kit/express'

rakunBootstrap({
  literals,
  contentTypes,
  routes,
  mongo,
  platform: createExpressPlatform(),
})
```

Polling remains the safe realtime default. When the platform configures
`sseRealtime`, `rakunExpress()` automatically serves the authenticated endpoint
and multiplexes all repeated `topic` query parameters over one stream. Its
default endpoint is `/realtime` relative to the Express API mount:

```ts
import { sseRealtime } from '@rakun-kit/core'
import { createExpressPlatform } from '@rakun-kit/express'

rakunBootstrap({
  literals,
  contentTypes,
  routes,
  mongo,
  platform: createExpressPlatform({
    realtime: sseRealtime(),
  }),
})
```

For collaboration topics, the endpoint also authorizes browser-tab presence
bindings. Its server heartbeat renews them and the last stream disconnect
removes them, so SSE managers do not need periodic presence-only sync calls.

Pass `realtime: false` to `rakunExpress()` only if the host serves that SSE
endpoint itself.

## llms.txt

Mount the public file on the host application, outside the API router:

```ts
import { createRakunLlmsTxtHandler } from '@rakun-kit/express'

app.get('/llms.txt', createRakunLlmsTxtHandler())
```

The handler initializes core, reads `LlmsSettings`, returns UTF-8 plain text,
and responds with 404 when publishing is disabled or no title can be resolved.
Use `createRakunLlmsTxtHandler({ language })` for a fixed locale, or
`resolveLanguage(request)` for a route such as `/:language/llms.txt`.

## Local media

Import `createLocalMediaServiceConfig` from `@rakun-kit/express/media` and pass
its result to core bootstrap. Keep `rootDir` outside public static directories
when private files are enabled, use a strong `tokenSecret`, and make `baseUrl`
match the Express mount path.

Local storage implements trusted `readObject` reads for core reimport and poster
generation. Both public and private files are read directly from `rootDir`,
independently of relative browser URLs. Binary manager uploads retain the
original Node request; core authorizes before reading and pauses rejected or
oversized requests without destroying the response socket.

```ts
import path from 'node:path'
import { createLocalMediaServiceConfig } from '@rakun-kit/express/media'

const media = createLocalMediaServiceConfig({
  rootDir: path.join(process.cwd(), '.rakun/media'),
  baseUrl: '/api/rakun',
  publicBaseUrl: '/api/rakun',
  tokenSecret: process.env.RAKUN_MEDIA_TOKEN_SECRET!,
  defaultAccess: 'private',
})
```

## Public entrypoints and constraints

- `@rakun-kit/express`: `rakunExpress`, `rakunExpressCrud`, integration and
  realtime, shared local-service helpers, and `createExpressPlatform`.
- `@rakun-kit/express/media`: local media adapter, config and HTTP handlers.

Do not import this package from browser code. Let Rakun's operation wrapper and
adapter error handling record API failures; do not swallow errors in custom
integrations. Configure a narrow CSP `frame-ancestors` directive when the
manager or preview is embedded across known origins.


## Durable core reactions

With core `eventSystem: { enabled: true }`, content commands prepare routes and
redirects in the business transaction. Revalidation, notifications and media
cleanup run as independent durable deliveries after commit. The persistent
platform starts the core worker during initialization; await `shutdownRakun()`
when closing the Express host. An explicitly serverless profile needs periodic,
authenticated calls to `getEventService().processPending(...)` from the host.
The existing revalidation POST and polling/SSE contracts are unchanged. See
`node_modules/@rakun-kit/core/dist/docs/commands.md` for command guarantees.

For startup independent of HTTP traffic, call
`await initializeRakunExpress(bootstrap)` before listening. The helper accepts
options or an options factory, applies `createExpressPlatform()` when `platform`
is absent, and awaits core initialization. `rakunExpress({ bootstrap })` offers
the same bootstrap defaults with lazy initialization. Explicit platforms and
already bootstrapped configuration are preserved. If bootstrapping through core
first, pass `createExpressPlatform()` there explicitly.

The host owns HTTP/SSE draining and process signal handlers; await
`shutdownRakun()` (also exported from this adapter) during termination. It stops
claims, aborts active task signals and waits before closing MongoDB. See
`node_modules/@rakun-kit/core/dist/docs/execution.md` for complete lifecycle and
separate worker examples and shared `getEventService().health()` monitoring.


## Public tenant routes

Manager operations select their authenticated space with `x-rakun-tenant`;
omit it for Personal. Preserve that header on uploads and clear it on a Personal
space switch. Tenant management and previews work on standalone MongoDB;
transfer acceptance requires a replica set/compatible cluster independently of
durable events. Follow core's `dist/docs/tenants.md` upgrade/recovery procedure,
including quiescing API writers and executors during restores/imports and
backing up the whole database plus media for disaster recovery.

Core tenant mappings reuse published listing pages and generate distinct contextual
listing/detail URLs. Enable `bootstrap.tenants`, opt detail routes in with
`tenantMapping: true`, then administer mappings in the manager's active tenant
space with `tenant.routes.manage`. Contracts, final URL collision checks,
languages, publication filtering and auditing stay in core. See
`node_modules/@rakun-kit/core/dist/docs/tenants.md`.

The public API accepts `web.page`'s `tenantId` or the separate
`x-rakun-public-tenant` header. It never uses the manager's `x-rakun-tenant` to
grant public or manager authority. For domains or fixed application context,
configure `bootstrap.tenants.publicContext`; resolver-based pages are dynamic and
core returns no path-only static generation entries. Keep the existing path
revalidation integration for mapped URLs and shared catalog dependencies.

Express forwards request headers through the core operation context. No extra
Express route registration is needed for mappings. A custom Express frontend can
call `getRakunWebPage({ path, headers, tenantId })` from core, or consume the public
API over HTTP. Scope any host-level HTML/query caches by tenant and locale.
