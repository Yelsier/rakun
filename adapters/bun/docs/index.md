# `@rakun-kit/bun` AI usage manual

Use this package to run Rakun in a persistent Bun 1.4 process: full stack,
API + manager with an external frontend, or API only. Read the core manual first.

With `bootstrap.eventSystem.enabled: true`, server initialization starts core's
periodic durable executor. Commit wakes accelerate delivery and periodic ticks
recover future schedules and work from other processes. `await app.stop()` stops
HTTP and the executor, aborts active task signals and awaits work before closing
MongoDB; `startRakunBun()` also wires SIGINT/SIGTERM. Explicit bootstrap platforms
are preserved, including a serverless profile that disables the automatic loop.
The default remains persistent with SSE. Realtime is independent of task delivery.
See `node_modules/@rakun-kit/core/dist/docs/execution.md` for separate workers,
shared activation/backlog/failure monitoring and cancellation limits.

## Setup

In this repository, `previews/tenants-bun` is a dedicated tenant integration
example using this adapter. Run `bun preview:tenants-bun:seed` and
`bun preview:tenants-bun` to explore its two organizations, local roles,
invitations, private media and mapped public catalogs. See its README for
accounts, bootstrap/domain options and `bun preview:tenants-bun:check`.

Install `@rakun-kit/bun`, `@rakun-kit/core`, `@rakun-kit/manager-react`,
`@rakun-kit/react`, `react`, and `react-dom`. Create a default-exported, typed
`RakunBunConfig` object and scripts for `rakun-bun dev`, `rakun-bun build`, and
`rakun-bun start`. Its `bootstrap` field accepts the same
`RakunBootstrapOptions` as the other Rakun adapters; the other fields belong to
the Bun framework.

When rebuilding this package in a workspace, its `build` and `build:esm` scripts
restore the CLI's executable permission so existing `rakun-bun` links keep working
after `dist` is recreated.

```ts
import type { RakunBunConfig } from '@rakun-kit/bun'
import { createRakunBootstrap } from './src/rakun/bootstrap'

const bunConfig: RakunBunConfig = {
  bootstrap: createRakunBootstrap,
  modulesDir: './src/modules',
  revalidation: { token: process.env.RAKUN_REVALIDATE_TOKEN! },
}

export default bunConfig
```

Defaults: API `/api`, manager `/manager`, modules `src/modules`, output `dist`,
port `3000`, RSC transport `/_rakun/rsc`, assets `/assets`, and path
revalidation `/_rakun/revalidate`.

`public/` sits beside `src/` and is served from `/` before Rakun page rendering,
like Next.js `public/`. A production build copies it to `dist/public`; development
reads directly from the source directory.

Bun's native password implementation is used for manager passwords, so Bun
applications do not need to install `bcrypt`.

Manager preview is enabled for the same origin by default. Disable it with
`manager: { preview: false }`, or configure `manager.preview.webBaseUrl` and
`manager.preview.tokenParam` for a separate web host or custom query parameter.
The Bun web handler resolves the preview token through Rakun's
`web.previewPage` operation. **Select module** in the manager preview highlights
rendered modules on hover and opens their editing section on click. The bridge
blocks link navigation even when inspection is disabled: ordinary, modified and
middle clicks on links are intercepted while other page controls stay interactive.
The preview bridge supports local text patches after the manager's 150 ms
debounce. Bind direct text with `data-rakun-field="description"` and
`data-rakun-preview="text"`; `Title` from `@rakun-kit/react` needs only
`data-rakun-field="title"`. These changes update the iframe without another API
snapshot or HTML replacement, retaining client component state. Dynamic Data
binding edits, affected dynamic dependencies and unsupported changes keep the
normal server path. See the React manual for nested paths, text attributes and
binding restrictions. This works in development and production previews.

Already hydrated client modules also register a local props renderer. Eligible
select, number, boolean, date, link, RichText and pure-list changes rerender the
same React root with new props, preserving component state and recomputing
classes and conditional markup without fetching HTML. Registration happens
after hydration and is removed when navigation unmounts the root. Server
modules can additionally bind links, attributes, class maps, visibility and
styles; see the React manual's field matrix. No component is imported or loaded
merely to satisfy a local patch.

