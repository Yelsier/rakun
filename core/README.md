# @rakun-kit/core

`@rakun-kit/core` contains Rakun's shared domain model and runtime. It defines content types, fields, Zod schemas, manager/web operations, request context, MongoDB connection handling, media service, permissions, translations, and typed contracts used by adapters (`@rakun-kit/next`, `@rakun-kit/express`, `@rakun-kit/bun`) and the manager client.

## Main Entry

Durable events, schedules and workers are opt-in through `eventSystem.enabled`.
See [execution and adapter integration](docs/execution.md) for bounded ticks,
protected scheduler endpoints, host lifecycle and shared health monitoring.

Typical imports:

```ts
import { ContentType, f, rakunBootstrap, ensureRakunInitialized } from '@rakun-kit/core'
```

The main entrypoint exports:

- Bootstrap: `rakunBootstrap`, `ensureRakunBootstrap`, `ensureRakunInitialized`, `getRakunBootstrapOptions`.
- Context: `createRequestContext`, `getSessionCookie`, `setSessionCookie`.
- Operations: manager/web contracts and definitions.
- Media: `createMediaService`, `getMediaService`, adapters, and types.
- Mail: `createMailService`, `sendMail`, typed template registries, adapters, and types.
- Permissions, translations, errors, contracts, and public types.
- Basic internal content types: `Language`, `ManagerUser`, `Seo`.

Relevant subpaths:

- `@rakun-kit/core/manager`: manager operation metadata and types.
- `@rakun-kit/core/contracts`: shared manager/web payload schemas.
- `@rakun-kit/core/client`: client-facing types and utilities.
- `@rakun-kit/core/logger`: logger.
- `@rakun-kit/core/errors`: application errors.
- `@rakun-kit/core/types`: types derived from content types.

## Bootstrap

`rakunBootstrap(options)` registers global configuration and content types:

```ts
rakunBootstrap({
  literals,
  contentTypes: [Page, Post],
  routes,
  apiOperations,
  mongo: {
    MONGO_URI: process.env.MONGO_URI!,
    ENVIRONMENT: process.env.NODE_ENV === 'test' ? 'test' : 'production',
  },
  media,
  logger: {
    level: 'info',
    prettify: true,
  },
  syncRoutes: true,
})
```

Options:

- `literals`: text/translation catalog.
- `contentTypes`: application content types.
- `internalContentTypes`: optional overrides for Rakun internal content types, currently `Page`.
- `routes`: configured routes used to resolve pages.
- `apiOperations`: custom API operations added to the Rakun operation registry.
- `mongo`: MongoDB connection. Required before serving Rakun requests.
- `media`: media adapter/configuration. Optional.
- `mail`: outbound mail adapter and default sender configuration. Optional.
- `collaboration`: storage adapter for unsaved Yjs content working documents.
  Optional; defaults to process memory.
- `eventSystem`: shared domain events, subscriptions and typed tasks. By default,
  reactions run sequentially before the call returns, without rollback or recovery.
  Set `enabled: true` for durable events/jobs and transactional writes, requiring
  a transactional MongoDB deployment. See the
  [events manual](docs/events.md) for registration, emission, workers and retries.
  Durable scheduling adds one-off dates, cron, IANA timezones, execution windows and
  integrated publication, withdrawal and idempotent backup tasks. See the
  [scheduling manual](docs/schedules.md) for configuration and save confirmation.
  Editor withdrawals move the whole document/variant to draft. The manager calendar
  shows only schedule definitions; Debug → Events lists domain-event metadata and
  task executions through `manager.events.list` and `manager.jobs.list`.
  Built-in content, route, notification and media flows use shared
  [domain commands](docs/commands.md) and subscribers in both modes. Durable mode
  prepares routes transactionally and persists independent reactions for the worker.
- `accountRecovery`: password-reset URL builder, expiry, and optional custom
  mail template. Requires `mail`; core provides the default template.
- `login`: manager password-login toggle and external login adapters.
- `logger`: logger configuration. If omitted, an `info` logger with `prettify` is created.
- `syncRoutes`: syncs configured routes during initialization. Enabled by default.

## Runtime Platform

`rakunBootstrap` accepts an optional resolved `platform`. Without one, Rakun
detects Bun through `process.versions.bun` and otherwise uses Node.js defaults.
Runtime, framework, and deployment are separate values, and every capability
can be overridden without configuring the rest:

```ts
import { createPlatform, pollingRealtime, sharpImage } from '@rakun-kit/core'

rakunBootstrap({
  ...options,
  platform: createPlatform({
    deployment: 'serverless',
    image: sharpImage(),
    realtime: pollingRealtime({ intervalMs: 5_000 }),
  }),
})
```

The default image processor is native `Bun.Image` when available and `sharp`
otherwise. Node.js image optimization therefore requires the optional `sharp`
peer. Bun also falls back to it when an OS-dependent codec cannot handle the
requested format. Custom `ImageProcessor` implementations provide
`metadata`, `transform`, and `placeholder`; the latter returns an inline
`{ dataUrl, mime }` LQIP. Bun uses native `Bun.Image.placeholder()`, while
Sharp produces the placeholder through its normal reduced transform and serves
as the fallback when the Bun method is unavailable. The
platform resolves crypto, filesystem, compression,
workers, and realtime capabilities. Polling is the safe realtime default when
the host cannot keep persistent connections open. The Next and Express
adapters automatically serve configured SSE streams.
Calling `sseRealtime()` uses the API-relative `/realtime` endpoint; pass an
explicit `endpoint` only when the public route differs.

The manager bootstrap exposes only the safe transport metadata from this
provider. Manager mutations publish invalidation topics for collaborative
documents, locale variants, versions, comments, and notifications. Event
transports therefore refresh matching queries on demand; polling keeps the
same behavior through its configured interval.

Server adapters share `parseRealtimeTopics`, `isRealtimeEndpointRequest`,
`createRealtimeSseStream`, and `authorizeRealtimeSubscription` from core. A
custom HTTP framework can use these primitives without importing either the
Next or Express adapter.

The built-in SSE provider uses an in-process topic broker. For multiple server
processes or replicas, provide a `RealtimeProvider` backed by a shared broker
while keeping the same transport metadata and subscription contract.

## Collaborative content documents

Every saved content document and draft has an independent Yjs working document
keyed by its content type and `_id`. Editor updates synchronize through the
authenticated `manager.contentCollaboration.sync` operation without changing
the MongoDB content snapshot or triggering revalidation. Save calls
`manager.contentCollaboration.save`, which materializes and validates the
server-side CRDT state before using the normal update and revalidation flow.
Draft promotion remains separate and promotes only a saved draft snapshot.
`manager.contentCollaboration.discard` restores the room from that persisted
snapshot, publishes the reset to connected editors, and marks the restored Yjs
state as saved without creating a new content revision. Shared templates expose
the equivalent `manager.templateCollaboration.discard` operation.

