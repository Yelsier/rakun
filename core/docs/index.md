# Rakun AI manual and package index

This is the entry point for coding agents working on an application that uses
Rakun. It describes the package map, the normal architecture, and the public
surface of `@rakun-kit/core`. Read the manual for every adapter used by the
application before editing its integration.

In an installed project this file is located at
`node_modules/@rakun-kit/core/dist/docs/index.md`. Other package manuals use the
same `dist/docs/index.md` location.

## Package map

| Package                         | Use it for                                                                          | Installed manual                                                |
| ------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `@rakun-kit/core`               | Domain model, bootstrap, operations, auth, routes, media, mail and shared contracts | This file                                                       |
| `@rakun-kit/next`               | Next.js App Router API, manager, media and web rendering                            | `node_modules/@rakun-kit/next/dist/docs/index.md`               |
| `@rakun-kit/express`            | Express API and local-media adapter                                                 | `node_modules/@rakun-kit/express/dist/docs/index.md`            |
| `@rakun-kit/bun`                | Bun API and manager, with optional filesystem modules, SSR and static route generation            | `node_modules/@rakun-kit/bun/dist/docs/index.md`                |
| `@rakun-kit/react`              | Framework-neutral React module rendering and shared development UI                  | `node_modules/@rakun-kit/react/dist/docs/index.md`              |
| `@rakun-kit/manager-react`      | Manager UI, clients, navigation and plugin runtime                                  | `node_modules/@rakun-kit/manager-react/dist/docs/index.md`      |
| `@rakun-kit/manager-locales`    | Optional manager UI locale packs                                                    | `node_modules/@rakun-kit/manager-locales/dist/docs/index.md`    |
| `@rakun-kit/s3`                 | S3 and S3-compatible media storage                                                  | `node_modules/@rakun-kit/s3/dist/docs/index.md`                 |
| `@rakun-kit/smtp`               | SMTP mail delivery                                                                  | `node_modules/@rakun-kit/smtp/dist/docs/index.md`               |
| `@rakun-kit/resend`             | Resend mail delivery                                                                | `node_modules/@rakun-kit/resend/dist/docs/index.md`             |
| `@rakun-kit/jsx-email`          | Typed JSX Email template rendering                                                  | `node_modules/@rakun-kit/jsx-email/dist/docs/index.md`          |
| `@rakun-kit/openai`             | OpenAI-backed automatic content translation                                         | `node_modules/@rakun-kit/openai/dist/docs/index.md`             |
| `@rakun-kit/plugin-code-editor` | Code blocks in manager RichText fields                                              | `node_modules/@rakun-kit/plugin-code-editor/dist/docs/index.md` |
| `create-rakun-app`              | Official project generator and framework starter templates                          | `node_modules/create-rakun-app/dist/docs/index.md`              |

Choose one server adapter (`next`, `express`, or `bun`). Add one media adapter if
uploads are required and one mail adapter if outbound mail is required.
The Bun and Next adapters integrate `manager-react`. Custom hosts can use it directly.
For a separate frontend, Bun supports `web: false` for API + manager, and
`manager: false` as well for API only. A Next.js frontend can use the HTTP helpers
from `@rakun-kit/next/web` with Bun's absolute API URL, without hosting another
Rakun backend. Keep route definitions in the backend bootstrap; configure
`bootstrap.revalidate` to notify Next's authenticated revalidation endpoint and
`manager.preview.webBaseUrl` to point to its preview route. See both adapter manuals.

`previews/express`, `previews/bun`, `previews/tenants-bun`, and `previews/next` are private example applications in the Rakun
repository, not installable packages, so they do not have installed manuals.
The Bun tenants preview seeds organizations, local roles, invitations, private
media and contextual product routes; use `bun preview:tenants-bun:seed`,
`bun preview:tenants-bun` and `bun preview:tenants-bun:check` from the repository root.

## Module picker metadata

Content types used as iterator modules can configure `modulePicker` with
`title`, `description`, `category`, `preview` (an image URL), and `keywords`.
The manager identifies modules through text and previews, without module icons.
Remove `modulePicker.icon` from existing definitions; it is no longer supported.
`menu.icon` remains available for content-type navigation and is not used as a
module icon.

## Typical architecture

1. Define literals, content types, routes and any custom operations in
   framework-neutral server modules.
2. Call `rakunBootstrap` once, or pass the same options to an adapter that calls
   `ensureRakunBootstrap`.
3. Mount the API with `@rakun-kit/next` or `@rakun-kit/express`.
4. Render the manager and web modules with the corresponding React integration.
5. Keep browser code away from server secrets and server-only package entries.

## Install and peer requirements

```sh
bun add @rakun-kit/core mongodb ffmpeg-static zod
# Node.js image optimization only
bun add sharp
```

`mongodb` and `ffmpeg-static` are peer dependencies. `bcrypt` is only needed by
Node runtimes; Bun uses its native password implementation. `sharp` is an
optional peer used by the default Node.js image processor and as the fallback
for Bun versions without `Bun.Image`. Adapters and optional services are
separate packages.

The npm `latest` tag serves stable releases. Use `@beta` to try a package with a
prerelease, for example `bun add @rakun-kit/core@beta`. A beta release can install
compatible prereleases of its Rakun dependencies.

## Bootstrap

```ts
import { ContentType, f, rakunBootstrap } from '@rakun-kit/core'

const Article = new ContentType({
  name: 'Article',
  menu: { title: 'Articles', icon: 'newspaper', category: 'Content' },
  fields: {
    title: f.string(),
    slug: f.string().type('Slug'),
    body: f.string().type('RichText').optional(),
  },
  uniques: [['slug']],
  listFields: ['title', 'slug'],
})

rakunBootstrap({
  literals,
  contentTypes: [Article],
  routes,
  mongo: {
    MONGO_URI: process.env.MONGO_URI!,
    ENVIRONMENT: process.env.NODE_ENV === 'test' ? 'test' : 'production',
  },
})
```

