# @rakun-kit/bun

Bun 1.4 framework adapter for Rakun. It runs Rakun API, manager, web rendering,
static routes, dynamic routes, and development reloads from one `Bun.serve()`
process. Web rendering is optional: Bun can also host API + manager, or API only,
while another application renders the website.

## Install

When `bootstrap.eventSystem.enabled` is true, the Bun server starts core's periodic
task executor and `app.stop()` awaits it before closing MongoDB. Explicit bootstrap
platforms are preserved. See [the manual](docs/index.md) and
`node_modules/@rakun-kit/core/dist/docs/execution.md` for shared health monitoring,
shutdown and separate persistent workers.

```sh
bun add @rakun-kit/bun @rakun-kit/core @rakun-kit/manager-react @rakun-kit/react react react-dom
```

Bun uses its native password implementation, so this adapter does not require
the `bcrypt` package.

Add scripts to the application:

```json
{
  "scripts": {
    "dev": "rakun-bun dev",
    "build": "rakun-bun build",
    "start": "rakun-bun start"
  }
}
```

Create a typed `rakun.config.ts`. `bootstrap` accepts the same
`RakunBootstrapOptions` used by the other Rakun adapters; the remaining fields
configure the Bun framework:

```ts
import type { RakunBunConfig } from '@rakun-kit/bun'
import { createRakunBootstrap } from './src/rakun/bootstrap'

const bunConfig: RakunBunConfig = {
  bootstrap: createRakunBootstrap,
  modulesDir: './src/modules',
  revalidation: {
    token: process.env.RAKUN_REVALIDATE_TOKEN!,
  },
}

export default bunConfig
```

The default paths are `/api`, `/manager`, `/_rakun/rsc`, `/_rakun/revalidate`,
and `/assets`. `revalidation` configures core to call the same Bun process after
Rakun resolves affected content to paths.

Files in `public/` at the application root (next to `src/`) are served from the
same URL path, before web page rendering. Production builds copy that directory
to `dist/public`, while development serves it directly from the source folder.

The manager preview is enabled for the same Bun origin by default. Set
`manager: { preview: false }` to disable it, or provide `webBaseUrl` and
`tokenParam` when the web application is hosted elsewhere or uses a custom
preview query parameter. Preview requests with that token are resolved through
Rakun's `web.previewPage` operation. The same preview bridge powers the
manager's rendered SEO analysis in development and production.

For field-level preview selection, mark rendered elements with plain HTML
attributes such as `<h1 data-rakun-field="title">{title}</h1>`. Nested fields use
dot paths, including zero-based array positions (`slides.0.title`). Select module
then highlights the marked element and opens/focuses its field in the manager.
Unmarked areas retain whole-module selection. See [the manual](docs/index.md).

For local text updates, add `data-rakun-preview="text"` to a direct text binding.
`<Title {...title} data-rakun-field="title" />` enables its text binding
automatically. Eligible edits reach the iframe after 150 ms without another
preview API request; Dynamic Data and unsupported changes use server rendering.
See the React manual for the binding contract and text attribute support.

## API + manager with a separate frontend

Set `web: false` to keep the API and manager in Bun and render the public site
in Next.js (or another HTTP client). Add `manager: false` for an API-only host.
The existing full stack behavior remains the default.

```ts
import type { RakunBunConfig } from '@rakun-kit/bun'
import { createRakunBootstrap } from './src/rakun/bootstrap'

export default {
  bootstrap: () => ({
    ...createRakunBootstrap(),
    revalidate: {
      url: process.env.RAKUN_REVALIDATE_URL!, // https://www.example.com/api/revalidate
      token: process.env.RAKUN_REVALIDATE_TOKEN!,
    },
  }),
  web: false,
  manager: {
    preview: { webBaseUrl: 'https://www.example.com/preview' },
  },
} satisfies RakunBunConfig
```

This mode skips module/document discovery, web bundles, static generation,
route-cache loading, and `public/` serving/copying. Bun serves the API, media,
manager and its assets; other page paths, RSC and local revalidation return 404.
`invalidatePath()` requires Bun web rendering. Manager preview is disabled
unless `manager.preview.webBaseUrl` is provided.