The preview bridge also supports **SEO → Analysis → Generate report** in development
and production. It reports the current preview SEO metadata, rendered headings,
image alt attributes and JSON-LD, including when the preview updates in place.
Inspection also works in production preview requests. The manager fits a real 1440px desktop
or 390px mobile viewport into its center canvas. Selecting a tree entry sends
`rakun:preview:focus-module` with either a `layoutKey` or a zero-based `moduleIndex` within `entryType` (`content` by default, or
`template`), optionally with `moduleId`. The bridge validates the parent window and
origin and scrolls the module into view within the preview document. The scroll
stops at the document's limits without moving the manager's iframe container.
Its outline lasts 1.5 seconds and a new
selection restarts that interval, without intercepting page clicks. Inspection
hover feedback remains active while inspection is enabled. Reduced-motion
preferences are respected. No host setup is needed.

Mark the DOM elements that render editable module fields with
`data-rakun-field="title"`, for example `<h1 data-rakun-field="title">{title}</h1>`.
This is a plain HTML convention and needs no React wrapper or helper. Inspection
outlines the nearest marked element and sends its module-relative `fieldPath`
in the existing `rakun:preview:select-module` message. The manager selects the
module, scrolls to the field, highlights it and focuses its control. Unmarked
areas keep selecting the whole module. Markers are scoped to the nearest module.
Use dot paths for nested values and zero-based array positions, for example
`data-rakun-field="slides.0.title"`; the manager resolves array positions to its
stable item identities and opens the nested inspector. If rendered data has no
item editor (such as a dynamic binding), selection falls back to the editable
list. Mark a whole compound field such as `link` when its control edits the
complete value. Shared modules retain their independent editing/save scope.

## Separate frontend (API + manager only)

Use `web: false` to disable Bun's website while preserving the API (including
public `web.*` operations), media, and manager. Add `manager: false` for API only.
Omitting `web` keeps the full stack default; providing a `RakunBunWebSource`
still replaces the data source for Bun's renderer.

```ts
const config: RakunBunConfig = {
  bootstrap: () => ({
    ...createRakunBootstrap(),
    revalidate: {
      url: process.env.RAKUN_REVALIDATE_URL!, // Next's /api/revalidate
      token: process.env.RAKUN_REVALIDATE_TOKEN!,
    },
  }),
  web: false,
  manager: {
    preview: { webBaseUrl: 'https://www.example.com/preview' },
  },
}
```

- Module and document discovery, web/navigation bundles, static generation,
  route-cache loading, and `public/` copying/serving are skipped in development
  and production. No web module directory is required or created.
- Manager assets and HTML retain their normal build and cache behavior. Other
  page paths, RSC transport and local revalidation return 404. Programmatic
  `invalidatePath()` throws because this process does not render web pages.
- Preview defaults to disabled; provide `manager.preview.webBaseUrl` to enable
  the external host. The manager appends the document's Rakun path and token to
  this base URL. For a `/preview` base, the host must serve
  `/preview/[[...slug]]`, resolve only the document path, and use the matching
  token parameter (default `rakun_preview`).
- Use `bootstrap.revalidate: { url, token }` for the external host. Top-level
  `revalidation` is rejected with `web: false`; it targets Bun's own route cache.
- Keep Rakun content types, routes, literals, auth and MongoDB in Bun bootstrap.
  The external frontend owns rendering modules and queries Bun's `web.*` API.
  These are separate deployment responsibilities; do not share database bootstrap
  into the frontend just to render pages.

For Next.js, use `@rakun-kit/next/web`'s HTTP helpers
`createRakunGenerateStaticParams`, `getRakunPageFromProps`,
`createRakunPageMetadata` and `RakunPageRenderer` with an absolute `apiBaseUrl`
pointing to Bun (for example `https://cms.example.com/api`). The API must be
reachable during `next build`. Mount `createRakunRevalidateHandler` from
`@rakun-kit/next/revalidate` on Next with the matching token. Use a separate
dynamic preview route so static public pages do not read `searchParams`.
Follow the Next manual for the rendering and preview setup. Configure absolute
public media URLs with the media service's `publicBaseUrl` for the external site.
Set SEO `siteUrl` to the public frontend origin so manager public links use it.

## Local media

For filesystem storage, configure the Bun helper in bootstrap. Keep the media
root outside `dist` so builds preserve uploaded files:

```ts
import { createLocalMediaServiceConfig } from '@rakun-kit/bun/media'

const config: RakunBunConfig = {
  bootstrap: {
    // ...content types, MongoDB and routes
    media: createLocalMediaServiceConfig({
      rootDir: './.rakun/media',
      baseUrl: '/api',
      tokenSecret: process.env.RAKUN_MEDIA_TOKEN_SECRET!,
      defaultAccess: 'public',
    }),
  },
}
```