The default adapter keeps working documents in process memory. Configure a
shared, durable implementation for replicated or restart-durable deployments:

```ts
rakunBootstrap({
  // ...
  collaboration: {
    adapter: {
      load: async (roomId) => loadRoom(roomId),
      save: async (roomId, state) => saveRoom(roomId, state),
      loadPresence: async (roomId) => loadRoomPresence(roomId),
      savePresence: async (roomId, presence) => saveRoomPresence(roomId, presence),
      delete: async (roomId) => deleteRoom(roomId),
      dispose: () => closeRoomStore(),
    },
  },
})
```

Core releases a hydrated `Y.Doc` after five minutes without access and reloads
it from the adapter on demand. Set `collaboration.roomIdleTimeoutMs` to tune
that memory cache, or `0` to disable idle eviction. This does not delete adapter
state or unsaved changes. Optional synchronous `adapter.dispose()` runs when
the collaboration service is replaced or core shuts down.

`state.update` and `state.savedStateVector` are opaque `Uint8Array` values.
Store them outside the public content record. The built-in manager applies this
to saved content edit screens and to each content type's shared Template.
Templates use their own `template:<contentType>` room rather than an individual
document room. Settings, route-layout overrides, and other administrative forms
remain local. Translation changes join the working document and are persisted
only by Save.

The sync response also includes ephemeral viewers keyed by browser-tab client
id, including the focused field. Presence expires automatically and is not
part of `state.update`, `state.savedStateVector`, or the persistent event log.
With SSE, the authenticated subscription owns the tab presence: server
heartbeats renew it and closing the last stream for that tab removes it, so the
manager does not send a periodic collaboration sync request just to stay
visible. Polling refreshes presence through its normal sync cycle.
`loadPresence` and `savePresence` are optional; implement both in replicated
deployments that need presence shared across processes.

`@rakun-kit/manager-react` additionally stores these Yjs rooms per user in
IndexedDB, allowing cached content and Template fields to remain editable during
temporary connection loss. Reconnection exchanges the local updates with core;
only an online Save commits them to the public content snapshot.

## External manager login

Configure external login methods in `rakunBootstrap`. The callback URL is the
manager's public `/login/callback` route.

```ts
import {
  createGitHubLoginAdapter,
  createGoogleLoginAdapter,
  createMicrosoftLoginAdapter,
  rakunBootstrap,
} from '@rakun-kit/core'

const callbackUrl = 'https://cms.example.com/backend/login/callback'

rakunBootstrap({
  // ...
  login: {
    password: true,
    adapters: [
      createGitHubLoginAdapter({
        clientId: process.env.GITHUB_CLIENT_ID!,
        clientSecret: process.env.GITHUB_CLIENT_SECRET!,
        redirectUri: callbackUrl,
      }),
      createGoogleLoginAdapter({
        clientId: process.env.GOOGLE_CLIENT_ID!,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
        redirectUri: callbackUrl,
      }),
      createMicrosoftLoginAdapter({
        clientId: process.env.MICROSOFT_CLIENT_ID!,
        clientSecret: process.env.MICROSOFT_CLIENT_SECRET!,
        redirectUri: callbackUrl,
        tenant: 'common',
      }),
    ],
  },
})
```

Register the exact callback URL in each provider console. External identities
must return a verified email matching an
existing manager user. Rakun does not create manager accounts automatically.
The flow uses an HttpOnly state cookie and PKCE and preserves the existing MFA
step. Set `password: false` only when at least one adapter is configured.
Custom providers can be implemented with `defineLoginAdapter`.

### Persistent password-login IP blocking

Password login enables persistent fail2ban-style IP blocking by default. Five
failed attempts block the IP indefinitely; a successful login before reaching
the limit clears its failed-attempt counter. Configure or disable it through
`login.fail2ban`:

```ts
rakunBootstrap({
  // ...
  login: {
    password: true,
    fail2ban: {
      maxAttempts: 5,
      // Optional when the deployment uses a custom trusted proxy:
      // resolveIp: (ctx) => ctx.req?.headers?.['your-trusted-ip-header'] as string,
    },
  },
})
```

Users with the `auth.ipBlocks.manage` permission can inspect and remove blocks
under Manager Settings → Security. Admin roles receive this built-in permission
automatically. A block can also be removed directly from MongoDB by deleting
the matching document from the `LoginIpBlock` collection. Set `fail2ban: false`
to disable this behavior. External login adapters are not affected.

## Account recovery and MFA recovery

Password recovery is enabled when both `mail` and `accountRecovery` are
configured. The reset URL must point to the manager's public
`/reset-password` screen and preserve the token as the `token` query parameter:

```ts
import { rakunBootstrap } from '@rakun-kit/core'
import { createResendMailServiceConfig } from '@rakun-kit/resend'

rakunBootstrap({
  // ...
  mail: createResendMailServiceConfig({
    apiKey: process.env.RESEND_API_KEY!,
    defaultFrom: process.env.RAKUN_MAIL_FROM!,
  }),
  accountRecovery: {
    passwordReset: {
      expiresInMs: 60 * 60 * 1000,
      createUrl: (token) =>
        `https://cms.example.com/backend/reset-password?token=${encodeURIComponent(token)}`,
    },
  },
})
```

Core uses its branded HTML and plain-text password-reset template by default.
Pass `accountRecovery.passwordReset.template` only when the application needs
to replace it with custom branding or copy.

Reset tokens are random, stored only as SHA-256 hashes, expire, and are consumed
once. A successful reset closes every existing session but never disables MFA.
The request endpoint always returns the same result for known and unknown email
addresses.

Enabling TOTP or the first WebAuthn device returns one-time recovery codes to
the manager UI. Only their hashes are persisted, each code is consumed after
one login, and users can replace the entire set from their account after
confirming their current password. MFA state cannot be disabled through generic
manager content operations. If a user loses all MFA methods and recovery codes,
recovery must be handled by an authorized person through a channel outside the
CMS.

Content types can define lifecycle `hooks` and opt into manager-selected
`dynamicData` sources.

Routes can define fixed layout module slots. Rakun syncs those slots and the
manager lets users select an existing entry for each route:

```ts
rakunBootstrap({
  // ...
  routes: [
    {
      key: 'pages',
      contentType: 'Page',
      field: 'slug',
      hasPage: true,
      dynamic: false,
      defaultBasePath: '',
      layout: [
        { key: 'header', contentType: 'Header' },
        { type: 'content' },
        { key: 'footer', contentType: 'Footer' },
      ],
    },
  ],
})
```

The web page response includes an ordered `layout` array containing module slots
plus the content slot. This is the only module collection in the response:
content modules live in the `modules` property of the `content` layout item and
are not duplicated at the top level.

The response `info` object contains the page's normal resolved fields plus
route context such as `locale` and `variantGroupId`. Translated website literals
live in the separate top-level `literals` property. Composition-only fields
(`_iterator`, `_seo`, and the legacy `_iteratorUnlinked` marker) are removed
recursively from the page and all populated relations before `info` is sent.

## Module picker

Content types used as iterator modules can customize their card in the manager's
add-module dialog. `modulePicker.preview` accepts an image URL available to the
manager browser; relative URLs are also supported:

```ts
const Hero = new ContentType({
  name: 'Hero',
  modulePicker: {
    title: 'Hero section',
    description: 'Large introduction with heading, copy, and CTA.',
    category: 'Marketing',
    preview: '/images/modules/hero.webp',
    keywords: ['banner', 'cover'],
  },
  fields: {
    title: f.string().help('content.heroTitleHelp').required(),
  },
})
```

When `preview` is omitted or cannot be loaded, the picker displays a neutral
placeholder so module cards keep a consistent height.

Modules are identified by their title, description, and preview, without icons.
`modulePicker.icon` is no longer supported; remove it from existing definitions.
`menu.icon` remains available for content-type navigation in the manager.

Use field `.help(text)` for longer, optional guidance. The manager places a help
icon beside that field and opens the text on demand, including inside iterator
and blocks modules. `text` may be direct copy or a manager translation key
supplied by the application locale packs. Use `.description(...)` instead for
short guidance that should remain visible below the field label.

`ensureRakunInitialized()` prepares logger, MongoDB, media, and route syncing. It uses a singleton promise to avoid concurrent initialization; if initialization fails, the promise and any partially opened MongoDB client are cleared so the next call can retry. Await `shutdownRakun()` when the host stops to close all MongoDB clients, release hydrated collaboration documents, and clear transient authentication state.

`ensureRakunBootstrap(options)` only calls `rakunBootstrap` if the runtime has not been bootstrapped yet.

English is built into `@rakun-kit/manager-react`. Install only the extra
manager UI locales an application needs:

```sh
bun add @rakun-kit/manager-locales
# or: npm install @rakun-kit/manager-locales
```

Import the required language subpath and register it with `managerLanguages`;
the public `manager.uiLocales` operation returns configured packs to the
manager client. Its safe runtime configuration also includes the public SEO
`siteUrl` and the configured home-page variant group, when available, so the
manager can expose its Visit site action and classify SEO fallbacks correctly:

```ts
import { esManagerLocalePack } from '@rakun-kit/manager-locales/es'

rakunBootstrap({
  // ...
  managerLanguages: [esManagerLocalePack],
})
```

`managerLanguages` may also extend locales with arbitrary project keys. This is
useful for translatable content-type titles and categories without adding host
keys to the manager's static `ManagerMessageKey` union:

```ts
import { extendManagerLanguagePack } from '@rakun-kit/core/contracts'
import { esManagerLocalePack } from '@rakun-kit/manager-locales/es'

rakunBootstrap({
  // ...
  managerLanguages: [
    {
      code: 'en',
      name: 'English',
      messages: {
        'field.title': 'Title',
        'layoutModule.header': 'Header',
        'project.contentTypes.article.menu': 'Articles',
      },
    },
    extendManagerLanguagePack(esManagerLocalePack, {
      'field.title': 'Título',
      'layoutModule.header': 'Cabecera',
      'project.contentTypes.article.menu': 'Artículos',
    }),
  ],
})
```

Content-type field labels automatically use `field.<fieldName>` from these
project messages. Missing translations fall back to a built-in manager label
when available and otherwise to the humanized field name.

Route layout module labels use `layoutModule.<layoutKey>`, so a slot configured
with `key: 'header'` resolves `layoutModule.header`.

## Plugins

Trusted server plugins contribute to the same bootstrap registry without coupling
core to React:

```ts
import { defineRakunPlugin, rakunBootstrap } from '@rakun-kit/core'

export const analyticsPlugin = defineRakunPlugin({
  id: '@acme/rakun-analytics',
  contentTypes: [AnalyticsEvent],
  routes: analyticsRoutes,
  apiOperations: analyticsOperations,
  permissions: ['plugin.analytics.view'],
  literals: {},
  initialize: async ({ db }) => {
    // Services and migrations are ready here. Keep initialization idempotent.
  },
})

rakunBootstrap({
  plugins: [analyticsPlugin],
  contentTypes: [],
  literals: {},
  mongo,
})
```

Plugin ids and contributed content types, routes, operations, literals, and
custom field editor ids must be unique. Rakun reports both owners on conflicts.
Visual manager and web facets are registered separately in their browser
runtimes.

Custom field factories can use `createPluginField`. Their serializable
`meta.editor` must match a field declaration in the server plugin and a React
editor registered by its manager facet. Each field also declares capabilities
that shared systems consume instead of branching on its built-in type:

```ts
const externalLink = createPluginField({
  meta: {
    type: 'Link',
    ui: 'Link',
    editor: '@acme/external-link',
    capabilities: {
      valueKind: 'object',
      dynamic: {
        properties: { title: 'string', href: 'string' },
        mapProperties: true,
      },
    },
  },
  schemas: sameSchemas(() => ExternalLinkSchema),
  runtime: {
    populate: (value, { populateLink }) => populateLink(value),
  },
})
```

`valueKind` controls Dynamic Data compatibility. `dynamic.properties` exposes
nested source paths, `mapProperties` makes those paths independent mapping
targets, `relation` enables content-type traversal, and `collection` describes
`homogeneous` or `heterogeneous` per-item mapping. Capabilities are encoded for
the manager. `runtime.populate` remains server-only and receives the database,
recursive `populate`, and built-in `populateLink` helpers. The web pipeline
exports this generic phase as `populateFields`; `populateLinks` remains a
deprecated compatibility alias.

## Content Types

A `ContentType` defines a logical collection:

```ts
const Post = new ContentType({
  name: 'Post',
  menu: {
    title: 'Posts',
    icon: 'newspaper',
    category: 'Content',
  },
  fields: {
    title: f.string(),
    slug: f.string().type('Slug'),
    body: f.string().type('RichText').optional(),
    published: f.boolean().optional(),
  },
  uniques: [['slug']],
  listFields: ['title', 'slug', 'published'],
})
```

Page-like content types can define ordered page modules with `iterator` outside
`fields`. Rakun persists this generated field as `_iterator`:

```ts
import { StructuredData } from '@rakun-kit/core/internal-content-types'

