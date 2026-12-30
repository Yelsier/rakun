# `@rakun-kit/next` AI usage manual

Use this package for Rakun in a Next.js App Router application. It covers API
route handlers, local media, manager pages, server-rendered web
pages and a typed client API. Read the core manual first at
`node_modules/@rakun-kit/core/dist/docs/index.md` and also obey the installed
Next.js documentation for the exact Next version.

## Install

```sh
bun add @rakun-kit/core @rakun-kit/next @rakun-kit/react next react react-dom
```

Add `@rakun-kit/manager-react` for the manager.

## API route

Create a catch-all App Router route:

```ts
// app/api/rakun/[...slug]/route.ts
import { rakunNext } from '@rakun-kit/next'

export const { GET, POST, PUT } = rakunNext({
  bootstrap: { literals, contentTypes, routes, apiOperations, mongo },
})
```

The handler bootstraps and initializes Rakun, serves `GET /api/rakun/health`,
mounts core operations and mounts configured media routes. Set
`healthPath: false` to disable health.

Binary uploads pass the unread Fetch body and abort signal to core. Core checks
the session, signed upload metadata and permissions before reading, enforces the
signed size, and cancels rejected or interrupted bodies. No full `arrayBuffer()`
conversion occurs in the Next upload bridge; status, cookies and audit events
retain the core upload behavior.

`integrations` are evaluated in order; the first `Response` wins. When listing
them explicitly, include `rakunNextCrud()` to retain standard Rakun operations.

Keep bootstrap and operation values in server-only modules. A client may import
their types with `import type`, but must not import a module that executes
bootstrap or reads secrets.

Use `createNextPlatform()` when the application wants explicit framework and
deployment defaults. Next defaults to `serverless` and polling; callers can
override individual runtime capabilities without listing the rest:

```ts
import { createNextPlatform } from '@rakun-kit/next'

const bootstrap = {
  literals,
  contentTypes,
  mongo,
  platform: createNextPlatform(),
}
```

For a persistent deployment, enable SSE on the same catch-all API route.
`sseRealtime()` defaults to its API-relative `/realtime` endpoint:

```ts
import { createNextPlatform, sseRealtime } from '@rakun-kit/next'

const bootstrap = {
  literals,
  contentTypes,
  mongo,
  platform: createNextPlatform({
    deployment: 'persistent',
    realtime: sseRealtime(),
  }),
}
```

`rakunNext()` automatically serves the authenticated
`GET /api/rakun/realtime?topic=<topic>` stream. It derives the route from the
configured endpoint, sends heartbeat comments, unsubscribes when the request
closes, and emits a JSON `{ "topic": "<topic>" }` event when the server-side
provider publishes that topic. An absolute endpoint is allowed and matched by
pathname. No extra App Router file is required. Keep polling for serverless
deployments. The manager consumes this metadata automatically, so event
transports replace its periodic collaboration and locale refresh requests.
The endpoint accepts repeated `topic` query parameters, allowing the manager to
multiplex all active subscriptions over one SSE connection.
Authenticated collaboration presence bindings use the same lifecycle: server
heartbeats renew them and closing the last stream for a browser tab removes
them, without periodic presence-only sync calls.

## Manager route

```tsx
// app/backend/[[...slug]]/page.tsx
import { RakunManagerPage, type RakunManagerPageProps } from '@rakun-kit/next/manager'

export default function Page(props: RakunManagerPageProps) {
  return <RakunManagerPage {...props} apiBaseUrl="/api/rakun" basePath="/backend" />
}
```

`RakunManagerPage` accepts the Promise-based App Router `params` and
`searchParams`. For manager plugins, make a separate `'use client'` wrapper
around `RakunManagerClientPage`, register plugin objects there, and pass that
wrapper as `managerComponent`. Do not pass plugin objects across the
server/client serialization boundary.

Keep Yjs as one native server dependency when the manager and Rakun API share a
Next.js process. This prevents the App Router's separate server bundles from
initializing multiple Yjs constructors:

```ts
// next.config.ts
import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  serverExternalPackages: ['@rakun-kit/core', 'yjs'],
}

export default nextConfig
```

## Web page route

When the Rakun API and the website live in the same Next.js application, create
a database-backed web helper from the same bootstrap used by `rakunNext`:

```ts
// server/web.ts
import { createRakunDatabaseWeb } from '@rakun-kit/next/web'
import { createRakunBootstrap } from './bootstrap'

export const rakunWeb = createRakunDatabaseWeb({
  bootstrap: createRakunBootstrap,
})
```