Important bootstrap options are `literals`, `contentTypes`,
`internalContentTypes`, `routes`, `apiOperations`, `plugins`, `mongo`, `media`,
`mail`, `translation`, `collaboration`, `tenants`, `managerLanguages`, `login`,
`accountRecovery`, `logger` and `syncRoutes`.

- `rakunBootstrap(options)` registers configuration synchronously.
- `ensureRakunBootstrap(options)` registers it only if needed. Framework
  adapters use this to tolerate development reloads.
- `ensureRakunInitialized()` initializes logger, MongoDB, media and route sync.
  It is concurrency-safe, releases a partially opened MongoDB client after a
  failed initialization, and retries on the next call.
- `shutdownRakun()` closes every MongoDB client, releases hydrated
  collaboration documents, stops the durable executor and clears transient authentication state. Server
  adapters should await it during graceful shutdown.

`mongo.clientOptions` forwards options to the official MongoDB driver. Rakun
defaults `maxIdleTimeMS` to 60 seconds so unused pooled sockets are released;
set it explicitly to override that value. The driver's topology-monitoring
connection remains active until `shutdownRakun()` because it is required to
detect server availability. On Railway, use the database's private `MONGO_URL`
for service-to-service traffic rather than its public TCP proxy URL.

Do not import React, Next, Express or Vite into core configuration modules.

Manager content-type metadata includes the derived `hasGetHook` boolean, also
on nested inline content types. It reports whether `hooks.onGet` transforms
output without exposing the hook function. Official managers retain server
preview resolution for these types, slug normalization, private fields,
custom editors, Dynamic Data and references requiring population. Plain values
can otherwise update locally in a compatible preview renderer. Older metadata
without this flag keeps the server path. This flag is not a bootstrap option.

For durable event processing, adapter defaults, authenticated external ticks,
host shutdown, separate persistent workers and shared backlog monitoring, read
[execution.md](execution.md). Next supplies a protected task endpoint; Express
exposes `initializeRakunExpress()` for startup before the first request. Bun's
server owns its periodic executor and shutdown.

## Ownership and migration

Editorial content and media use explicit `owner` metadata for `own` permissions,
separately from `createdBy`. Initialization backfills existing documents and
protects a reserved technical Unknown user. Generic saves and restores cannot
transfer ownership, and user deletion is blocked while content is still owned.
Read [ownership.md](ownership.md) before upgrading, importing legacy content or
implementing a custom manager. Optional tenant domain contracts and core isolation
are described in [tenants.md](tenants.md). The React manager includes space selection,
organization administration, invitations and creation destinations. Tenant route mappings reuse published listing pages and propagate a separate public
context through queries and derived URLs. Accepted within-space ownership changes use `manager.transfers.*` and a separate
per-type `transfer` grant. Acceptance requires MongoDB transactions independently
of durable events. The same operations also move complete dependency packages between
Personal and tenant spaces, copying files privately and creating destination
drafts with new identities. Read the tenant manual for limits and recovery.
Its [configuration examples and release procedure](tenants.md) cover Personal-only
and organization installations, shared/mapped routes, standalone capabilities and
consistent database/media recovery. CMS backup restores preserve current family
authority and advance revision identities; they require quiesced writers and do
not replace a full database/object-storage backup.

## ORM transactions

`getMongoService()` returns a `DBService` with the portable
`transaction(async tx => ...)` API. Import `DBService`, `DBTransaction`,
`DBTransactionErrorCode` and `DbErrorTransaction` from `@rakun-kit/core`.

```ts
const db = await getMongoService()
const id = await db.transaction(async (tx) => {
  const article = await tx.create(Article, {
    _type: 'Article',
    title: 'Hello',
    slug: 'hello',
  })
  await tx.update(Article, article._id, { title: 'Ready' })
  return article._id
})
```

- Use only the supplied `tx` for participating operations and pass it to domain
  helpers. Calling the root service from inside the callback is rejected.
- CRUD, queries, dependency checks and `tx.versions` share the transaction.
  History snapshots, pruning and ORM writes performed by hooks through
  `context.db` commit or roll back together. The normal per-operation versioning
  semantics still apply; bulk updates do not acquire individual history entries.
- Await every operation sequentially. Nested transactions, parallel operations,
  raw database access, backups and migrations are unavailable in this scope.
  `context.rawDB` cannot be used from transactional hooks.
- Any failed scoped operation makes the transaction rollback-only, even if its
  error is caught. The handle expires at callback completion, commit, rollback or
  retry; do not retain it or start unawaited work.
- Mongo uses snapshot reads, primary routing, majority commit acknowledgement
  and driver retries. The callback and hooks can repeat. External side effects
  belong after the returned promise resolves; unrelated services such as mail,
  realtime and `recordEvent()` do not join the transaction automatically.
- Mongo requires a replica set or sharded cluster. A standalone deployment fails
  with `DbErrorTransaction` (`code: 'unsupported'`) before invoking the callback.
  Nontransactional operations continue to work on standalone deployments.

This transaction contract also supports the opt-in durable event/task engine
described below. A SQL adapter remains a future implementation. API error and
mutation tracing retains its existing persistent audit coverage; transaction
coordination does not create an additional business event by itself.

Set `RAKUN_TEST_MONGO_URI` to a disposable replica set to run the real transaction
integration tests. Existing Mongo suites use the same host override with their
own `cms_test*` database names. Without that variable, the new replica-set tests
are explicitly skipped and ordinary suites retain their existing local defaults.