Keep content types, literals and Rakun route definitions in Bun's `bootstrap`.
Next.js owns its page components and modules, and reads Rakun pages over HTTP.
Configure the Next helpers `createRakunGenerateStaticParams` and
`getRakunPageFromProps` with the absolute Bun API URL, for example
`https://cms.example.com/api`. Mount a separate dynamic preview catch-all at
`/preview/[[...slug]]`, remove the `/preview` prefix when resolving Rakun paths,
and read its token with the same `tokenParam` (default `rakun_preview`).

Mount `createRakunRevalidateHandler` from `@rakun-kit/next/revalidate` on the
external URL above with the same token. Use **`bootstrap.revalidate`**, rather
than Bun's top-level `revalidation`, which regenerates Bun-rendered pages and
is rejected with `web: false`. Next's API/web manual covers HTTP rendering,
metadata and preview. The Bun API must be reachable during `next build`.
Set the manager's SEO `siteUrl` to the public frontend origin for public links.
For media rendered on the external site, configure an absolute `publicBaseUrl`
on the media service so URLs resolve against the CMS origin.

Production route and gzip caches are bounded by count, bytes, and idle time.
The defaults retain at most 128 rendered routes and 32 MiB in each cache, purge
entries after five idle minutes, and keep the newest two complete disk
generations per static route. Override them when needed:

```ts
const bunConfig: RakunBunConfig = {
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

Expired routes are reloaded from disk without regeneration. Use `0` for an idle
timeout to disable time-based eviction, or `0` for a byte/entry limit to disable
that memory cache.

## Local media storage

Server reimport and poster generation read local files directly, including
private files and setups with a relative API base. Binary uploads pass the
unread Fetch body to core for authorization and signed-size enforcement before
buffering, with cancellation on rejection or interruption.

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

## Filesystem modules

Both forms are discovered without an index registry:

```text
src/modules/Hero.tsx
src/modules/Gallery/index.tsx
```

The resulting names are `Hero` and `Gallery`. Duplicate names fail the build.
Modules are server-rendered by default and their code is absent from browser
bundles. A top-level `'use client'` directive creates a self-contained browser
bundle and a hydrated island. Rakun also follows static imports, so a server
module is promoted to a client boundary when it imports a client component from
another file or `Image` (and other client exports) from `@rakun-kit/react`:

```tsx
'use client'

import { useState } from 'react'