`baseUrl` must match the configured API base path. `publicBaseUrl` can override
that base with an absolute application URL. The helper also accepts
`getExpiresInSeconds` for private URL expiry. Keep `tokenSecret` stable across
restarts and shared by instances using the same media directory.

Uploads use Rakun's authenticated binary upload endpoint (`/api/media/upload`)
and retain its permission checks, optimization and mutation events. Public
objects are streamed through `/api/media/<key-without-public-prefix>`; private
objects use expiring signed URLs under `/api/media/local/private/`. Reads
support GET, HEAD and a single byte range. Private responses use `no-store`;
public responses retain the core public-media caching and ETag behavior.
Media read errors are recorded in the persistent event log without URLs, tokens
or filesystem details. Successful reads are not logged.

Reimport and poster generation use the adapter's trusted `readObject` capability
to read public and private files directly from disk, including when `baseUrl`
is relative. Binary uploads pass the unread Fetch body and abort signal to
core, which checks session, token and permissions before reading and enforces
the signed size during consumption. Rejected and interrupted bodies are
cancelled; the Bun bridge does not materialize the upload with `arrayBuffer()`.

## Module rules

Create `src/modules/Name.tsx` or `src/modules/Name/index.tsx`. Do not create or
maintain a registry. Module names come from the file or containing directory;
duplicates fail. Export a default component or named `component`.

Modules without a client dependency render only on the server. Put `'use client'`
at the top of modules needing hooks or browser APIs. Rakun follows static imports
and promotes a module to a client boundary when it reaches a client component,
including `Image` and other client exports from `@rakun-kit/react`. The build emits one
self-contained browser bundle per client boundary. It does not create shared
chunks between web modules, navigation, and the manager; the page flight lists
only the bundles used by that destination. Content props do not participate in
bundle identity. Pages with client modules serialize their hydration props,
page info, and literals into one JSON payload. Server-only pages omit it. The
manager is a separate split graph under `/assets/manager/`,
so its `React.lazy` route chunks retain on-demand loading without becoming web
dependencies. In production, its static shell dependencies are folded into one
initial script and each built-in manager screen remains a lazy root bundle;
only dependencies shared by multiple screens stay as supporting chunks. The
Bun build also includes only the Lucide menu and module-picker icons declared
by bootstrapped content types, avoiding a chunk for every icon in the library.
Production manager HTML is served with `Cache-Control: no-store`. Its scripts,
styles, and lazy chunk imports carry a build version in their URLs, so a new
deployment cannot reuse an older cached chunk whose file name stayed the same.
Internal links prefetch their flight and destination client modules on hover,
focus, or touch; API and manager links are excluded from this client navigation.
The public `Link` component opts into this behavior by default and accepts
`prefetch={false}` to skip prefetching for an individual web link.
Client modules can import `usePathname()` from `@rakun-kit/bun` to read the
server-rendered pathname and react to Rakun navigation, including browser back
and forward navigation. Like other React hooks, use it only from a client
boundary.

Missing routes use an empty built-in `NotFound` module and return HTTP 404.
Create `src/modules/NotFound.tsx` to override its rendered content; the adapter
keeps the 404 marker and status.

## Routes and cache

Core `web.staticPaths` drives static generation; core `web.page` resolves page
modules and props. Unknown/dynamic paths render at request time. Static paths
persist immutable generations containing `index.html`, `flight.rsc`, and route
metadata.

Call only `invalidatePath(path)` at the framework boundary. Core calculates
which paths are affected. Regeneration finishes and persists a new generation
before the live in-memory pointer changes. Do not add content relationships,
module invalidation, tags, or `invalidateTag` to this package.

Static HTML and flight responses require browser revalidation after a path is
regenerated. Manager preview-token requests bypass the static route cache and
use `Cache-Control: no-store`, so they always render their preview payload.

Production keeps only a bounded LRU of rendered routes in process memory.
Entries unused for five minutes are released and transparently reloaded from
the latest complete disk generation; they are not regenerated merely because
their memory entry expired. Gzip-compressed assets use a separate bounded LRU.
Defaults are 128 routes, 32 MiB per cache, five-minute idle timeouts, and two
completed disk generations per route. Tune them through `cache`:

```ts
const config: RakunBunConfig = {
  cache: {
    routeMaxEntries: 64,
    routeMaxBytes: 16 * 1024 * 1024,
    routeIdleTimeoutMs: 60_000,
    routeMaxGenerations: 2,
    assetMaxBytes: 16 * 1024 * 1024,
    assetIdleTimeoutMs: 60_000,
  },
}
```

An idle timeout of `0` disables time-based eviction; a byte or entry limit of
`0` disables that in-memory cache. At least one complete disk route generation
is always retained.

## Manager and API

The manager is bundled from `@rakun-kit/manager-react` and mounted at
`/manager` unless disabled with `manager: false`. It uses the configured API
base path. Dynamic Lucide icons are bundled from content-type `menu.icon`
configuration for navigation. Modules do not accept `modulePicker.icon`.
Its browser graph is independent from the public web graph, so
manager code is never shared with or downloaded by a web page. The API handler
exposes core operation definitions, preserves auth cookies and origin checks,
records all operation errors through core, serves the configured binary media
upload operation, and exposes core SSE realtime.

Bun supplies the manager `linkComponent`, so its browser router controls clicks
and prefetches built-in manager route chunks on hover, focus, or touch.

## Document convention

Create `src/document.tsx` for the application shell. Its default export is a
server component receiving `RakunBunDocumentProps`; render `<html>`, `<head>`,
`<body>`, and `{children}` like a Next.js root layout. The framework injects
page SEO, styles, navigation scripts, and `#rakun-root`; CSS imported by the
document is bundled as a global stylesheet. The component also receives `page`,
`path`, and `assets` when the shell needs request context; use
`page.language?.code` for the document language. A top-level
`'use client'` directive is rejected. Keep user-facing content in Rakun literals;
the shell should not hardcode content copy.

Configure PostCSS through `css.plugins`. Rakun applies those plugins to CSS
files from the application source tree during development and production, so a
Tailwind v4 setup imports its source stylesheet directly from `document.tsx`:

```sh
bun add -d tailwindcss @tailwindcss/postcss
```

```ts
import tailwindcss from '@tailwindcss/postcss'

const bunConfig: RakunBunConfig = {
  css: { plugins: [tailwindcss()] },
}
```

Use `@import 'tailwindcss';` in that stylesheet. Rakun serves the processed
asset; do not add a separate generated stylesheet or CSS watcher.

## Constraints

- Bun `>=1.4.0`, React `>=19`, ESM only.
- Filesystem page routing and Server Actions are unsupported.
- Navigation uses Rakun's path-scoped `text/x-component` render payload; client
  boundaries hydrate as isolated React roots.
- Development changes under `src` or an external module directory trigger an
  incremental graph rebuild when possible and a rendered-tree hot update over
  WebSocket. Server-only changes keep the existing browser and manager assets;
  static routes are invalidated and regenerated lazily on the next request.
  Failed rebuilds leave the current application active, while browser-side
  update failures fall back to reload.
- Development treats every web route as dynamic: it does not call
  `web.staticPaths`, prerender routes, populate the route cache, or return
  cacheable web/flight responses. A page marked static by core is still rendered
  per request with `Cache-Control: no-store`. Static generation and route-cache
  persistence remain production behavior. Rakun initialization and development
  code compilation run concurrently during startup.
- Normal development web pages automatically bundle the Rakun toolbar. It shows
  route/document metadata, links to the configured manager, lists and highlights
  layout/template/content modules without adding DOM wrappers, and exposes each
  module's props. Flight navigation and live reload update it in place. Manager
  preview pages omit it because they use the dedicated preview inspection flow.
  **Refresh data** clears browser-prefetched pages and fetches the current route
  again without losing scroll position. Development routes already bypass the
  server route cache, so edits saved in the manager appear on the fresh read.
  Production builds contain no toolbar code, payload, or module markers.
- Development also watches the installed manager's `dist` JavaScript and CSS.
  Rebuilding `manager-react` rebuilds the browser bundles and reloads open manager
  pages automatically. Application-only changes keep the manager page open.
  In this repository, `bun run preview:bun` waits for the complete manager build
  (JavaScript, import rewriting and CSS) before publishing a reload, keeping the
  previous bundle available during compilation or after a failed build. It builds
  and watches manager source automatically; installed consumers must run their
  dependency build themselves.
  Partial browser rebuilds keep the original fingerprints for reused
  inputs; changed dependencies outside the rebuilt graph invalidate the next
  startup cache. Cache format changes discard older snapshots automatically.