## Runtime platform

Core domain code consumes a resolved `Platform` instead of importing runtime
image, crypto, filesystem, compression, or worker APIs. Omit `platform` to
detect Node.js or Bun and apply standalone defaults, or compose capabilities:

```ts
import { createPlatform, pollingRealtime, sharpImage } from '@rakun-kit/core'

rakunBootstrap({
  // ...normal Rakun options
  platform: createPlatform({
    deployment: 'serverless',
    image: sharpImage(),
    realtime: pollingRealtime({ intervalMs: 5_000 }),
  }),
})
```

Runtime, framework, and deployment remain independent dimensions. Runtime is
detected from `process.versions.bun`. Bun uses native `Bun.Image` when present;
Node.js and older Bun versions use `sharp`. The Bun adapter also falls back to
`sharp` when an OS-dependent codec cannot decode or encode the requested
format, so install the optional peer when formats such as AVIF must work across
all Bun hosts. `createPlatform` supplies every other default, so overrides
never require listing unrelated capabilities.

Every custom `ImageProcessor` implements `metadata`, `transform`, and
`placeholder`. `placeholder` returns `{ dataUrl, mime }` for direct storage as
an inline LQIP. The Bun adapter uses the native `Bun.Image.placeholder()` data
URL, while the Sharp adapter applies the requested reduced transform and
encodes its result as a data URL. Bun falls back to that Sharp path when its
runtime lacks the placeholder method or its native codec reports an unsupported
format or encode failure.

Realtime synchronization uses `pollingRealtime` or `sseRealtime`, both of
which expose transport metadata and a topic subscription contract. Polling is
the conservative default. `@rakun-kit/next` and `@rakun-kit/express`
automatically serve a configured SSE endpoint.
`sseRealtime()` defaults to `/realtime` relative to the adapter's API mount;
set `endpoint` only for a custom public route.

Custom server adapters can compose the framework-neutral helpers exported by
core: `parseRealtimeTopics`, `isRealtimeEndpointRequest`,
`createRealtimeSseStream`, and `authorizeRealtimeSubscription`. The host
remains responsible only for mapping its request/response APIs to those
primitives.

For browser SSE, `authorizeRealtimeSubscription` accepts the active organization
through the `tenantId` URL parameter, behind explicit context/header selection.
It resolves current tenant authority and requires every topic to match that
space. Personal and organization topics need separate SSE connections; see
[tenant isolation](tenants.md).

The built-in SSE provider keeps topic listeners in the current process.
Replicated deployments must supply a shared-broker `RealtimeProvider` that
implements the same `metadata`, `subscribe`, and `publish` contract.

`manager.uiLocales` exposes the provider's safe transport metadata so the
manager selects the same transport automatically. Core publishes stable
invalidation topics after collaboration updates and mutations affecting locale
variants, versions, comments, or notifications. Topic builders are exported
from `@rakun-kit/core/client`; use those helpers on both sides of custom
integrations instead of duplicating topic strings.

## Collaborative content working state

Saved content documents have a Yjs working document identified by content type
and document `_id`. This includes published documents and every independent
draft/version. Incremental edits converge in that working document; they do not
update the normal MongoDB content record, rebuild routes, or run `revalidate`.
The public web API therefore continues to read the last saved JSON snapshot.

`manager.contentCollaboration.sync` exchanges state vectors and incremental
updates over the normal authenticated HTTP operation transport. It is
idempotent protocol traffic and is not a business mutation.
`manager.contentCollaboration.save` is the explicit commit boundary: core
materializes the server-side `Y.Doc`, validates it with the normal
`ContentType`, persists the snapshot through the existing update flow, and then
runs revalidation. Promoting a draft remains a separate operation and consumes
its saved snapshot.

`manager.contentCollaboration.discard` replaces the shared working document
with the last persisted content snapshot and advances its saved state vector,
so every connected editor converges on the restored state without writing a
new content revision. It is a mutation because it intentionally removes shared
working changes.

Shared content templates use the same protocol through
`manager.templateCollaboration.sync` and
`manager.templateCollaboration.save`. Their room is keyed only by content type,
so editors working from different documents still see the same template. The
save operation validates and persists it through the normal template update
flow. `manager.templateCollaboration.discard` provides the equivalent reset to
the last persisted shared template. Template state never becomes part of an
individual content document's room.

The React manager combines this server protocol with per-user IndexedDB
persistence. Cached Yjs rooms can be opened and edited during a temporary API
outage and upload their missing updates after reconnection. This local cache is
working state only: the authenticated server Save remains the persistence
boundary for MongoDB and public reads.

Core uses a process-memory collaboration adapter by default. This preserves
unsaved changes across manager navigation while that API process lives. A
multi-process or restart-durable deployment must pass a shared adapter through
`rakunBootstrap({ collaboration: { adapter } })`. An adapter stores opaque Yjs
updates and saved state vectors; it must not write them into the public content
document. `createMemoryCollaborationAdapter` is exported as the reference
implementation.

The service releases each hydrated `Y.Doc` after five minutes without access
and reloads it from the adapter when needed. Set
`collaboration.roomIdleTimeoutMs` to tune this process-memory cache, or `0` to
disable idle eviction. Adapter state is never discarded by this purge, so
unsaved changes keep the durability guarantees of the selected adapter. A
custom adapter may implement synchronous `dispose()` to release its own
process resources during `shutdownRakun()` or service replacement.