const Page = new ContentType({
  name: 'Page',
  fields: {
    title: f.string(),
    slug: f.string().type('Slug'),
  },
  iterator: [
    { contentType: PageSection, type: 'new' },
    { contentType: Hero, type: 'new' },
    { contentType: LayoutWithInfo, type: 'new' },
    { contentType: Newsletter, type: 'new' },
    { contentType: StructuredData, type: 'new' },
  ],
})
```

`StructuredData` is a built-in iterator module for JSON-LD. It provides typed
Product, Article, Organization, WebSite, and BreadcrumbList forms plus a Custom
JSON form. Add it to a shared Template and map its fields from the current
document to reuse one schema across every page of the content type. The official
React and Next renderers handle this module natively, so applications do not
create a matching component file.

`iterator` always belongs to the individual document and is edited in the
manager's Content tab. When the content type has a configured `hasPage: true`
route, Rakun automatically enables a separate shared Template tab with the
same module picker as Content. Templates contain ordinary modules only. Content
shows the shared modules as locked, collapsed cards, with page modules editable
before, between, and after them. Shared entries have stable `uid` values; each
page module can use `templateBefore` to anchor itself before a shared entry.
Drag any card, including a locked shared module, to reorder this page; the
shared module order is persisted in the page's optional `_templateOrder` array.
One Add module button appends new page modules. Missing or removed anchors
place the module after the template. Route layout
modules such as header and footer still wrap the assembled result.

Existing Content slots need a data migration before deploying this change. Run
`MONGO_URI=... bun run migrate:template-content -- --db <database>` in this
repository for a dry-run, then add `--write`. Originals are backed up in
`_rakunTemplateContentBackup`. Documents, draft/locale variants, trash, and
historical snapshots are migrated; nested containers become page-owned to
preserve their layout; declare their supported child modules in `f.blocks(...)`.
See `docs/index.md` for the maintenance and cache-reset
steps.

Iterator and template modules can also be made conditional from the manager. A
condition is stored on the module entry and evaluated against the current
document:

```ts
{
  name: "Credits",
  value: { /* module relation */ },
  visibleWhen: {
    field: "credits",
    operator: "notEmpty",
  },
}
```

Supported operators are `notEmpty` and `empty`. Conditional modules remain in
their stored Content or Template composition but are omitted from web and
preview output when their condition does not match.

Main properties:

- `name`: stable type name. Also used as `_type`.
- `fields`: field map.
- `iterator`: page module entries. Generates the reserved `_iterator` field.
- `menu`: manager metadata.
- `uniques`: unique field groups.
- `listFields`: preferred fields in lists and relations.
- `hideFromManager()`: hides the content type from manager content type lists.
- `apiOnly()`: applies `.apiOnly()` to every field in the content type.
- `managerOnly()`: applies `.managerOnly()` to every field in the content type.
- Saved manager documents support comments and user mentions by default.
- `withHooks()`: attaches lifecycle hooks such as `beforeInsert`, `beforeUpdate`, and `onGet`.
- Dynamic data bindings are available on manager-visible fields by default; use
  field-level `.noDynamic()` to opt out.
- A string field can initialize a new document's SEO dynamic data with
  `.seo('title')`, `.seo('description')`, or another string field from Rakun's
  built-in SEO model. This does not change existing documents.

When a content type has a configured route with `hasPage: true`, Rakun adds an
optional reserved `_seo` relation automatically. If that content type has an
`iterator`, Rakun also enables its shared Template editor automatically.

Hooks run around DB mutations and public output resolution:

```ts
const User = new ContentType({
  name: 'User',
  fields: {
    email: f.string().type('Email').required(),
    password: f.string().type('Password').required().managerOnly(),
  },
}).withHooks({
  beforeInsert: ({ data }) => ({
    ...data,
    password: hashPassword(String(data.password)),
  }),
  onGet: ({ data }) => ({
    ...data,
    displayName: String(data.email).split('@')[0],
  }),
})
```

Dynamic data turns a content type into a reusable layout. The manager can bind
manager-visible fields to another content item field, or to a generated `href`
when a source content type has a page route. Fields are dynamic by default; call
`.noDynamic()` on fields that should not accept bindings or be exported as
source paths. Source content types are hidden by default; set
`dynamicDataSource: true` on content types that should appear in the manager
source selector. Field bindings can also select `Current document` to read values
from the document being edited without marking its content type as a source.

Source field selectors are type-aware. A string target only offers string-like
source paths, number targets only offer numbers, and boolean targets only offer
booleans. Object-like source fields are traversed so nested leaf fields can be
selected, while reserved SEO metadata is omitted from dynamic data mappings.
The generated `href` source is only shown for content types that have a
configured route with `hasPage: true`.

In list mappings, a target `f.link()` is exposed as two independent target
paths, `<field>.title` and `<field>.href`. Mapping those paths reconstructs the
target link object instead of assigning a URL string to the complete field.

Homogeneous `f.array(f.link())` and `f.array(f.relation(...))` targets can keep
using a direct array field binding or switch to per-item list mapping.
`f.relation(...).multiple()` is the same relation-array model and has the same
mapping support. Link arrays expose `title` and `href` for every item; relation
arrays expose the related content type's fields. Their resolved items stay flat,
whereas heterogeneous `f.blocks(...)` items keep their `{ name, value }`
wrapper.

For example, a routeable category can pre-link its SEO title when a new category
is created:

```ts
const Category = new ContentType({
  name: 'Category',
  fields: {
    title: f.string().required().seo('title'),
  },
})
```

The manager stores this as a normal editable dynamic data binding from
`seo.title` to `Current document · title`.

```ts
const Project = new ContentType({
  name: 'Project',
  dynamicDataSource: true,
  fields: {
    title: f.string().required(),
    slug: f.string().type('Slug').required(),
  },
})