- The initial development build writes disposable browser-build metadata and
  assets under `.rakun/cache`, independently from `dist`. A later `rakun-bun dev`
  checks unchanged input metadata immediately and hashes only changed candidates
  before reusing its client-module, navigation, and manager assets. Relevant
  config, the client module set, cached outputs, Bun, and framework build code are
  also validated. Incremental client rebuilds refresh this persistent state for
  the next process. The development server graph is cached and validated
  separately, then imported fresh into each process; any changed source input
  rebuilds it. Keep `.rakun/` ignored; deleting it safely forces a cold
  development build.
- `rakun-bun build` reports elapsed time, generated routes, HTML and flight
  bytes, raw and gzip client asset sizes, client bundle sizes and usage, runtime
  routes, manager initial size, lazy page and supporting chunk counts, total
  lazy output size, server size, and total output. While running, it reports the
  current phase with a spinner and elapsed time on interactive terminals, or
  stable non-ANSI lines in redirected output and CI. Long route and bundle lists
  collapse their middle entries.
  `RakunBunApplication.build()` exposes the underlying per-route metadata
  through `result.routes`.
- Production assets are compressed on demand with Bun's native gzip support
  when requested through `Accept-Encoding`; compressed bytes use the bounded
  memory cache described above. Development assets remain uncompressed.
- Set `RAKUN_MEMORY_DIAGNOSTICS_INTERVAL_MS=10000` to emit an immediate sample
  and periodic searchable, human-readable `[rakun:memory]` summaries. Set
  `RAKUN_MEMORY_DIAGNOSTICS_FORMAT=json` for pure structured JSON instead. The feature is disabled
  when unset or `0`, rejects intervals below one second, and does not force GC.
  Samples name RSS/live-JSC-heap values and deltas, RSS minus the live JS heap,
  framework caches, collaboration hydrated and adapter-persisted rooms and
  bytes, realtime subscribers, MongoDB connections, pending requests, watchers,
  and rebuild state. Rising `collaborationPersistedRooms` plus
  `collaborationAdapterMiB` points to the default process-memory collaboration
  adapter; a flat `jsHeapMiB` with rising `rssMinusJsHeapMiB` instead points to
  runtime-reserved or native memory not represented by live JS objects. Call
  `RakunBunApplication.getMemoryDiagnostics()` for raw bytes/counters typed as
  `RakunBunMemoryDiagnostics` when integrating another monitor.
- The Debugging > Memory profiler manager screen is Bun-only and stores an
  immediate sample plus samples every five seconds in MongoDB while a manager
  user records a session. `system.memoryProfiler.read` opens live/history
  sessions; `system.memoryProfiler.manage` starts, stops, or deletes them.
  Sessions are labelled in the UI by start date/time and deletion removes every
  stored sample. This profiler is wired automatically by the Bun adapter and is
  independent from `RAKUN_MEMORY_DIAGNOSTICS_INTERVAL_MS` logs.
- `await app.stop()` closes the HTTP server and watchers, clears Bun memory
  caches, and calls core `shutdownRakun()`. `startRakunBun()` installs graceful
  `SIGTERM`/`SIGINT` handling, including MongoDB closure.
- No `invalidateTag` support.


## Durable core reactions

Enable `bootstrap.eventSystem: { enabled: true }` to use core's shared domain
commands and durable built-in reactions. Routes and redirects commit with content;
cache revalidation, notifications and obsolete-media cleanup run after commit in
independent jobs. Core starts its worker with the persistent platform and stops
it with `shutdownRakun()`. Keep the existing `revalidation` configuration, or
`bootstrap.revalidate` for an external web host. The same authenticated path POST
is delivered by the worker and can be repeated after failure. See
`node_modules/@rakun-kit/core/dist/docs/commands.md` for guarantees and retries.


## Public tenant routes

Manager operations select their authenticated space with `x-rakun-tenant`;
omit it for Personal. Preserve that header on uploads and clear it on a Personal
space switch. Tenant management and previews work on standalone MongoDB;
transfer acceptance requires a replica set/compatible cluster independently of
durable events. Follow core's `dist/docs/tenants.md` upgrade/recovery procedure,
including stopping the Bun server's writers/executor during restores/imports and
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

Bun's default web source consumes these contracts automatically. Public-tenant
header requests bypass the route cache for both HTML and flight and use
`Cache-Control: no-store`. Mapped URLs without a domain resolver remain distinct
static cache entries. Custom web sources must preserve the same context and cache
identity rules. `web: false` still exposes these APIs for a separate frontend.