`getRakunRuntimeDiagnostics()` exposes bounded runtime counts for monitoring:
MongoDB connections/services, realtime subscribers, authentication rate-limit
buckets, and collaboration rooms, locks, presence, and adapter diagnostics.
Custom `RealtimeProvider` and `CollaborationAdapter` implementations may expose
an optional synchronous `diagnostics()` callback; collaboration diagnostics use
counts and retained opaque byte sizes and must not include document or presence
payloads. The built-in process-memory collaboration adapter reports both room
count and serialized Yjs bytes, which distinguishes persistent adapter growth
from the separately expiring hydrated `Y.Doc` cache.

## Runtime memory profiling

`MemoryProfilerConfig` is an optional bootstrap capability for a persistent
host to provide a safe, numeric `collect()` memory sample and stable `runtimeId`.
Core persists sessions and their samples in MongoDB and exposes typed manager
operations for status, listing, reading, starting, stopping, and deleting them.
The host owns collection of runtime-specific measurements; core never imports a
framework runtime to do so. The Bun adapter supplies this capability
automatically. Sessions have their start timestamp, a status, and stored
samples; manager copy derives their date/time title locally. Use
`system.memoryProfiler.read` to inspect sessions and
`system.memoryProfiler.manage` to control or delete them. These are diagnostic
records, separate from the audit event log; lifecycle actions alone produce
safe audit events.

Collaboration sync also carries ephemeral presence for each open browser tab.
Presence reports the authenticated manager user and the currently focused
field, expires automatically, and is never included in the saved Yjs snapshot
or persistent event log. Custom shared adapters may implement the optional
`loadPresence` and `savePresence` methods to share this state across replicated
API processes; adapters without them keep presence local to one process.
On SSE deployments, core authorizes the collaboration room independently,
binds the tab presence to that stream, renews it from server heartbeats, and
removes it when the tab's last stream closes. This avoids client-side periodic
sync calls whose only purpose is presence. Polling uses its existing sync cycle.

This feature is scoped to saved content edit screens and their shared Template
editor. Create-form content becomes collaborative after its first save; its
shared Template is already collaborative because it exists independently of
that new document. Settings, route-layout overrides, literals, users, and other
administrative forms keep their existing local form state. Automatic content
translation updates the shared working document and still requires Save before
it changes the stored snapshot.

## Content types and fields

`ContentType` describes a collection and derives its validation and TypeScript
shapes. Use `f` factories rather than handwritten storage schemas.
`Fields` remains available as a backward-compatible alias and references the
same object, but new code and examples should prefer `f`.

Common factories include string, number, boolean, date, object, relation, file,
blocks and array/list forms. Fields are required by default; chain `.optional()`
when a value may be omitted. `.required()` remains available as an
explicit, backward-compatible modifier. Other modifiers include `.multiple()`,
`.managerOnly()`, `.apiOnly()` and `.noDynamic()` when applicable.
Special manager editors are selected with `.type(...)`, for example `Slug`,
`RichText`, `Email`, `Password` and `Image`.

Mark a record's representative image with
`image: f.file().type('Image').thumbnail().optional()`. The manager displays it
beside the first text column in content lists and beside the label in relation
and content-reference pickers, including selected
single values and multiple-value badges. Missing or broken images use an image
placeholder. This changes manager presentation only; stored media references and
web output stay the same. `.thumbnail()` requires a single Image file and
preserves other field modifiers. Declare one per content type; if several are
marked, the first field visible to the manager wins. API-only fields are ignored.
Manager content-type metadata exposes its name as optional `thumbnailField`,
including the compact target metadata of content-reference fields. Pickers query
that field alongside their label and use the normal populated media output,
including authorized private-media URLs and translated images.

Use `f.select(['draft', 'published']).segmented()` to display options as
horizontal segments in the manager. It also works with `.multiple()` and its
item limits. This changes presentation only: single selections remain strings,
multiple selections remain arrays, and field modifiers can be chained in any order.

Plugin field factories created with `createPluginField` must declare
serializable `meta.capabilities`. `valueKind` (`string`, `richText`, `number`,
`boolean`, `date`, `object`, `array`, or `unknown`) drives Dynamic Data type
compatibility. Under `dynamic`, `properties` exposes named leaf paths,
`mapProperties` allows those paths to be mapped independently, `relation`
enables content-type traversal, and `collection` enables homogeneous or
heterogeneous per-item mapping. This lets custom fields participate without
adding their names to manager or core type switches.

Custom server resolution belongs in the optional `runtime.populate` callback.
It receives `{ db, populate, populateLink }`, so a composite field can recurse
through nested fields or reuse Rakun's localized link resolver. Runtime hooks
are not sent to the manager. The generic web-output phase is exported as
`populateFields`; the former `populateLinks` name remains as a deprecated alias.

Homogeneous `f.array(...)` fields accept `.min(count)` and `.max(count)` item
limits. These methods are also available after `.multiple()` on relation, file,
select, and content-reference fields, for example
`f.file().multiple().min(1).max(4)`. Core enforces them on input, stored data and
output schemas, and exposes `minItems`/`maxItems` to the manager.

Routeable content types can initialize SEO string fields from the document being
created. Add `.seo('<seoField>')` to a source string field; the argument is
restricted to string properties of Rakun's built-in SEO model. For example,
`title: f.string().required().seo('title')` initializes `seo.title` as a dynamic
data binding to the document's `title`. This only initializes create forms: it
does not modify existing documents, and editors can change or clear the binding
before saving.

Date fields support the `Date`, `DateTime` and `Time` manager modes. `Date` and
`DateTime` persist JavaScript `Date` values; their write schema also accepts the
ISO datetime strings produced when those values cross JSON and normalizes them
back to `Date`. `Time` stores an ISO time string.