const Carousel = new ContentType({
  name: 'Carousel',
  fields: {
    title: f.string().required(),
    internalNote: f.string().noDynamic(),
    items: f.blocks([
      {
        name: 'CarouselItem',
        field: f.relation(CarouselItem, 'new'),
      },
    ]),
  },
})
```

List bindings append dynamic items to manually stored items instead of replacing
the list. If the same stable item id appears in both sources, the dynamically
resolved item wins and the duplicate manual copy is skipped.

A list inside a nested module can also use a compatible relation or blocks array
from the current document. The manager exposes these sources as
`Current document · <field>`, infers the content type of each array item, and
lets each item be mapped with the same field mapping UI used for collections.
These bindings store a `currentDocument` source alongside the inferred item
content type:

```ts
const headerBindings = {
  lists: {
    categories: {
      contentType: LinkItem.name,
      source: {
        kind: 'currentDocument',
        contentType: Project.name,
        path: 'categories',
        itemName: 'Category',
      },
      itemName: 'Category',
      map: {
        title: { contentType: LinkItem.name, path: 'title' },
        href: { contentType: LinkItem.name, path: 'href' },
      },
    },
  },
}
```

List query conditions can compare a source field with a value from the current
context. At the top level this is the current document; inside a nested list it
is the parent source item and the manager labels it `Current item`. Programmatic
bindings use `{ $current: "path.to.field" }`. For example, a category can query
only the projects whose related category has the same slug:

```ts
query: {
  filter: {
    "category.slug": { $current: "slug" },
  },
  options: { limit: 10 },
}
```

Nested conditions can still read the root document by selecting `Current
document`, which stores `{ $document: "path.to.field" }`. Current-item and
current-document paths are checked against their respective content type's
dynamic field rules before the query runs. `_id` is also available for relation
queries.

List mappings can be nested recursively when a mapped target field is itself a
`blocks` list, link array, or relation array. Use `kind: "list"` for that map
entry and configure its source, query, item type, and field map exactly like a
top-level list binding. Inside the nested query, `$current` refers to the source
item being mapped by the parent list:

```ts
map: {
  title: { contentType: Category.name, path: "title" },
  images: {
    kind: "list",
    contentType: Project.name,
    itemName: "CategoriesGalleryItemImage",
    query: {
      filter: { "category._id": { $current: "_id" } },
      options: { limit: 10, sort: { title: "asc" } },
    },
    map: {
      title: { contentType: Project.name, path: "title" },
      href: { contentType: Project.name, virtual: "href" },
      image: { contentType: Project.name, path: "image" },
    },
  },
}
```

The manager exposes this as the `Nested list` mapping mode. Nested mappings
apply the same source opt-in, field compatibility, query validation, and
`.noDynamic()` rules at every level.

A list mapping can also collect an array through a reverse relation without
persisting that relation on the source document. For example, a category gallery
can create one item per `Category` and collect the images of its related
`Project` documents:

```ts
const Category = new ContentType({
  name: 'Category',
  dynamicDataSource: true,
  fields: {
    title: f.string().required(),
  },
})

const Project = new ContentType({
  name: 'Project',
  dynamicDataSource: true,
  fields: {
    category: f.relation(Category, 'existing').required(),
    images: f.file().type('Image').multiple().required(),
  },
})

const galleryBindings = {
  lists: {
    items: {
      contentType: Category.name,
      itemName: 'CategoriesGalleryItem',
      map: {
        title: { contentType: Category.name, path: 'title' },
        images: {
          kind: 'relatedCollection',
          contentType: Project.name,
          relation: 'category',
          path: 'images',
          limit: 10,
        },
      },
    },
  },
}
```

The related collection query matches `Project.category._id` against the current
category, preserves project and image order, and flattens the selected array by
one level. Its numeric limit applies to related projects and is capped at 100.

Schema and validation methods:

- `getInputSchema()`: write schema. Includes `_type`, `owner`, `createdBy`, and `updatedBy`.
- `getSchema()`: persisted schema.
- `getPopulatedSchema()`: output with populated relations and `_id`.
- `getOutputSchema()`: public API output.
- `getOutputSchemaWithoutIterators()`: output variant without iterator fields.
- `validate`, `partialValidate`, `validateOutput`: Zod helpers.

The registry lives in `lib/Registry`:

- `registerContentType`, `registerInternalContentType`.
- `getContentTypes`, `getExternalContentTypes`, `getInternalContentTypes`.
- `getContentTypesForManager`: returns serializable content types without Zod schemas and without content types marked with `hideFromManager()`.
- `getContentTypeByName`.

## Fields

Use the concise `f` namespace for field factories. `Fields` remains exported as
a backward-compatible alias and references the same object.

Main factories:

```ts
f.string()
f.title()
f.number()
f.boolean()
f.date()
f.select(['draft', 'published'])
f.relation(Post)
f.contentReference('Post')
f.selfRelation()
f.blocks([{ name: 'title', field: f.string() }])
f.array(f.string())
f.link()
f.menu()
f.file()
f.breadcrums()
```

Common modifiers:

- Fields are required by default. Use `.optional()` when a value may be omitted.
- `.required()` explicitly marks a field as required. It remains available for
  clarity and backward compatibility.
- `.translatable()`: stores values per language with shape `{ _tag: "Translatable", ... }`.
- `.apiOnly()`: available for API/persistence, hidden from manager.
- `.managerOnly()`: visible to manager, excluded from API output.

Notable fields:

- `StringField`: UI `Text`, `Textarea`, `RichText`, `Email`, `Slug`, `Password`, `Id`, `Url`; supports `.min()` and `.max()`.
- `TitleField`: `f.title()` stores `{ text, headingLevel }` with heading levels `h1` through `h6`. Use `f.title('h1')` for a different default from `h2`. Chain `.min(5).max(80)` to limit the trimmed text length; the manager shows the count and limits. Render it in React using `<Title {...title} />` from `@rakun-kit/react`.
- `NumberField`: supports `.min()` and `.max()`.
- `DateField`: supports `.type("Date")`, `.type("DateTime")` and
  `.type("Time")`. Date and datetime writes accept JavaScript `Date` values or
  their ISO datetime JSON representation and normalize them to `Date`; time
  values remain ISO time strings.
- `RelationField`: relation to another `ContentType`; accepts existing references or inline creation. `f.relation(Post, "existing")` restricts to existing records; `"new"` restricts to new records. `.multiple()` returns a homogeneous array of relations.
- `ContentReferenceField`: reference by content type name.
- `LinkField`: the manager stores a direct `{ href, title }` value or an
  internal `{ routeId, contentTypeId, title }` reference. Titled links resolve
  to `{ href, title }` in web output, with internal `href` values localized by
  route. New input and web output always use an object shape. Persisted legacy
  direct URL strings remain readable and receive an empty `title` when loaded
  by the manager or normalized for web output.
- `MenuField`: `f.menu()` stores an ordered navigation tree. Every node is an
  internal or direct link plus `children`, for example
  `{ title, href, children: [...] }`. Internal references use `routeId` and
  `contentTypeId` while persisted and resolve recursively to localized `href`
  values in web output. The manager supports drag-and-drop ordering and
  unlimited nested levels.
- `BreadcrumsField`: `f.breadcrums()` is a computed, API-only field for page
  modules. In web and preview output it returns the localized route hierarchy as
  `{ label, href }[]`, ordered from the highest ancestor to the current page. It
  returns `null` when the content is resolved outside a routable page and is
  never accepted as input, persisted, or rendered in the manager.
- `FileField`: integrates media and optimization options.
- `f.blocks(...)`: heterogeneous ordered list. Each item stores a `name` and a `value`, and the value can match one of the named field shapes. Use it for block-like content where different item types can appear in the same list.
- `f.array(...)`: homogeneous ordered list. Every item uses the same field shape. Chain `.min(count)` and `.max(count)` to validate its item count. The same limits are available after `.multiple()` on relation, file, select, and content-reference fields, for example `f.file().multiple().min(1).max(4)`.
- `IteratorField`: repeatable structure based on content type entries.

## Derived Types

`@rakun-kit/core/types` and `lib/types` derive types from `ContentType`:

- `DataInput<T>`: accepted shape for create/update.
- `DBOutput<T>`: persisted shape with metadata (`_id`, `_type`, timestamps, authorship).
- `DataPopulated<T>`: shape with populated relations.
- `DataFront<T>`: public output without `apiOnly` fields.
- `Filter<T>`, `Query<T>`, `ListInput<T>`, `GetAllInput<T>`: typed filters and list inputs.
- `MaybeTranslatableValue<T>`, `TranslatableValue<T>`.

## ORM and Mongo

`core/src/orm` implements `DBService` on top of MongoDB:

```ts
const db = await getMongoService()