```tsx
// app/[[...slug]]/page.tsx
import {
  createRakunPageMetadata,
  RakunPageRenderer,
  type RakunNextPageProps,
} from '@rakun-kit/next/web'
import { rakunWeb } from '@/server/web'

export const generateStaticParams = rakunWeb.generateStaticParams

export async function generateMetadata(props: RakunNextPageProps) {
  const page = await rakunWeb.getPageFromProps(props)
  return createRakunPageMetadata(page)
}

export default async function Page(props: RakunNextPageProps) {
  const page = await rakunWeb.getPageFromProps(props)
  return <RakunPageRenderer page={page} loadModule={(name) => import(`@/modules/${name}`)} />
}
```

Module files export `default` or `component`. They are server components by
default; put `'use client'` in only the modules that need browser APIs or hooks.
`RakunPageRenderer` handles the built-in `StructuredData` JSON-LD module
natively, before calling `loadModule`, so no `modules/StructuredData.tsx` file is
needed. It also keeps the page response's top-level `literals` separate from
`info` while making them available to `useT`. Add that content type to an
iterator or shared Template and use dynamic data mappings when all documents of
a type share the same schema shape.

Preview and development inspection are automatic. In those modes only,
`RakunPageRenderer` adds a wrapper-free React boundary and a client-side
instrumenter locates each module's outermost DOM element after hydration. It
attaches the `data-rakun-*` attributes there and observes later DOM changes.
Modules do not accept or forward instrumentation props. Normal production pages
do not render the boundary or load the instrumenter. Both inspectors use a
single global overlay that moves over the attributed root.

`createRakunDatabaseWeb` initializes core and reads pages and static paths from
MongoDB. It uses Next's data cache for static routes and the same cache tag as
the revalidation handler, but stays uncached in development and for dynamic or
preview pages. For an optional catch-all, the root path is emitted as
`{ slug: [] }`, which keeps every generated param valid in Next.js. The helper
is server-only and must not be imported by client components.

On normal pages, `RakunPageRenderer` enables a development toolbar when
`NODE_ENV` is `development`. It shows route/document metadata, links to the
manager edit screen, lists content/template/layout modules, highlights modules
on hover or page selection, and exposes the props received by the selected
module. Its options are ignored in production, where no instrumentation is
mounted. Preview pages retain their separate manager inspector and omit this
toolbar. **Refresh data** reloads the page; database web reads are uncached in
development, so it retrieves changes saved in the manager.

The props pane uses the shared collapsible `JsonViewer` also used by the API
Routes output. Its first level starts expanded, nested objects and arrays remain
closed, and each collection can be expanded independently.

The minimized state is a small floating Rakun logo instead of a full-width
bar. The expanded toolbar also has a **Hide** action that removes it for the
current page view; reloading or navigating restores it.

The edit link assumes the manager is mounted at `/backend`. Pass
`devToolbar={{ managerBasePath: '/manager', initialOpen: true }}` to configure
it, `devToolbar={false}` to disable it in development, or `devToolbar={true}` to
enable it explicitly in another environment. Do not enable it on public
production pages because inspected module props may contain debugging context.

When the API is a separate deployment, use `createRakunGenerateStaticParams`,
`getRakunPage`, and `getRakunPageFromProps` with an absolute `apiBaseUrl`.
That API must be reachable during `next build`; Next does not serve the current
application's Route Handlers while building.

For a Bun API + manager host, set `web: false` in its `RakunBunConfig`. Keep
content types and Rakun route definitions in Bun's bootstrap and rendering
modules in Next. Do not mount `rakunNext` or call `createRakunDatabaseWeb` in
this frontend; use the HTTP helpers with Bun's absolute API URL instead:

```tsx
// app/[[...slug]]/page.tsx
import {
  createRakunGenerateStaticParams,
  createRakunPageMetadata,
  getRakunPageFromProps,
  RakunPageRenderer,
  type RakunNextPageProps,
} from '@rakun-kit/next/web'

const apiBaseUrl = process.env.RAKUN_API_BASE_URL! // https://cms.example.com/api
export const generateStaticParams = createRakunGenerateStaticParams({ apiBaseUrl })

export async function generateMetadata(props: RakunNextPageProps) {
  return createRakunPageMetadata(await getRakunPageFromProps(props, { apiBaseUrl }))
}

export default async function Page(props: RakunNextPageProps) {
  const page = await getRakunPageFromProps(props, { apiBaseUrl })
  return <RakunPageRenderer page={page} loadModule={(name) => import(`@/modules/${name}`)} />
}
```

For manager preview, set Bun's `manager.preview.webBaseUrl` to the Next origin
plus `/preview` and add a separate dynamic route:

```tsx
// app/preview/[[...slug]]/page.tsx
import {
  getRakunPageFromProps,
  RakunPageRenderer,
  type RakunNextPageProps,
} from '@rakun-kit/next/web'

export const dynamic = 'force-dynamic'

export default async function Preview(props: RakunNextPageProps) {
  const page = await getRakunPageFromProps(props, {
    apiBaseUrl: process.env.RAKUN_API_BASE_URL!,
    autoCache: false,
  })
  return <RakunPageRenderer page={page} loadModule={(name) => import(`@/modules/${name}`)} />
}
```

The preview helper resolves the document path from `slug`, without the
`/preview` prefix, and forwards `rakun_preview` to `web.previewPage`. Set
`previewTokenParam` when Bun uses a custom token name. Allow the CMS origin to
embed this preview route in your host's frame policy. Configure absolute public
media URLs in Bun's media service. Use the revalidation handler below and point
Bun's `bootstrap.revalidate` at its absolute URL with the same token.

In production, the HTTP helpers use `web.staticPaths` to identify
`dynamic: false` routes, cache their page query with the returned TTL, and keep
dynamic routes and previews on `no-store`. Development remains uncached.
Explicit `fetchOptions.cache` or `fetchOptions.next.revalidate` overrides
automatic selection; set `autoCache: false` to disable it.

Pass unresolved page props to `getRakunPageFromProps`: it reads `searchParams`
only for dynamic routes because Next treats that prop as request-time data.
Mount manager previews on a separate dynamic route.

Preview pages rendered with `RakunPageRenderer` install the Rakun preview
bridge. Eligible content and Template text edits are patched locally after the
manager's 150 ms debounce, without navigating or requesting another API snapshot.
Bind a direct text element with `data-rakun-field="description"` and
`data-rakun-preview="text"`; `Title` from `@rakun-kit/react` needs only
`data-rakun-field="title"`. The iframe acknowledges whole batches. Dynamic Data
binding changes, affected dynamic dependencies, missing bindings and structural
changes retain server rendering. See the React manual for binding requirements,
nested paths and text attribute support.

In preview, the instrumenter also registers already loaded client module
elements that retain their original module props across the RSC boundary.
Eligible value changes clone that client element with updated props, preserving
its identity and state. This covers selects, numbers, booleans, dates, links,
RichText and pure lists. Evaluated server components continue using explicit
DOM bindings or server rendering. Server bindings also cover links, class maps,
attributes, visibility and supported styles; see the React manual's field
matrix. A field or module marked `data-rakun-preview="server"` opts out.

Besides live snapshot updates and module selection, the
bridge blocks link navigation, including modified and middle clicks, even when
module inspection is disabled. Other page controls remain interactive. The
bridge can return a sanitized on-page SEO snapshot to the manager. It combines
the resolved Rakun SEO metadata with headings and images from the rendered DOM,
validates every rendered JSON-LD block and reports its discovered schema types,
and removes the preview token from the reported URL. Protective metadata added
by the host preview route, such as `noindex`, is not reported as page metadata;
the indexability check reflects the routed content's resolved `noIndex` value.
The bridge also accepts `rakun:preview:focus-module` from the authorized manager
parent. A `layoutKey` targets a route slot; otherwise `moduleIndex` identifies the
zero-based instance within `entryType` (`content` by default, or `template`),
with `moduleId` available as an ID-only fallback. Template and page-owned modules
have separate counters, so interleaving them never changes their source index. It scrolls/highlights without enabling click interception and honors
reduced motion. Selection scrolls only the preview document, stopping at its
limits without moving the manager's iframe container. The selection outline
lasts 1.5 seconds; selecting another module
restarts that interval. Inspection hover feedback remains active while inspection
is enabled. This powers tree-to-preview selection in the manager's scaled
1440px desktop/390px mobile canvas. Older custom bridges can ignore this additive
message while the manager tree and field inspector remain usable.
No additional application component or public API call is required.

## llms.txt

Expose the optional site-wide guide through an App Router Route Handler:

```ts
// app/llms.txt/route.ts
import { createRakunLlmsTxtRouteHandler } from '@rakun-kit/next/web'

export const dynamic = 'force-dynamic'
export const GET = createRakunLlmsTxtRouteHandler({ apiBaseUrl: '/api/rakun' })
```

The handler fetches the public `web.llms` operation with `cache: 'no-store'`,
returns UTF-8 plain text, and returns 404 while publishing is disabled. Keep one
root `/llms.txt` for the normal site-wide document. If the host deliberately
publishes localized variants, use `createRakunLocaleLlmsTxtRouteHandler()` in
`app/[language]/llms.txt/route.ts`; `paramKey` defaults to `language`.