Use `f.title()` for editable headings. The field stores and returns
`{ text: string, headingLevel: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' }`.
The manager presents a text input and a compact heading selector. The default
level is `h2`; configure a different initial level with `f.title('h1')`.
Existing string values are normalized to the object shape using that level when
read or saved. The text must be nonempty for a filled field. `.optional()` and
`.translatable()` behave like other fields; automatic translation translates
only the text. Chain `.min(length)` and `.max(length)` to constrain the text,
for example `f.title('h1').min(5).max(80)`. Limits apply after trimming whitespace
and are enforced on input, stored data and web output, including legacy strings.
The manager displays the current character count and the configured limits.
Dynamic Data exposes `text` and `headingLevel`.
Render the result with `<Title {...title} />` from `@rakun-kit/react`.

The `f.link()` manager editor stores a direct `{ href, title }` value or an
internal `{ routeId, contentTypeId, title }` reference. Web output for these
values is `{ href, title }`, with internal `href` values localized by route.
`DataInput` and `DataFront` use those object shapes. Persisted legacy URL strings
remain readable, then receive an empty `title` when loaded in the manager or
normalized for web output. Dynamic data exposes link source properties as
`<field>.href` and `<field>.title`; list mapping targets expose those same two
paths independently and reconstruct the link object from their mapped values.

Use `f.menu()` for header and navigation trees. Its value is an ordered array
of link nodes with recursive `children`: direct nodes persist
`{ href, title, children }`, while internal nodes persist
`{ routeId, contentTypeId, title, children }`. Core validates every level and
recursively resolves internal nodes for web output as
`{ href, title, children }`. The manager can reorder and nest nodes with drag
and drop; there is no fixed nesting-depth limit.

`f.breadcrums()` declares a computed, API-only field intended for modules such
as heroes. When the module is rendered in a routable page, the field returns
`{ label, href }[]` from the highest route ancestor through the current page,
using localized route labels and paths. It returns `null` outside routable page
output. The field is part of `DataFront`, but not `DataInput` or `DBOutput`, and
does not appear in the manager.

Use `iterator` for ordered page modules. Rakun stores it as the reserved
`_iterator` field and edits it in the manager's Content tab. When the content
type has a `hasPage: true` route, Rakun automatically enables a separate shared
Template composition using the same module list as `iterator`. Templates contain
ordinary modules only; there is no special Content slot. The Content tab shows
shared modules as locked, collapsed cards and lets editors add page modules
before, between, or after them. Each shared entry has a stable `uid`; a page
entry's optional `templateBefore` anchors it before that shared `uid`. Entries
without an anchor, or whose anchor was removed, render after the template.
Shared values are controlled by Template. A page can reorder shared modules
using its optional `_templateOrder` array of shared `uid` values; unknown keys
are ignored and new template modules follow the explicitly ordered modules.
Web and preview use the same composition, including conditional shared modules.

For existing slot-based data, stop the application and run
`MONGO_URI=... bun run migrate:template-content -- --db <database>` from this
repository to inspect the migration, then add `--write` to apply it. The script
backs up originals in `_rakunTemplateContentBackup` and can resume interrupted
runs. It migrates documents (including drafts, locale variants and trash) and
`ContentVersion` snapshots, then removes the old slot from each template.
A container with a nested slot becomes page-owned to preserve the existing
layout; its siblings remain shared. Declare the migrated module types in the
container's `f.blocks(...)` field before restarting (an old `f.blocks([])`
accepted only the special slot and cannot validate page modules). For example,
use `f.blocks([{ name: Body.name, field: f.relation(Body, 'new') }])` for a
container receiving Body modules. Save outstanding collaborative work before
stopping the app; clear the affected server collaboration adapter rooms and
users' local IndexedDB collaboration caches before reopening the manager.
Invalidate the application's web route caches after migration. Do not deploy
this composition change against unmigrated slot-based templates.

```ts
import { StructuredData } from '@rakun-kit/core/internal-content-types'

const Page = new ContentType({
  name: 'Page',
  fields: {
    title: f.string().required(),
    slug: f.string().type('Slug').required(),
  },
  iterator: [
    { contentType: UseCaseSection, type: 'new' },
    { contentType: Hero, type: 'new' },
    { contentType: LayoutWithInfo, type: 'new' },
    { contentType: Newsletter, type: 'new' },
    { contentType: StructuredData, type: 'new' },
  ],
})
```

`StructuredData` is Rakun's native JSON-LD module. Add it to an iterator to make
it available in Content and shared Templates. Its Product, Article,
Organization, WebSite, and BreadcrumbList variants expose typed fields; Custom
accepts an arbitrary JSON object. Template fields can use the normal dynamic
data mappings, so one module can describe every document of a routeable content
type. Official React and Next renderers emit the corresponding safe
`application/ld+json` script without an application module file.

Call `.help(text)` on a field to expose optional guidance from a compact help
icon in the manager. The metadata survives other field modifiers and nested
relation encoding. Pass either direct copy or a manager translation key. Use
`.description(...)` for short guidance that should remain visible below the
field label.

For example, place Content inside an otherwise empty
`LayoutWithInfo.fields.blocks` list to render the document-specific sections
inside that shared wrapper. Route `layout` modules such as header and footer
remain outside the assembled template.

Content type names, field names and reserved fields are persisted API. Do not
rename them without a data migration and a review of manager and web consumers.
Use `.withHooks(...)` for lifecycle behavior; keep mutations and secrets out of
`onGet` transformations unless that behavior is explicitly intended.

Dynamic data list mappings may map a target `blocks`, link-array, or
relation-array field recursively. A map entry with `kind: 'list'` contains the
same `contentType`, optional `source` or `query`, `itemName`, and `map` shape as
a top-level list binding. In its query,
`{ $current: 'path' }` resolves against the parent source item and
`{ $document: 'path' }` resolves against the root document. The manager exposes
these values as `Current item` and `Current document`, respectively, supporting
flows such as Category -> gallery item -> related Project -> nested image card.
Source and target dynamic-field rules are enforced at every level.