const post = await db.create(Post, {
  _type: 'Post',
  title: 'Hello',
  slug: 'hello',
})
```

Operations:

- `get(contentType, id, fields?)`
- `list(contentType, query)`
- `create(contentType, data)`
- `update(contentType, id, data)`
- `updateMany(contentType, filter, data)`
- `delete(contentType, filter)`
- `find(contentType, filter, fields?)`
- `clear(contentType)`
- `findDependencies(contentType, id)`
- `upsert(contentType, filter, data)`
- `getAll(contentType, query?)`

### Transactions

Use the portable `DBService.transaction` contract to commit ORM operations as a
unit. Only operations performed through the callback's `DBTransaction` handle
participate:

```ts
const postId = await db.transaction(async (tx) => {
  const post = await tx.create(Post, {
    _type: 'Post',
    title: 'Hello',
    slug: 'hello',
  })
  await tx.update(Post, post._id, { title: 'Ready to publish' })
  return post._id
})
```

The result is returned after commit. If the callback or an ORM operation fails,
all participating writes roll back, including version snapshots and pruning.
Catching a failed ORM operation inside the callback does not make the transaction
committable. Reads through `tx` see its uncommitted writes. Separate transactions
can execute concurrently; operations within one transaction must be awaited
sequentially, including operations performed by hooks.

`DBTransaction` exposes CRUD, queries, dependency lookup and `versions`. It omits
`rawDB`, backups, migrations and nested `transaction`. The handle expires when its
callback finishes, including on a driver retry. Using the root `db` from inside
its transaction callback is rejected: pass `tx` to helpers instead. Content hooks
receive that same scoped service as `context.db`; their raw database access is
unavailable in this scope.

The Mongo implementation uses the driver's transaction retries with snapshot
reads, primary routing and majority commit acknowledgement. The callback and its
hooks can run more than once. Keep them limited to participating database work;
send mail, perform HTTP requests, publish realtime signals and perform other
external effects after `transaction()` resolves. Other services such as
`recordEvent()` are not automatically enlisted in the ORM transaction. Transaction
coordination itself does not emit a business audit event; existing API tracing
continues to record operation outcomes outside the transaction.

MongoDB transactions require a replica set or sharded cluster. A standalone
deployment rejects `transaction()` with `DbErrorTransaction`, code `unsupported`,
before executing the callback. Ordinary ORM operations remain available on a
standalone deployment. The error class and the `DBTransaction` and
`DBTransactionErrorCode` types are exported from `@rakun-kit/core`; no Mongo
session type is part of the portable API. Misuse errors distinguish closed
handles, nesting, parallel or unawaited operations, and unsupported operations.

For integration tests, point `RAKUN_TEST_MONGO_URI` at a disposable replica set and
run `bun run --filter @rakun-kit/core test`. The test suites replace the URI's
database with dedicated `cms_test*` names. Transaction integration tests are
skipped without this variable; lifecycle unit tests always run. The tests do not
configure or convert an existing MongoDB server.

Connection:

- `createMongoConnection(config)`: stores config.
- `createMongoService(config)`: connects and creates handlers.
- `getMongoService()`: returns the singleton or creates it from config.
- `closeMongoService()`: closes the connection and clears the singleton.
- `shutdownRakun()`: releases all core runtime resources for graceful host
  shutdown or restart.

`MongoConfig`:

```ts
type MongoConfig = {
  MONGO_URI: string
  ENVIRONMENT?: 'local' | 'development' | 'test' | 'production'
  clientOptions?: MongoClientOptions
}
```

`clientOptions` is forwarded to the official MongoDB driver. Rakun defaults
`maxIdleTimeMS` to 60 seconds, releasing unused pooled sockets; an explicit
value overrides the default. The topology-monitoring connection stays active
until `closeDatabase()`, `closeMongoService()`, or `shutdownRakun()` runs. In

In environments other than `test`, the connection creates indexes defined by `createIndexes`.

## API Operations

`api/operations` defines typed contracts and handlers for endpoints:

- Manager: CRUD, auth, MFA, media, literals, settings.
- Manager comments and mentions: `manager.comments.list`,
  `manager.comments.create`, `manager.comments.toggleReaction`,
  `manager.comments.markRead`, `manager.comments.unreadCount`,
  `manager.users.mentions`,
  `manager.notifications.list`, and `manager.notifications.markRead`.
- Web: page resolution, static paths, sitemap, robots, `llms.txt`, and preview.

`web.staticPaths` returns `{ path, ttl }` only for route-map entries backed by
page routes configured with `dynamic: false`. Adapters can use this operation
for static generation without querying Rakun's database directly. Monolithic
server adapters can instead call `getRakunWebStaticPaths`, `getRakunWebPage`,
and `getRakunWebPreviewPage` after bootstrapping and initializing core.

`web.llms` returns the optional site-level `llms.txt` document configured in
Manager Settings. Rakun renders a curated Markdown title, summary, guidance,
sections, and links; it does not dump the sitemap automatically. Internal links
are resolved for the requested language and become absolute when SEO `siteUrl`
is configured. Links without a public route are omitted without hiding their
section heading. Optional sections retain their titles beneath the conventional
`## Optional` heading. The llms title and summary fall back to SEO `siteName` and the
default SEO description. The result is `null` while publishing is disabled or
there is no usable title. Server adapters can call `getRakunWebLlmsTxt`
directly after initialization.

`manager.localeVariants.list` includes an optional `path` on each language
assignment when that exact assigned document is published or hidden and has a
generated page route. Hidden documents use their generated identifier-based path.
Manager clients can use it for a contextual public-page link without granting
editors direct access to internal `RouteMap` records.

Routeable content with document visibility is public only when `_visibility`
is explicitly `published` or `hidden`. Missing visibility is treated as draft,
both while generating route maps and when resolving a public page, so legacy or
incomplete records fail closed even if an obsolete route-map entry remains.

Hiding a document replaces its slug route with an identifier route without
creating a redirect. The former public URL returns not found. This also applies
to the configured home page: hiding it leaves `/` and its assigned language
roots not found, while its identifier routes remain accessible.
Public page resolution enforces this rule even when an obsolete slug or home
entry remains in the route map. Regenerating routes updates those stored paths
and the manager's contextual page link.