export default function Counter({ initial = 0 }) {
  const [value, setValue] = useState(initial)
  return <button onClick={() => setValue(value + 1)}>{value}</button>
}
```

An unresolved route uses the framework's empty `NotFound` fallback and returns
HTTP 404. Add `src/modules/NotFound.tsx` to render an application-specific 404
module; Bun keeps the response status and marker automatically.

Rakun page content stays separate from this code. A content save regenerates
only the HTML and path-scoped render payload; source changes rebuild code and
hashed assets.

## Rendering and navigation

`web.staticPaths` is the source of truth for build-time routes. Each static path
gets HTML plus a `flight.rsc` render payload. Other paths resolve through
`web.page` at request time. Client navigation requests `/_rakun/rsc/*`, swaps
the rendered tree, and imports only client bundles referenced by the
destination page. Pages with client modules carry one JSON payload with their
hydration props, page info, and literals; server-only pages omit it. Web module
bundles, navigation, and the manager are built as
independent graphs, so a public page never downloads manager code or incidental
shared chunks. The manager keeps its own lazy-loaded graph under
`/assets/manager/`; route chunks produced by `React.lazy` load only after that
manager route is visited. Production builds consolidate the manager shell into
one initial script, emit one lazy root bundle per built-in manager screen, and
retain only genuinely shared supporting chunks. Lucide's runtime registry is
also reduced to the menu and module-picker icons declared by the bootstrapped
content types instead of emitting the complete icon catalog.
The manager HTML is never cached, and every production manager asset URL,
including lazy chunk imports, includes a build version. This prevents an older
browser-cached chunk from being reused after an update.

The manager receives a Bun-provided `linkComponent`; Bun owns manager click
routing and prefetches built-in route chunks on hover, focus, or touch.

Internal links prefetch their flight and destination client modules on hover,
focus, or touch, so the subsequent navigation can reuse the warmed response.
API and manager links keep their normal full-document navigation behavior.

Use the exported `Link` component for web links when prefetch needs to be
disabled for a specific destination:

```tsx
import { Link } from '@rakun-kit/bun'

<Link href="/about">About</Link>
<Link href="/large-report" prefetch={false}>Large report</Link>
```

Client modules can read the current URL pathname with `usePathname()`. The hook
returns the server-rendered pathname on first render and updates after Rakun
client navigation, including browser back and forward navigation:

```tsx
'use client'

import { usePathname } from '@rakun-kit/bun'

export default function NavigationStatus() {
  const pathname = usePathname()
  return <span>{pathname}</span>
}
```

Add `src/document.tsx` to define the application shell. It is a server component
and follows the same `children` layout shape as a Next.js root layout:

```tsx
import type { RakunBunDocumentProps } from '@rakun-kit/bun'

import './globals.css'

export default function Document({ children, page }: RakunBunDocumentProps) {
  return (
    <html lang={page.language?.code ?? 'en'}>
      <head>
        <link rel="icon" href="/favicon.svg" />
      </head>
      <body>
        <div className="site">{children}</div>
      </body>
    </html>
  )
}
```

The framework bundles global CSS imported by the document and injects page SEO,
styles, navigation scripts, and the Rakun root inside the rendered document. The
file must export a default server component. Configure PostCSS plugins through
`css.plugins`; Rakun runs them for CSS from the application source tree in both
development and production. For Tailwind CSS v4:

```sh
bun add -d tailwindcss @tailwindcss/postcss
```

```ts
import tailwindcss from '@tailwindcss/postcss'

const bunConfig: RakunBunConfig = {
  css: {
    plugins: [tailwindcss()],
  },
}
```

Then import `@import 'tailwindcss';` from the stylesheet directly. No generated
CSS file or separate watcher is required.

## Path invalidation

The public primitive is `invalidatePath(path)`. Static regeneration renders a
new generation separately, writes complete HTML and render payload files, then
swaps the in-memory route pointer. Failed rendering leaves the previous version
available.

```ts
const app = createRakunBun(config)
await app.invalidatePath('/about')
```

The authenticated HTTP endpoint accepts the existing core revalidation shape:

```http
POST /_rakun/revalidate
Authorization: Bearer <token>
Content-Type: application/json

{"path":"/about"}
```

`invalidateTag` is intentionally not implemented. Rakun remains responsible for
content relationships and calculating affected paths.

Static HTML and flight responses require browser revalidation, so a regenerated
path cannot remain hidden behind a stale browser cache. Requests carrying the
manager preview token bypass the static route cache entirely and are served
with `Cache-Control: no-store`.

## Development and production

`rakun-bun dev` watches `src` and an external module directory when configured.
It rebuilds the document and server graph for server-only changes, rebuilds only
the affected client entries when a client module changes, invalidates static
routes for lazy regeneration, and replaces the rendered tree over the
development WebSocket. A failed rebuild leaves the current application active;
a browser-side update failure falls back to a page reload.

It also watches the installed manager's `dist` JavaScript and CSS. Rebuilding
`@rakun-kit/manager-react` updates the served bundles and reloads open manager
pages without restarting the server. Application-only changes do not reload the
manager. The repository's `bun run preview:bun` command builds and watches manager
source automatically.

The first development build stores the browser, navigation, and manager build
metadata and assets in `.rakun/cache`. Later starts use file metadata as a fast
path and verify changed candidates against the stored hashes before reusing the
client, navigation, and manager output. The cache is independent from `dist`, so
a production build does not make the next development start cold. Missing cached
outputs or a changed dependency cause a normal rebuild. Incremental client
rebuilds refresh the persistent cache for the following process. The server graph
has its own validated cache and is imported into each new process; changing any
of its source inputs rebuilds it. The cache is disposable and `.rakun/` should
remain ignored by source control.

Development does not load or prerender `web.staticPaths`. Every web and flight
request is rendered dynamically with `Cache-Control: no-store`, even when core
marks the page as static. Route-cache persistence and static generation are only
used by production builds and production servers. Rakun initialization runs in
parallel with development code compilation to reduce cold-start latency.

Normal web pages automatically include the Rakun development toolbar. It shows
route and document metadata, links to the configured manager, lists rendered
layout/template/content modules, highlights their wrapper-free DOM roots, and
inspects the props received by each module. **Refresh data** clears prefetched
pages in the browser and fetches the current route again, keeping the scroll
position. It follows client-side Bun
navigation and reload updates. Manager preview pages use **Select module** to
highlight modules and open their editing section. Public production pages omit
the development toolbar and module markers.

`rakun-bun build` displays the current phase and elapsed time while it loads
configuration, bundles code, renders static routes, creates the production
server, and analyzes the output. Interactive terminals use a spinner; redirected
output and CI receive stable log lines without terminal control codes.

The command writes:

```text
dist/
  server.js
  assets/
  routes/
  manifests/
    build.json
    client.json
    modules.json
    routes.json
```

The build report includes elapsed time and lists prerendered routes with their
HTML, flight, raw client asset, and gzip transfer sizes, followed by each client
bundle with its raw and gzip sizes, runtime routes, the manager's initial
payload and complete lazy output, server bundle, and total output size. Large
route and bundle lists keep their first and last entries and collapse the middle. The programmatic
`RakunBunApplication.build()` result exposes the same per-route asset and byte
metadata through `routes`.

Run the production output with `rakun-bun start` or `bun dist/server.js`.
Production assets are gzip-compressed on demand with Bun's native compressor
when the browser advertises support through `Accept-Encoding`. Compressed bytes
use the bounded memory cache, while development serves the original files to
keep rebuilds immediate.

Set `RAKUN_MEMORY_DIAGNOSTICS_INTERVAL_MS` to emit one readable memory summary
at startup and then at that interval. It is disabled by default; `10000` is a
reasonable production interval:

```sh
RAKUN_MEMORY_DIAGNOSTICS_INTERVAL_MS=10000 rakun-bun start
```

Each searchable `[rakun:memory]` line groups total RSS and deltas, live
JavaScriptCore heap, RSS minus that live heap, route and compressed-asset cache
bytes, collaboration rooms and stored update bytes, realtime subscribers,
MongoDB connections, pending requests, watchers, and rebuild state. This makes
the output usable directly in Railway logs. In particular, growth in
`collaborationPersistedRooms` and `collaborationAdapterMiB` identifies the
default process-memory collaboration adapter; hydrated documents can expire
while their unsaved serialized state remains in that adapter. If the named
counters and `jsHeapMiB` remain flat while `rssMinusJsHeapMiB` grows, the
unattributed growth is in reserved runtime or native memory rather than live JS
objects. The sampler observes memory but does not force garbage collection.

Set `RAKUN_MEMORY_DIAGNOSTICS_FORMAT=json` when a log collector should receive
the complete sample as pure structured JSON instead. Human-readable output is
the default.

For custom monitoring, `app.getMemoryDiagnostics()` returns the same values as
raw bytes and counters instead of formatted MiB fields. The public return type
is `RakunBunMemoryDiagnostics`. Intervals below 1000 ms are rejected to avoid
turning diagnostics into a meaningful source of load.

## Manager memory profiler

The Bun manager's Debugging section includes **Memory profiler**. Users with
`system.memoryProfiler.read` can open live and historical sessions; users with
`system.memoryProfiler.manage` can start, stop, and delete them. Starting a
session stores a first sample immediately and then one sample every five seconds
in MongoDB. Each session is named in the manager from its start date and time,
shows RSS evolution plus the named Rakun counters, and can be reopened or
deleted with all of its samples. The profiler is Bun-specific and is wired by
the Bun adapter automatically; do not configure its collector in application
code. It is independent from the environment-variable log sampler above.

`await app.stop()` closes HTTP, file watchers, MongoDB, hydrated collaboration
documents, and Bun's memory caches. Applications started with `startRakunBun()`
also perform this graceful cleanup for `SIGTERM` and `SIGINT`, including Railway
deployment shutdowns.

## Public API

- `RakunBunConfig`, `RakunBunCacheOptions`, `RakunBunCssOptions`,
  `RakunBunDocumentProps`, `loadRakunConfig()`, and `resolveRakunConfig()`
- `createRakunBun()` and `startRakunBun()`
- `RakunBunApplication.build()`, `.fetch()`, `.serve()`,
  `.getMemoryDiagnostics()`, `.invalidatePath()`, and `.stop()`
- `RakunBunMemoryDiagnostics`
- `discoverRakunModules()`
- `createBunPlatform()`
- `Link` and `usePathname()` for Bun client navigation
- `RakunRouteCache` and `RakunRouteCacheOptions`

The `web` config hook can replace direct core reads for a remote or test data
source. Normal monolithic applications should use `bootstrap` and let the
adapter call core directly.