Homogeneous link and relation arrays also accept per-item list mappings, at the
top level or recursively. This includes `f.relation(...).multiple()`, which is
the relation-array shorthand. Link items map `title` and `href`; relation items
map fields from their target content type. These arrays resolve to flat items,
while `f.blocks(...)` remains heterogeneous and resolves each item as
`{ name, value }`. A structured array may still use a direct whole-field binding.

## Routes and web output

Routes connect a content type field to a public URL. A page route may also have
a fixed `layout` with module slots and a `{ type: 'content' }` insertion point.
When a content type has a `hasPage: true` route, core adds optional `_seo`
metadata and can expose generated `href` values to dynamic data.

The `web.page` and `web.previewPage` responses expose modules only through their
required `layout` array. Document modules are in the `modules` property of the
`{ type: 'content' }` item; there is no duplicate top-level `modules` property.
Not-found responses use the same shape, while redirects return an empty layout.

The optional `info` object contains normal resolved page fields and route context
such as `locale` and `variantGroupId`. Translated website literals live in the
separate top-level `literals` property. Core removes the composition-only
`_iterator`, `_templateOrder`, `_seo`, and legacy `_iteratorUnlinked` fields recursively,
including from populated child relations, so nested page modules and SEO data
are not duplicated in `info`.

Use `@rakun-kit/core/web` for framework-neutral web types/utilities. Use the
Next or React manual for actual rendering. Route changes can affect configured
redirects, sitemap, robots output, preview, and adapter behavior.

The built-in `LlmsSettings` record backs an optional site-level `llms.txt`.
Editors curate a title, summary, free-form guidance, ordered sections, and
internal or external links in Manager Settings. Core renders the Markdown via
the public `web.llms` query; `getRakunWebLlmsTxt` provides the equivalent
server-only call. It resolves internal links for the requested language, uses
SEO `siteUrl` to make links absolute, and falls back to SEO `siteName` and the
default SEO description when title or summary is omitted. Disabled or unusable
configuration returns `null`. Only explicitly selected resources are included;
internal links without a public route are omitted while their section heading
remains. In Manager, routeable content types with document
visibility expose only published documents in this picker. Entries marked
optional are grouped under the conventional `## Optional` heading and retain
their section titles as third-level headings.

The authenticated `manager.localeVariants.list` result exposes `path` on a
language assignment when its exact document is published or hidden and has a
route map. Hidden documents use their generated identifier-based path. This is
the supported manager-facing way to build a contextual View page action; do not
query hidden `RouteMap` records from manager UI code.

For routeable content types with document visibility, only explicit
`published` and `hidden` values are eligible for the route map or public page
resolution. A legacy document with no `_visibility` is treated as a draft;
this fail-closed check also prevents an obsolete `RouteMap` entry from exposing
its content.

Hidden documents use their identifier instead of their slug, including the
configured home page. Hiding a document does not create a redirect to this
identifier path: its former slug URL returns not found, and a hidden home page
leaves its language root (`/`, `/es/`, etc.) not found as well. Route changes
continue to invalidate both old and new paths through the normal route events.
Public page resolution also rejects a hidden document at a stale slug or home
route still stored in `RouteMap`; hidden content is served only at a path ending
in its document identifier. Regenerate routes to replace obsolete map entries
and update the manager's contextual page link.

The public `web.staticPaths` query returns `{ path, ttl }` entries only for
route-map records whose configured page route has `dynamic: false`. Framework
adapters use it to generate static params and choose an ISR lifetime. A
monolithic server adapter may instead call the server-only
`getRakunWebStaticPaths`, `getRakunWebPage`, and `getRakunWebPreviewPage`
exports after bootstrap and initialization, avoiding an HTTP request to itself
during a framework build.

Set `revalidate: { url, token }` in bootstrap to notify the web host after a
manager mutation changes a public path. Core sends an authenticated `POST`
containing `{ path }`; the host adapter is responsible for invalidating its
page and data caches.

## Domain events and tasks

Commands always use the event/subscription flow. By default, preparation and
queued reactions finish inline before the call returns, without persisted jobs
or rollback. Set `eventSystem: { enabled: true, events, subscriptions, tasks }`
in bootstrap to enable transactions and durable delivery instead.
Definitions use `defineEvent`, `defineSubscription`
and `defineTask` from `@rakun-kit/core/events` (also exported by the main entry).
Plugins contribute the same registries through `plugin.eventSystem`; initializers
receive the service as `context.events` in both modes. Registration rejects duplicate identities
and incompatible subscription definitions before initialization.

In durable mode, use `getEventService().transaction(async ({ db, emit, enqueue }) => ...)` to
commit sequential business writes, domain events and pending deliveries together.
Transactional subscribers share that database handle; durable subscribers receive
independent persisted jobs after commit. `recordEvent()` remains the separate
audit API. Domain payloads and task results must be explicit plain JSON; include
identifiers and necessary facts rather than request contexts or whole documents.

Durable mode requires MongoDB transactions (replica set or compatible cluster).
Enabling it fails initialization on standalone MongoDB. Inline mode works on
standalone MongoDB. It awaits reactions in an invocation-local FIFO queue; after
a reaction fails, independent consumers still finish and the call rejects with
`InlineDeliveryError`, retaining completed writes. It has no recovery after a
crash. The durable executor starts automatically only with a
`persistent` platform profile and stops with `shutdownRakun()`. Serverless hosts
must arrange authenticated external calls to `processPending`; no scheduler
endpoint is installed by this delivery. See [events.md](events.md) for the full
contract, examples and execution limits.