Expose the authenticated revalidation handler:

```ts
// app/api/revalidate/route.ts
import { createRakunRevalidateHandler } from '@rakun-kit/next/revalidate'

export const POST = createRakunRevalidateHandler({
  token: process.env.RAKUN_REVALIDATE_TOKEN!,
})
```

Configure core with the same token and the handler's absolute URL:

```ts
revalidate: {
  url: process.env.RAKUN_REVALIDATE_URL!,
  token: process.env.RAKUN_REVALIDATE_TOKEN!,
}
```

The handler immediately expires the cached static-path list and calls Next's
`revalidatePath()` for the changed URL. Saving, moving, publishing, or deleting
a routed document therefore refreshes it on the next visit.

Use `createRakunPageModuleLoader` to merge web plugin registries with an
application fallback. Keep the dynamic fallback import in application code so
Next can discover its bundle boundary.

## Typed client operations

From a client component, import `createRakunApiClient` and `GetClient` from
`@rakun-kit/next/web/client`. Import the server operation map as a type only.
Call `.query(...)` for query operations and `.mutation(...)` for mutations; the
input/output types come from their Zod contracts.

## Local media

Use `createLocalMediaServiceConfig` from `@rakun-kit/next/media` in bootstrap.
Set `baseUrl` and `publicBaseUrl` to the catch-all API base, keep private files
outside public directories, and provide a strong `tokenSecret`.

The local adapter implements trusted `readObject` reads for server-side
reimport and poster generation. These read `rootDir` directly for public and
private objects, so a relative API base works without an HTTP round trip.

## Public entrypoints and constraints

- `@rakun-kit/next`: API route and integration utilities, including
  `createNextPlatform`, `rakunNextRealtime`, and `createRakunSseResponse`.
- `/media`, `/manager`, `/web`, `/web/client`, and `/revalidate` for
  the features above.
- `/web` also exports `createRakunDatabaseWeb` for monolithic Next applications.
- `/translation`, `/dev`, `/internal-content-types` for their focused public
  helpers; import only when the application specifically needs them.

Do not deep-import from `dist`. Do not import manager/browser code in the API
route. Configure a narrow CSP `frame-ancestors` directive for known manager or
preview origins. Redirect responses from Rakun are handled by the web renderer;
do not render their page modules first.


## Durable core reactions

With `bootstrap.eventSystem: { enabled: true }`, routes and redirects commit
before the content mutation returns. Revalidation, notifications and media
cleanup run in independent durable jobs. Keep the existing authenticated
revalidation handler: core's consumer sends the same `{ path }` POST after commit,
so cache invalidation can arrive after the manager mutation completes.
Serverless deployments must arrange periodic authenticated ticks. Configure
`rakunNext({ bootstrap, tasks: { token: process.env.RAKUN_TASK_TOKEN!,
budgetMs: 5000, limit: 20 } })` to mount `/tasks` relative to the API route, or
export GET/POST from `createRakunTaskHandler({ bootstrap, token, budgetMs, limit })`
on a dedicated App Router route. POST processes short tasks; GET returns shared
executor health. Both require a Bearer token and return `no-store` responses.
Limits come from server configuration; persistent tasks require a separate worker.
The endpoint is absent by default. Adapter-owned bootstrap now applies
`createNextPlatform()` automatically when `platform` is omitted; explicit
platforms are preserved. Prebootstrapped applications must select their platform
before initialization. See `node_modules/@rakun-kit/core/dist/docs/execution.md` for cron/CI examples,
worker setup, monitoring and budget/shutdown guarantees.
Polling and SSE retain their existing contracts. See
`node_modules/@rakun-kit/core/dist/docs/commands.md` and `events.md` for limits.


## Public tenant routes

Manager operations select their authenticated space with `x-rakun-tenant`;
omit it for Personal. Preserve that header on uploads and clear it on a Personal
space switch. Tenant management and previews work on standalone MongoDB;
transfer acceptance requires a replica set/compatible cluster independently of
durable events. Follow core's `dist/docs/tenants.md` upgrade/recovery procedure,
including quiescing API writers, task ticks and separate executors during
restores/imports and backing up the whole database plus media for disaster recovery.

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

`getRakunPage({ path, tenantId, ... })` and database-backed page helpers propagate
explicit public scope. Explicit tenant/header requests use `no-store`; the HTTP
helper includes `tenantId` in the request URL. Forwarded frontend request hosts
are available to a core domain resolver as `x-rakun-public-host`, independently
of the API backend's Host header. Resolver-backed pages must use dynamic Next
rendering; do not wrap them in a pathname-only application cache. Separate
frontends can retain their own metadata and consume the same public contracts.