Main helpers:

- `defineOperationContract`: declares a contract with Zod input/output, method, path, and metadata.
- `defineOperation`: combines a contract with its implementation.
- `createRakunApiClient`: creates a browser/server HTTP client for custom operations.
- `GetClient`: derives a typed client from an operation map.
- `createManagerOperationContracts`, `createWebOperationContracts`.
- `createManagerOperationDefinitions`, `createWebOperationDefinitions`.
- `createRakunOperationDefinitions`: combines manager + web.
- `createOperationManifest`: serializable metadata for clients.
- `createOperationPath`: HTTP path from operation name.
- `mergeOperationContracts`: combines maps.

`@rakun-kit/core/manager` exposes the manifest and name-based types:

```ts
import {
  managerOperationManifest,
  getManagerOperationMeta,
  type ManagerOperationInput,
  type ManagerOperationOutput,
} from '@rakun-kit/core/manager'
```

### Custom Operations

Applications can define operations in a separate object, pass that object to
bootstrap, and reuse its type on the frontend:

```ts
// server/api-operations.ts
import { defineOperation } from '@rakun-kit/core'
import { z } from 'zod'

export const apiOperations = {
  'demo.helloWorld': defineOperation<
    { text: string },
    { message: string },
    'query',
    'get',
    'public'
  >({
    access: 'public',
    kind: 'query',
    method: 'get',
    description: 'Return a hello world message with the provided text',
    input: z.object({
      text: z.string().default('world'),
    }),
    output: z.object({
      message: z.string(),
    }),
    resolve: ({ input }) => ({
      message: `Hello ${input.text}`,
    }),
  }),
}
```

```ts
// bootstrap
import { apiOperations } from './server/api-operations'

rakunBootstrap({
  // ...
  apiOperations,
})
```

Operation names define their HTTP path: `demo.helloWorld` becomes
`/demo/helloWorld`.

Rules:

- Names must not collide with built-in operations.
- Operations prefixed with `manager.` are included in manager operation routers.
- Operations prefixed with `web.` are included in web operation routers.
- Operations with any other prefix are included when using the combined operation registry.
- Use `access: "public"` for operations called from public web pages.
- Use `access: "auth"` for operations that require a manager session.

The manager route `manager.apiOperations` returns a JSON-serializable operation
catalog for manager API docs/playgrounds. Input and output Zod schemas are
converted to JSON Schema for display.

### Typed API Client

`@rakun-kit/core/web` exposes a small typed HTTP client for operation maps:

```ts
import { createRakunApiClient, type GetClient } from '@rakun-kit/core/web'
import type { apiOperations } from './server/api-operations'

type ApiClient = GetClient<typeof apiOperations>

const client: ApiClient = createRakunApiClient<typeof apiOperations>({
  baseUrl: '/api',
})

const result = await client.query('demo.helloWorld', {
  text: 'Rakun',
})

result.message
```

The client exposes:

- `query(name, input?, options?)`: only accepts operations with `kind: "query"`.
- `mutation(name, input?, options?)`: only accepts operations with `kind: "mutation"`.

The client derives input and output types from the Zod schemas in
`apiOperations`.

## Request Context and Auth

`createRequestContext(input)` normalizes headers, cookies, and response:

```ts
const ctx = await createRequestContext({
  headers: req.headers,
  cookies,
  res: {
    setHeader: res.setHeader.bind(res),
    cookie: res.cookie.bind(res),
  },
})
```

The resulting context includes:

- `req.headers`, `req.cookies`
- `res.setHeader`, `res.cookie`
- `user`: manager user or `null`
- `getUser()`: returns the user or throws `AUTH_REQUIRED`

Session cookies are managed with `getSessionCookie` and `setSessionCookie`.

## Media

Media uses a storage adapter:

```ts
createMediaService({
  adapter,
  defaultAccess: 'private',
  defaultGetExpiresInSeconds: 300,
  uploadUrl: '/api/rakun/manager/media/upload',
})
```

APIs:

- `createMediaConnection(config)`: stores config without creating the service.
- `createMediaService(config)`: creates the singleton with an adapter.
- `getMediaService()`: returns the singleton or creates it from config.
- `handleMediaBinaryUpload`: processes manager binary uploads.

Use `getMediaService().readMedia({ key, access })` for authorized server
processing, including private media. It returns `Uint8Array` bytes through the
adapter's optional `readObject` capability, independently of browser URLs. Older
adapters fall back to an absolute HTTP(S) `createPresignedGet` URL; custom adapters
with relative signed URLs must implement `readObject`.

`handleMediaBinaryUpload` accepts the original Node readable request or a Fetch
body descriptor (`{ headers, body, signal }`). It authorizes before reading and
enforces the signed size while consuming, cancelling Fetch sources or pausing
Node requests on failure. Its response is a header/status/end interface with
optional cookie support, without a writable-stream requirement.

The service supports prepare/finalize upload, URL generation, folders, and media optimization depending on adapter/configuration. Manager uploads encode original file names for transport, so Unicode names (including accents, non-Latin scripts, and emoji) are preserved without placing invalid characters in HTTP headers.

Adapters can implement `getPublicObject` to let every Rakun server adapter proxy
public media at its normal `/media/<key>` API route. This keeps browser
URLs stable even when the object store is private or only supports expiring
presigned URLs. The core handler validates the key under `public/`, forwards
byte ranges, preserves object metadata, and applies long-lived caching by
default. The storage adapter receives server-side credentials; never expose its
presigned storage URL as the public media URL.

Optimized video uploads use the `ffmpeg-static` peer dependency and produce an MP4 primary object plus MP4 and WebM entries in `sources`. Existing image-only optimize options remain compatible; use `video: { quality: 80 }` to configure video quality explicitly.

Existing images and videos can be reimported from the media manager with the selected optimization settings. The replacement uses new storage keys and updates the existing `Media` record only after every requested variant has been written, preserving its ID and content references. Preview generation stores a compact `data:image/...` string on `previewUrl` for LQIP use in `@rakun-kit/react` `Image`, instead of writing a separate preview object to storage.

The `manager.media.replace` mutation accepts a newly uploaded image and swaps it into an existing `Media` record. It preserves the media ID, name, title, alt text, folder, status, and all content references; after the database points to the new storage keys, Rakun removes the previous primary object and generated variants and revalidates directly dependent documents when route revalidation is configured.

## Persistent Event Log

Rakun keeps business/audit events separate from its technical console logger.
The event log keeps events immutable and defaults to a MongoDB collection
with indexes for time, type, category, outcome, severity, correlation and tags:

```ts
import { recordEvent, queryEvents } from '@rakun-kit/core'

await recordEvent({
  type: 'content.article.published',
  category: 'content',
  outcome: 'success',
  actor: { type: 'manager-user', id: userId },
  resource: { type: 'Article', id: articleId },
  correlationId: requestId,
  tags: ['editorial'],
  data: {
    locale: 'es',
    changedFields: 3,
  },
})

const page = await queryEvents({
  categories: ['content'],
  outcomes: ['success'],
  from: new Date('2026-01-01T00:00:00.000Z'),
  limit: 50,
})
```

`data` accepts nested JSON values. Event queries use cursor pagination and can
filter by types, categories, severities, outcomes, sources, correlation,
required tags and a date range. A custom persistence implementation can be
plugged in globally:

```ts
import type { EventLogAdapter } from '@rakun-kit/core'

const adapter: EventLogAdapter = {
  async append(event) {
    return customStore.append(event)
  },
  async query(filters) {
    return customStore.query(filters)
  },
  async deleteBefore(before) {
    return customStore.deleteBefore(before)
  },
}

rakunBootstrap({
  // ...
  eventLog: { adapter },
})
```

Plugins receive the resolved `eventLog` service in their initialization
context. Reading a shared event stream should be protected with the built-in
`system.eventLog.read` permission. The built-in `manager.logs.list` operation and the
manager Settings → Logs screen both enforce it.

Retention cleanup is available from the manager Logs screen to users with the
built-in `system.eventLog.manage` permission. It deletes events strictly older
than the selected cutoff. Custom adapters must implement `deleteBefore` to
support this action. The cleanup mutation itself is logged after deletion.

Failed API operations are persisted automatically as `api.operation.failed`
events. This includes expected 4xx application errors and unexpected 5xx
failures in the core operation wrapper and in the Express and Next.js adapters.
Events include the operation, status, method, kind, correlation ID,
and authenticated actor when available. Request payloads, application error
causes, and raw internal error messages are not persisted.

Every successful API mutation is also persisted with an operation-specific
event type such as `manager.create.succeeded` or
`manager.backups.restore.succeeded`. Successful queries are not recorded by
default, which keeps the event stream focused on state changes. Mutation
events contain operation metadata and actor/correlation context, but never
copy the input payload or result.

## Mail

Mail providers receive normalized, already-rendered messages through
`MailAdapter`, so neither `core` nor an adapter depends on React or a template
engine:

```ts
import type { MailAdapter } from '@rakun-kit/core'

const adapter: MailAdapter = {
  async send(message) {
    const result = await provider.send(message)
    return { id: result.id }
  },
}

rakunBootstrap({
  // ...
  mail: {
    adapter,
    defaultFrom: 'hello@example.com',
    defaultReplyTo: 'support@example.com',
  },
})
```

Send rendered content directly:

```ts
import { sendMail } from '@rakun-kit/core'

await sendMail({
  to: 'ada@example.com',
  subject: 'Welcome',
  html: '<p>Hello Ada</p>',
  text: 'Hello Ada',
})
```

Or create a typed application template registry:

```ts
import { createMailSender, defineMailTemplate } from '@rakun-kit/core'

const mail = createMailSender({
  templates: {
    welcome: defineMailTemplate<{ name: string }>({
      subject: ({ name }) => `Welcome, ${name}`,
      render: ({ name }) => ({
        html: `<p>Hello ${name}</p>`,
        text: `Hello ${name}`,
      }),
    }),
  },
})

await mail.send({
  template: 'welcome',
  props: { name: 'Ada' },
  to: 'ada@example.com',
})
```

The common contract supports To/CC/BCC/Reply-To, custom headers and in-memory
`Uint8Array` attachments. Sending is immediate; queues, retries and delivery
events belong to application infrastructure.

Every mail sent through a bootstrapped Rakun mail service creates append-only
`mail.send.attempted` and `mail.send.succeeded` or `mail.send.failed` events.
They share a correlation id and include only operational counts, provider,
template and duration. Recipient addresses, subject, HTML/text, headers,
attachment names/content, credentials and raw provider errors are never copied
to the persistent event log. If the initial attempt event cannot be persisted,
the provider is not called.

## Literals and Translation

Bootstrap receives `literals`. Related utilities:

- `getTranslation`: resolves translatable values.
- `translateObject`: translates objects with translatable fields.
- Manager schemas for listing/upserting website literals (not manager UI chrome).

Translatable values use this shape:

```ts
{
  _tag: "Translatable",
  en: "Title",
  es: "Titulo"
}
```

## Permissions

`lib/Permissions` exposes:

- `getPermissionList`: generates a permission list.
- `hasPermissions`: validates user/role permissions.
- `mapPermissions`: transforms permissions.
- `Permission`: public type.

Manager routes apply permissions, ownership, and auth through utilities in `api/utils`.

## Errors

Application errors live in `lib/errors`:

- `AppError`
- `throwAppError`
- `errors`
- `instanceofAppErrorShape`

Database errors live in `orm/dbService`:

- `DbError`
- `DbErrorUnknown`
- `DbErrorNotFound`
- `DbErrorInvalidData`
- `DbErrorConflict`
- `DbErrorSimulatedFailure`

## Runtime Flow

1. The app defines content types with `ContentType` and `f`.
2. The app calls `rakunBootstrap(options)`.
3. The HTTP adapter calls `ensureRakunInitialized()` before serving Rakun routes.
4. `ensureRakunInitialized()` configures logger, MongoDB, the persistent event
   log, media, mail, and route syncing.
5. Each request creates a `RakunRequestContext`.
6. Manager/web operations validate input, run logic, validate output, and return typed contracts.

## Tests and Development Notes

The package includes targeted tests next to modules (`*.test.ts`), for example ORM, translation, routes, redirects, and populated relations.

Package build:

```sh
bun run build --workspace @rakun-kit/core
```

The script generates ESM and CJS in `dist/`, adjusting imports and the CJS `package.json` through repo scripts.

## Ownership

Editorial content and media store `owner: { type: 'user', id }` separately from
`createdBy`. `own` uses the owner; global `*Any` permissions keep their scope.
Initialization runs a resumable backfill and assigns unrecoverable legacy owners
to the protected technical Unknown user. User deletion is blocked while content
is still owned. Generic updates and restores cannot transfer ownership.
See [the ownership manual](docs/ownership.md) for contracts, duplication and
variant behavior, upgrade checks and raw-import handling. Enable the optional tenant domain with `tenants: { enabled: true }`; see the
[tenant manual](docs/tenants.md) for memberships, ceilings and manager operation
context. The manager includes space administration, public route mappings and explicit
within-space ownership requests/acceptance through `manager.transfers.*`. Acceptance
requires a MongoDB replica set or compatible cluster, even with durable events
disabled. Moves between spaces include dependency manifests, private file copies and
new destination drafts; see the tenant manual for limits and recovery.
All seven deliveries of the tenant plan are implemented and verified. Before
production activation, follow the tenant manual's configuration, deployment
prerequisites and upgrade/recovery procedure.