Built-in content commands emit versioned events, including bulk writes and
historical restores. Transactional subscribers prepare routes and slug redirects;
durable subscribers revalidate the web host, create deduplicated manager
notifications, publish realtime invalidations and clean obsolete media storage.
Inline execution uses those same subscribers. Durable serverless deployments
must process pending work for these effects to arrive.

Import shared commands such as `createContent`, `updateContent`, `deleteContent`,
`promoteContentVersion`, `restoreContentVersion`, `assignContentLocales`,
`createComment` and `requestContentReview` from `@rakun-kit/core`. They accept the
same `{ input, ctx }` contracts used by the manager API and retain permission,
validation and editorial checks. `runDomainCommand(ctx, callback)` groups sequential
commands and tracks bulk writes through its supplied database handle when the
engine is enabled. See [commands.md](commands.md) for the full list and guarantees.
With durable events, `getEventService().schedules` supports one-off dates, cron
recurrences, IANA timezones (`eventSystem.timezone`, default UTC), execution windows,
overlap groups, revision-checked edits, pause/resume and pending cancellation.
Cancelled definitions can be deleted from listings while retaining history, or
reactivated for future occurrences without catching up cancelled dates. Manager
details expose both actions; linked publication windows must be recreated together.
The same bounded/persistent ticks materialize deduplicated occurrences and execute
them. Built-in `PublishContentTask`, `WithdrawContentTask` and `CreateBackupTask`
are registered by bootstrap; import them and the linked-publication-window and
withdrawal helpers from the main entry. Editorial tasks resolve current permissions
and approval, use saved content and guard withdrawal against reassigned variants.
Saving scheduled content requires `scheduleDecision: 'keep' | 'cancel'`; backups
deduplicate by job and require a persistent worker. See [schedules.md](schedules.md)
for contracts, examples, recovery and manager operations. The manager's
`/schedules` calendar/agenda displays only schedule definitions and their planned
occurrences, including past dates; internal jobs never appear there. Create schedules
in the content editor or beside backups. Editor withdrawals set the whole document
or variant to draft (`withdrawalScope: 'document'`), with publication-identity guards.
Debug → Events (`/debugging/events`) lists safe domain-event metadata through
`manager.events.list`, with task/subscriber executions in a separate view. Event
payloads and private task inputs are not exposed. The event view uses
`system.eventLog.read`; executions use `system.jobs.read`, with resource permissions.
Trusted repositories also provide `db.events.listEvents(DomainEventQuery)`.
Assign the independent
`system.schedules.read/manage` and `system.jobs.read/manage` permissions in addition
to resource permissions. See [events.md](events.md) for event queries and diagnostics.
Configure adapter execution with [execution.md](execution.md).

## Custom operations

Define public API behavior with the operation helpers and Zod input/output
schemas. Register the map through `apiOperations` so adapters and typed clients
share one contract.

```ts
import { defineOperation } from '@rakun-kit/core'
import { z } from 'zod'

export const apiOperations = {
  'demo.hello': defineOperation({
    access: 'public',
    kind: 'query',
    method: 'get',
    input: z.object({ name: z.string() }),
    output: z.object({ message: z.string() }),
    resolve: ({ input }) => ({ message: `Hello ${input.name}` }),
  }),
}
```

Keep operations in server modules. Client code should import the operation map
with `import type` and use the typed client supplied by its adapter.

Every API error, including expected 4xx errors, must reach Rakun's persistent
event log without persisting payloads, credentials, sensitive causes or raw
internal error messages. Successful mutations already emit
`<operation>.succeeded`; add explicit domain events for meaningful phases,
external effects or partial outcomes. Queries are not logged by default.

## Request context, auth and permissions

Adapters create a Rakun request context from headers, cookies and their response
abstraction. Prefer existing helpers such as `getUser`, `checkPermissions` and
`checkOwnership`; do not duplicate authorization rules in application code.

External manager login adapters are configured under `login.adapters`.
Provider emails must be verified and match an existing manager user; Rakun does
not provision users automatically. Password login can use persistent IP
blocking. Account recovery requires both a mail service and
`accountRecovery.passwordReset` configuration.

## Media, mail and translation

Core defines service contracts; concrete integrations are separate:

- Media: use `@rakun-kit/s3`, or local media from the selected framework
  adapter. Configure the result as `media` in bootstrap.
- Storage adapters may expose `getPublicObject`; Next.js, Express and Bun then
  serve public media through their normal `/media/<key>` API route. This
  gives public Rakun media a stable application URL while the backing object
  store remains private or uses expiring storage URLs.
- Mail: use `@rakun-kit/smtp` or `@rakun-kit/resend`; optionally render typed
  templates with `@rakun-kit/jsx-email`. Configure delivery as `mail`.
- Translation: use `@rakun-kit/openai` or implement the core translation
  adapter contract. Configure it as `translation`.

Never expose adapter credentials in client modules. Public and private media
have different URL semantics; do not replace stored media objects with raw URLs.
Manager media responses accept absolute URLs and same-origin paths such as
`/api/media/public/...`; local adapters and S3 setups using an API base path may
return the latter. Set an absolute `publicBaseUrl` on the S3 adapter when media
should use a public application or CDN origin.

Server processing uses `getMediaService().readMedia({ key, access? })`, which
returns the object's `Uint8Array` bytes and defaults `access` to the service's
configured access. Reimport and poster generation use this trusted read rather
than fetching browser URLs. Local adapters read the filesystem and S3 reads the
selected bucket with server credentials, including private objects. Callers must
authorize access before reading; this method is not a public download endpoint.
Custom `StorageAdapter`s should implement
`readObject({ key, access }): Promise<Uint8Array>`. For older adapters without
it, core fetches an absolute HTTP(S) URL from `createPresignedGet`; adapters whose
signed URLs are relative must implement `readObject`. Missing objects produce
`MediaErrorNotFound`; other storage failures produce `MediaErrorUnknown`.

