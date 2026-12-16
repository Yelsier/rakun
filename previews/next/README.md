# Rakun Next Preview

Next.js App Router preview for `@rakun-kit/next`.

## Setup

Create `previews/next/.env.local` from `.env.example`:

```bash
MONGO_URI=mongodb+srv://USER:PASSWORD@HOST/DATABASE
SEED_PREVIEW=true
PREVIEW_ADMIN_EMAIL=admin@rakun.local
PREVIEW_ADMIN_NAME=Preview Admin
PREVIEW_ADMIN_PASSWORD=admin1234
RESEND_API_KEY=
RAKUN_MAIL_FROM=
RAKUN_MANAGER_URL=http://localhost:3000/backend
```

Run the app:

```bash
bun run dev
```

Open:

- `http://localhost:3000` for seeded home page
- `http://localhost:3000/use-cases/multi-market-campaign/` for the shared
  template example
- `http://localhost:3000/use-cases/product-stories/` for a second document
  using the same template
- `http://localhost:3000/backend` for manager

Default seeded login:

```text
admin@rakun.local / admin1234
```

## Runtime platform

The bootstrap configures a persistent Next platform with authenticated SSE at
`/api/realtime`. The existing catch-all API handler serves the stream
automatically, so the preview does not need a custom server or another route
file. The manager discovers this through the core bootstrap response, so idle
edit screens do not poll collaboration or locale endpoints. Set
`RAKUN_REALTIME_ENDPOINT` only when the public endpoint differs.

Set `RAKUN_DEPLOYMENT=serverless` to use Next's serverless/polling defaults instead.
The persistent/SSE setup remains the default. Neither profile enables durable
processing until `RAKUN_EVENT_SYSTEM_ENABLED=true`.

## Durable tasks, external ticks and worker

Configure these values in `previews/next/.env.local` (use a Mongo replica set or
compatible cluster; leave your other preview settings in place):

```dotenv
RAKUN_EVENT_SYSTEM_ENABLED=true
RAKUN_DEPLOYMENT=serverless
RAKUN_TASK_TOKEN=replace-with-your-own-local-token
RAKUN_TASK_BUDGET_MS=5000
RAKUN_TASK_BATCH_SIZE=20
RAKUN_TASK_URL=http://127.0.0.1:3000/api/tasks
```

The catch-all route in `app/api/[[...rakun]]/route.ts` mounts the protected task
endpoint only when a token is configured. POST processes short tasks within the
configured budget and batch; GET returns shared executor health. Both require
`Authorization: Bearer <token>` and use `no-store` responses. `maxDuration` leaves
headroom over the default processing budget; keep it above any custom budget.
Without durable mode the endpoint returns 409. Without a token it is absent.

From `previews/next`, start the app with `bun run dev`. In another terminal:

```sh
bun run events:demo
bun run events:http-health
bun run events:tick
bun run events:health
```

`events:demo` persists an immediate `preview.ping`, a `preview.persistent` job and
a one-off ping scheduled ten seconds later. It prints their IDs. These tasks have
no external effects and do not modify content. `events:tick` calls the real HTTP
endpoint; run it again after ten seconds to materialize and process the scheduled
ping. `events:health` reads shared health, job states, attempts and results directly
from MongoDB without starting an executor. The persistent job remains pending.

Start the separate worker in a third terminal:

```sh
bun run worker
```

`server/worker.ts` uses the same bootstrap, task registry and database as the API.
It explicitly starts a persistent loop, which also claims `preview.persistent`.
Use `bun run events:health` to see its completed result and the distinct
`lastBoundedActivationAt`/`lastPersistentActivationAt` timestamps. Ctrl+C/SIGTERM
awaits `shutdownRakun()`. These scripts run with Bun and load `.env.local` from
the package directory. They do not seed or reset the database.

For an external Unix scheduler, export `RAKUN_TASK_TOKEN` and `RAKUN_TASK_URL` in
its environment and use:

```cron
* * * * * curl --fail --silent --show-error --max-time 25 -X POST -H "Authorization: Bearer $RAKUN_TASK_TOKEN" "$RAKUN_TASK_URL"
```

The installable example is in `scripts/scheduler.cron.example`.

`RAKUN_DEPLOYMENT=persistent` lets the Next host process both task classes without
external ticks. Use serverless mode for the walkthrough above so the HTTP ticks
and separate worker have observable, independent roles. The manager's Logs page
shows task lifecycle events; scheduling UI belongs to the next delivery.

## Plugin code editor

This preview registers `@rakun-kit/plugin-code-editor` in the manager client
boundary at
`app/backend/[[...slug]]/preview-manager.tsx`.

Open the seeded `Lexical Code Blocks` article in the manager to edit its
RichText code block, switch the syntax language, save it, and reopen it. This
preview limits the selector to Plain Text, JSON, JavaScript, TypeScript, HTML,
and CSS.

## Seed

The API route seeds preview data on first request when `SEED_PREVIEW` is not
`false`. Seeded data matches the Vite preview shape:

- `Language`
- preview admin role and user
- `Header` and `Footer` layout modules
- `en`, `es`, and `es-MX` locales, with `es-MX` falling back to `es`
- home, about, and contact `Page` records with seeded locale variants
- inline `HelloWorld` modules in the seeded page `_iterator`
- two `UseCase` documents with unique Content modules and one shared Template
  composed as Hero -> LayoutWithInfo(Content) -> Newsletter
- a `FeatureCarousel` module that demonstrates dynamic data bindings from
  `Project`
- a `CategoriesGallery` module that maps `Category` records, then uses a nested
  list mapping to turn each related `Project` into an image card
- local SVG `Media` records used by the related project galleries
- an `ImagePlayground` record with 18 selected images (three distinct media
  records for each of the six SVGs) for testing compact previews and
  dialog-based reordering
- a reorderable `f.array(f.link())` in the header, plus a titled direct
  `f.link()` in the footer
- `Author` and `Article`
- `RouteLocaleVariant` assignments and route maps for `/`, `/es/`,
  `/es-MX/`, `/about/`, `/es/sobre/`, `/es-MX/sobre-mexico/`,
  `/contact/`, `/es/contacto/`, and `/es-MX/contacto/`

The seed is idempotent and also repairs the seeded home `_iterator` so
`HelloWorld`, `FeatureCarousel`, and `CategoriesGallery` stay present after
local database reuse.

## Shared use case template

Open either seeded use case in the manager. Its Content tab contains only the
sections owned by that document. The Template tab contains the shared hero, a
two-column `UseCaseLayoutWithInfo`, and the newsletter. The built-in Content
item is nested in the layout's otherwise empty `blocks` field.

`UseCase` declares Content, Hero, LayoutWithInfo, and Newsletter once in its
`iterator`; because it is routeable, Template is enabled automatically and
offers that same module catalog plus the built-in Content item.

The hero title and summary use current-document bindings, so the same shared
hero renders different copy on each URL. Editing the aside or newsletter from
either document updates both pages, while editing Content updates only the
selected use case. Header and Footer come from the route layout and remain
outside the template.

The seeded `FeatureCarousel` is a reusable layout module. Its title can be bound
to a selected `Project`, and its item list can be populated from filtered
`Project` records. The manager stores those bindings in `_bindings`; manually
added carousel items are kept and merged with the dynamic list output.

The seeded `CategoriesGallery` demonstrates a recursive mapping without storing
`Category.projects`. Its outer list comes from `Category`; its `images` target
is a `blocks` field whose nested list queries projects with a `category._id`
matching the category currently being mapped. Every related project then maps
its `title`, generated `href`, and singular `image` into a
`CategoriesGalleryItemImage`:

```ts
images: {
  kind: "list",
  contentType: Project.name,
  itemName: CategoriesGalleryItemImage.name,
  query: {
    filter: { "category._id": { $current: "_id" } },
    options: { limit: 10, sort: { title: "asc" } },
  },
  map: {
    title: { contentType: Project.name, path: "title" },
    href: { contentType: Project.name, virtual: "href" },
    image: { contentType: Project.name, path: "image" },
  },
}
```

## Custom API Operation

The preview defines `apiOperations` in `server/api-operations.ts` and passes it
to the Rakun bootstrap in `app/api/[[...rakun]]/route.ts`.

The seeded `HelloWorld` module is a client component with a button that calls
the public `demo.helloWorld` operation through the typed client:

```tsx
import { createRakunApiClient, type GetClient } from '@rakun-kit/next/web/client'
import type { apiOperations } from '../server/api-operations'

type PreviewApiClient = GetClient<typeof apiOperations>

const apiClient: PreviewApiClient = createRakunApiClient<typeof apiOperations>({
  baseUrl: '/api',
})

const result = await apiClient.query('demo.helloWorld', { text })
```

The same registry exposes `demo.sendTestMail` as a public mutation. It renders
`emails/TestEmail.tsx` with typed props and sends it through the configured
Resend adapter:

```ts
const result = await apiClient.mutation('demo.sendTestMail', {
  to: 'you@example.com',
  name: 'Ada',
  activationUrl: 'https://example.com/activate',
})

console.log(result.id)
```

Set `RESEND_API_KEY` and `RAKUN_MAIL_FROM` in `.env.local` before calling the
operation. Preview and compatibility-check the same template with:

```bash
bun run mail:preview
bun run mail:check
```

Those variables also enable manager account recovery. Password reset emails use
`RAKUN_MANAGER_URL` as their public manager base URL.

Mail attempts and results are persisted in the generic Rakun event log. Open
`/backend/debugging/logs` to inspect them through the built-in manager UI. Its
native `manager.logs.list` operation requires an authenticated session with the
`system.eventLog.read` permission and supports cursor pagination and composable
filters. Stored mail events contain operational metadata only; email content
and recipient data are intentionally excluded.

## Rendering

The page route uses `createRakunDatabaseWeb` with the same bootstrap as the API,
so builds and server rendering read MongoDB directly instead of fetching the
preview's own Route Handler. It renders the result with `RakunPageRenderer`:

```tsx
<RakunPageRenderer page={page} loadModule={(name) => import(`../../modules/${name}`)} />
```

Modules in `previews/next/modules` are server modules by default. Add
`"use client"` only to modules that need hooks or browser events.

## Build

```bash
bun run build
```