The built-in manager upload protocol preserves Unicode original file names,
including accents, non-Latin scripts, and emoji, while storage object keys stay
adapter-safe.

Custom server hosts can call `handleMediaBinaryUpload(request, response)` with
either the original Node readable request (with `headers`), or
`{ headers, body: request.body, signal: request.signal }` for Fetch hosts, where
`headers` is a lowercase header record. The response needs only `statusCode`,
`setHeader`, `end` and optional `cookie`; it need not emulate a writable stream.
Pass the body unread: core resolves the session, verifies signed metadata and
permissions before consuming it. Consumption is bounded by the signed byte size;
overflow returns 413 and an empty, truncated, failed or aborted body returns 400.
Fetch readers are cancelled on rejection or interruption; Node requests are
paused with listeners removed so hosts can still send the error response. Image
and video optimization may buffer the authorized, bounded input. All upload
errors and successful mutations retain persistent API event logging.

The media manager can reimport an existing image or video with its currently
selected optimization settings. Rakun writes the replacement and its variants
under new storage keys, updates the existing `Media` record in place, and only
then removes the previous objects, so content relations keep the same media ID.
The `manager.media.replace` mutation applies the same safe storage sequence to
a newly uploaded image. It preserves the existing media ID, editorial details,
folder and relations while replacing its file metadata and generated variants,
then revalidates documents that reference it when route revalidation is configured.
With `eventSystem.enabled`, old-object cleanup and dependent-page revalidation are
independent durable deliveries after the media record commits; API success means
the replacement is persisted and its reactions are queued.
Videos can link a gallery image by its `posterMediaId`; web file output resolves
that reference to `posterUrl`. Public videos require a public poster. The
`manager.media.generatePoster` mutation accepts a video ID and a second, extracts
a JPEG frame with FFmpeg, saves it as a gallery image in the video's folder,
links it as the poster, and revalidates documents referencing the video.
When `generatePreview` is enabled, optimization stores a tiny `data:image/...`
LQIP string on `previewUrl` instead of uploading a separate preview object.
Its exact MIME may be selected by the runtime image processor; native Bun
placeholders are PNG data URLs, while Sharp uses the configured output format.
Older media that still have a `previewKey` continue to resolve normally.

Optimized video uploads use the `ffmpeg-static` peer dependency. Rakun keeps
MP4 as the primary object and exposes both MP4 and WebM entries through the
media `sources` array (`key`, resolved `url`, `mime`, and `size`). Existing
image-only `FileOptimizeOptions` remain valid; video quality defaults to 80 and
can be set with `video: { quality }`.

## Manager languages and user-facing text

Web/content-facing text belongs in Rakun literals. Manager UI text belongs in
the manager catalog. English manager copy is built into `manager-react`; add
optional packs such as Spanish through `@rakun-kit/manager-locales/es` and
`managerLanguages`.

Project-defined manager labels may use arbitrary keys. Field labels follow
`field.<fieldName>` and layout slots follow `layoutModule.<layoutKey>`.
The public `manager.uiLocales` response also exposes a validated HTTP(S) SEO
`siteUrl` for manager chrome and the configured home-page variant group for SEO
audits; no other SEO settings are included.

SEO audit snapshots are stored in the hidden internal `SeoAudit` content type.
It shares the `SeoSettings` permission resource: `own` permits creating dated
site or page reports, while `readAny` permits viewing reports created by other
editors. The manager uses normal content operations for this persistence, so
successful report creation is covered by the standard mutation event log.

## Public entrypoints

Document publication status is live workflow metadata. Collaborative saves and
history restoration preserve the current `_visibility`; they never restore a local
or historical publication state. To change it explicitly, use a workflow-only
`manager.update` / `updateContent` with `data: { _visibility }`, or publish via
`manager.contentVersions.promote` / `promoteContentVersion` to enforce approval
and route assignments. `manager.update` / `updateContent` and
`manager.contentCollaboration.save` accept optional
`publish: { routeKey?, languageCodes? }` to save and promote in the same domain
command; publication failure rolls back the content save in transactional mode.
Scheduled publication still uses the latest saved content. See
[schedules.md](schedules.md) for confirmation and execution behavior.

- `@rakun-kit/core`: bootstrap and the main domain/runtime API.
- The main server entry also exports `getRakunWebPage`,
  `getRakunWebPreviewPage`, and `getRakunWebStaticPaths` for server adapters
  that share Rakun's process and database.
- `@rakun-kit/core/contracts`: shared schemas, operation and locale contracts.
- `@rakun-kit/core/client`: browser-safe client types and utilities.
- `@rakun-kit/core/manager`: manager operation metadata and types.
- `@rakun-kit/core/web`: web output types and utilities.
- `@rakun-kit/core/types`: content-type-derived helpers.
- `@rakun-kit/core/logger`, `/errors`, `/literals`, `/api-utils`, `/plugins`,
  `/events`, `/event-log` and `/internal-content-types`: focused public surfaces.

Import only declared package entrypoints. Do not reach into `dist/esm`,
`dist/cjs` or source paths.

## Agent checklist

- Identify the host adapter and read its installed manual.
- Confirm an API is exported before importing it.
- Preserve the server/browser boundary and use `import type` for contracts.
- Reuse core validation, auth, operation, logging and service abstractions.
- Treat persisted names and public schemas as compatibility boundaries.
- Update application tests when content, routes, permissions or operation
  behavior changes.
