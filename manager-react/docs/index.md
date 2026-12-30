# `@rakun-kit/manager-react` AI usage manual

This package is the publishable React manager, its transport clients,
navigation abstraction, locale runtime, plugin API and CSS. Most Next.js apps
should use `@rakun-kit/next/manager`; use this package directly for custom
React hosts.

Read the core manual at
`node_modules/@rakun-kit/core/dist/docs/index.md` before changing manager/server
contracts.

## Install and mount

```sh
bun add @rakun-kit/manager-react react react-dom
```

```tsx
import { ManagerBrowserApp, createHttpManagerClient } from '@rakun-kit/manager-react'
import '@rakun-kit/manager-react/styles.css'

const client = createHttpManagerClient({ baseUrl: '/api/rakun' })

export function ManagerPage() {
  return (
    <ManagerBrowserApp client={client} pathname={window.location.pathname} basePath="/backend" />
  )
}
```

Import the stylesheet exactly once. `ManagerBrowserApp` owns browser-history
navigation. Use `ManagerRuntimeApp` when the host supplies navigation.

Built-in screens are split by manager route and loaded on first visit. Lucide
names configured for content-type navigation icons remain unrestricted; the
manager accepts kebab-case or PascalCase names and loads the selected icon
on demand. Modules use text and previews without configurable icons; field labels
automatically show a discreet icon for their field type. Remove `modulePicker.icon`
from content-type definitions.

## Ownership and authorship

Content actions, editing, module pickers and bulk deletion use explicit `owner`
metadata instead of `createdBy`. Custom clients must retain `owner` on fetched
records and omit it from update and collaborative edit payloads. Core listing
projections include it so actions can use the same permission rules as the server.
Use `isUserOwner` from `@rakun-kit/core/client` when checking ownership.

The Created by column remains an authorship filter. Missing/deleted authors keep
their identifier and render the translated `common.unknownUser` label, including
comments, reviews and notifications. Mention-user contracts mark unresolved
accounts with `missing: true`; they do not supply a localized display name.
## Working by space

Enable the optional capability with `tenants: { enabled: true }` in core bootstrap.
Read `@rakun-kit/core/dist/docs/tenants.md` for migration, authority and current
feature limits. The built-in manager exposes an Active space selector and a
`/spaces` screen. Personal shows incoming invitations and authorized global
organization/ceiling administration. Organization spaces show local roles,
members, invitations and leaving. Joining always requires explicit acceptance;
inviting an existing account by email does not register it or send mail.

The selector remembers the space per account, manager base path and browser tab,
validates it against current server authority and confirms discarding unsaved
forms/selections. Switching commits the destination space and route together,
so the previous editor cannot query its document in the new space. Switching
opens the destination dashboard. Each space gets its
own query cache and fresh forms, media selection, galleries and pickers.
IndexedDB collaboration rooms, presence and realtime topics include the space.
The manager refreshes authority on focus, every ten seconds and after authority
mutations. Server operations check permissions immediately; a UI refresh interval
never extends revoked access. A transport outage preserves a previously authorized
local editing session, while API mutations still require server authorization.
Session expiry and logout clear the authenticated space boundary.

New content has a visible Create in selector, with the active space preselected.
Destinations require the content type's effective `own` grant. Changing destination
clears the form and uses destination-scoped fields, relations, media and templates.
The manager switches to the selected space after creation and opens the result.
Personal content starts owned by the actor; tenant content by the organization;
the actor remains `createdBy`. Lists, editors and media details distinguish owner
from author. Ownership requests and explicit acceptance within a space are available in
`/transfers`, including accepted moves between Personal and organization spaces.

Use `useSession().hasPermissions(...)`, `hasAnyPermission(...)` and `owns(document)`
for actions. `tenantId` identifies the active space. The effective role used by
built-in screens does not retain the global administrator shortcut. The original
global session role must never authorize tenant actions. Custom clients must keep
`tenantId`/`owner` on fetched records and omit protected
`tenantId`/`owner`/`_editorialRoleId` from saves.

Typed transport options support `tenantId: string | null`; `null` explicitly
selects Personal, including when default HTTP headers contain a tenant. HTTP
factory options also accept a default `tenantId`. Header merging accepts records,
`Headers` and tuple lists. For an immutable destination client:

```ts
import { createSpaceManagerClient } from '@rakun-kit/manager-react/client/request'

const acme = createSpaceManagerClient(client, acmeId)
const personal = createSpaceManagerClient(client)
await acme.request('manager.list', { contentType: 'Article' })
```

Bind an unscoped client. The wrapper fixes both `tenantId` and `x-rakun-tenant`
for built-in and custom/plugin operations, and optionally accepts an AbortSignal
as its third argument. Custom transports must honor these options. Clients expose
`scope`; `createManagerQueryOptions` includes it in query keys. A three-part
`createManagerQueryKey(name, input)` remains useful as a prefix for invalidation;
pass `client.scope` as the third argument for a specific space's key. Custom hosts
must also reset non-query state on a switch. When tenants are disabled, the manager
preserves the supplied query client and existing personal permission behavior.

The typed clients expose `manager.spaces`, `manager.tenants.*`, `manager.tenant.*`
and `manager.invitations.*`. Space summaries include separate global grants and
per-organization grants/ceilings. Local invitation listing and `inviteAccount`
provide member administration without a global account directory. Ceiling previews
show affected roles and permission removals; applying requires the matching revision
and confirmed impact. English and the complete Spanish pack include these flows.
See `@rakun-kit/core/dist/docs/ownership.md` for ownership upgrade requirements.

Media preparation includes `x-rakun-tenant` in its returned upload `headers`
when a tenant is active. Binary upload clients must forward the prepared headers,
in addition to the signed upload token; both context and actor are checked before
consuming or storing the file. The built-in upload/replacement helpers do this.

## Built-in screen presentation

Built-in screens use a shared page header, separate filter toolbar and page footer.
Resource Save actions stay in the resource header; Profile, Home page and literal
forms keep independent save scopes. Built-in content editors place their actions
in the dashboard header, leaving the workspace height for fields and preview.
Custom dashboard layouts keep the local editor toolbar without extra host setup.
The manager uses bundled Inter, accessible action colors and semantic status tokens
in both themes, and honors reduced motion. Hosts overriding CSS should preserve
focus indicators, viewport insets, touch targets and internal workspace scrolling.
Filter forms share an inline-end action row (right in LTR): Apply filters with a filter icon,
then Reset with a counterclockwise arrow. Reset clears draft/applied filters and
pagination. Page and filter recipes are internal and are not package exports.

## Schedules and events

The editor groups the live publication status, immediate publication actions and
scheduling beside Save. Status comes from the server independently of working
edits; saving or discarding edits never restores an old publication state. For
saved drafts without an approval policy, Save and publish is the primary action,
with ordinary Save in its menu. Save and publish saves and promotes through one
domain command, retaining schedule confirmation and rolling back publication
failures in transactional mode. Review-controlled drafts retain the existing
approval workflow. The Publication menu can publish only the saved content,
unpublish across all languages or hide published content. Schedule remains visible
in the same header row. Its adjacent summary shows the count and, when space
allows, the next planned date. A floating panel lists this document's active and
paused publication/withdrawal definitions, dates, timezones and targeted
languages, including dates outside the displayed calendar month. Open details to
cancel a definition with confirmation without leaving the editor. The summary
refreshes every 30 seconds and after schedule creation/cancellation; the calendar
link opens this content's full history and any further definition pages. These
actions use saved content without saving pending edits. Collaboration presence
remains visible to the left of Editor options, separated from its button. Editor
options retain variants, language, comments, discard and secondary actions.
Hidden content remains
accessible by URL. New content is first saved as draft.

The `/schedules` route offers Calendar, Agenda and Definitions views. The definition
table appears only in its own view; filters and pagination are shared across views.
Calendar and agenda display only schedule definitions and their
planned occurrences. They never list subscriber jobs or other internal side
effects. Occurrences are calculated from each definition, including past dates and
completed, paused or cancelled definitions; the displayed status belongs to the
definition, not to an execution. A completed definition has no further occurrences
and does not imply its job succeeded. Definitions refresh on every page entry,
even when cached, and every 30 seconds while open.

The default sidebar calendar entry and editor scheduling controls appear only after
`manager.schedules.list` confirms that scheduling is enabled. They remain hidden
while availability is loading or unavailable. Custom `secondaryItems` remain host-controlled.
Assign `system.schedules.read` to expose the calendar and
`system.schedules.manage` plus resource permissions to cancel definitions from
their details, with confirmation. Cancelled definitions offer confirmed deletion
and reactivation. Deletion removes their calendar dates and definition rows while
preserving Debug history. Reactivation asks for a future date for one-off actions;
cron starts at the next future occurrence without replaying cancelled dates. Linked
publication windows must be recreated together in the editor. Reset removes resource/action/state restrictions, resets
pagination and restores the displayed month's date range. Views mark bounded or
partial pages and offer definition pagination. Dates use the browser timezone;
details retain the schedule timezone.

Saved content's toolbar schedules publication/withdrawal for the current document,
route and language without resource identifiers. Publication can include a linked
withdrawal. Editor withdrawals use `withdrawalScope: 'document'`: the whole document
or variant moves to draft, removing its public routes across languages. Other
variants remain untouched. Assignment identity guards prevent withdrawing a newer
publication. Cancel both definitions and recreate a linked window to retime it.
Settings → System schedules all-content backups once, daily, weekly or with custom
cron, no earlier than the selected local date/time. Forms use the browser's IANA
zone and default execution/overlap policies; advanced targeting and lifecycle
controls remain available through manager operations and server APIs.

Saving or restoring scheduled content asks whether to keep dates including the
changes or cancel schedules while saving; dismissing leaves content unsaved. This
also applies to collaborative Save. Unsaved Yjs sync does not schedule/save content.
Durable scheduling requires transactional MongoDB and an adapter worker/tick;
backups require a persistent worker. See core's installed `dist/docs/schedules.md`.

### Debug → Events

`/debugging/events` has two views, refreshed every 10 seconds:

- Domain events: `manager.events.list` returns safe event metadata (type, version,
  emission time, actor, resource, correlation and causation), without event payloads.
  Requires `system.eventLog.read` plus resource read/ownership permissions.
- Executions: `manager.jobs.list` shows task/subscriber states, attempts, timestamps,
  delay, safe results and errors, plus shared executor health. Requires
  `system.jobs.read` plus resource permissions. It includes internal side effects
  and scheduled jobs. Opening a domain event filters deliveries by `eventId`.

Both views support type, resource, correlation and date filters, clear/reset,
refresh and bounded cursor pagination. Transactional subscribers commit with the
event and do not have durable job rows. Event history requires durable events;
audit logs remain available independently at `/debugging/logs`. No private event or
task inputs are returned. The Debug card/sidebar respect each view's permissions.

Deep links support `/debugging/events?correlationId=...`,
`/debugging/events?jobId=...`, `/schedules?resourceType=...&resourceId=...` and
`/debugging/logs?correlationId=...`. Legacy `/schedules?jobId=...` opens execution
diagnostics. Navigation respects the host `basePath`.

## User role permissions

Settings → User Roles groups permissions into collapsible sections and resource
rows. Search matches resource names, full permission identifiers and translated
labels, ignoring case and accents. Matching resources keep all their actions
visible so content read/write dependencies can be edited together.

Selection counts reflect the current form. The global checkbox affects every
available permission, including while searching; a resource checkbox affects all
of that resource's actions. Searching or collapsing sections preserves unsaved
selections. Custom permissions keep their complete identifiers; permissions
without a resource namespace appear under Other permissions.
Built-in organization permissions and system, security and approval resource names
use the manager translation catalog. Organization access/create/delete entries in
Other permissions show translated labels while keeping their full identifiers in
tooltips and search.

## Visual page editor

Content with a page route and configured `preview` opens a three-column workspace:
page structure, scaled live preview, and the selected module inspector. Content
without a page route uses the shared centered form layout and its maximum width,
without the editor frame or section sidebar. A form with only Info shows its
fields directly, without tabs. Types with additional sections such as history
keep horizontal section navigation. Routed content without preview retains the
section editor. No host configuration change is needed.

The preview keeps an actual 1440px desktop or 390px mobile viewport and fits it
visually to the canvas; narrowing the manager does not change the website's
breakpoints. Resizing panels, selecting modules, and changing inspector sections
keep the field editors mounted. Preview updates are debounced by 150 ms after field changes.
The preview can use browser fullscreen without creating a second iframe.

With the official Bun and Next bridges, eligible content and Template values
are sent directly to the iframe over `postMessage`. Hydrated client modules
update their props without remounting, so select-driven styles, booleans,
numbers, dates, link labels, RichText and pure lists use their normal renderer.
Server modules use explicit text, link, attribute, class, visibility or style
bindings. See the React manual for the complete field matrix and examples.
The manager checks encoded field visibility/type and `hasGetHook` metadata;
private fields, slug transforms, custom editors and output hooks keep the server
path. It advances its preview baseline
only after the iframe acknowledges the entire batch. Dynamic Data binding edits,
affected dynamic dependencies, missing bindings, locale fallbacks and structural
changes use the normal API snapshot flow. Legacy hosts retain that flow too.
An explicit refresh and SEO analysis always render through the server. These
visual updates do not replace collaboration synchronization, Save, or validation.

The tree follows rendered order and identifies page content, shared template
entries and layout slots with accessible source labels.
One Add module button opens the picker. It defaults to Content; when template
editing is permitted, a checkbox adds to the shared template instead, using its
allowed modules and explaining the shared effect. Closing the picker resets this
choice. Nested pickers keep the scope of their containing module.
Use drag handles, Alt+Up/Down on a focused module row, or the tree context menu to reorder
siblings. Right-click a module, long-press it on touch, or use Shift+F10 on its
focused row to open the menu. Alt+Up/Down also works while this menu is open.
It also removes a module (with confirmation);
removing a referenced module retains the shared document. Removing a Template
entry edits the shared template and requires its update permission.

Root Content modules can move to Template when the template is editable and
accepts their module type. The move retains current field values, references,
visibility rules and the current page position, and selects the new template
entry. It stays in the collaborative draft until the existing page/template Save;
the shared scope warning applies to every page using that template. Nested modules
are not promoted independently of their containing module.
Template entries open their shared fields with an explicit scope warning. The
existing page Save still saves page and template changes. Info, SEO, Variants and
History open in the inspector; existing `tab` links remain supported.

Layout slots retain route-default/entry-override selection. Their selected shared
document opens only through **Edit selected module**, replacing the slot selector
with an editor that fills the inspector. The back arrow at the left of the
inspector heading restores the selector while retaining the shared draft.
The editor has its own Save and Discard controls;
page Save does not save it. Referenced shared content modules use the same
independent editor and save scope. Saved shared changes refresh the preview. Each shared
document has an isolated collaborative field scope and retains its draft when
switching sections or slot choices.

Desktop shows three columns from 1280px. Tablet uses a structure overlay, and
mobile switches between Structure, Preview and Edit without unmounting forms.
The optional preview selection mode intercepts module clicks only while enabled.
Next and Bun bridges also accept the additive `rakun:preview:focus-module`
message from their authorized parent to scroll/highlight a module selected in the
tree. The outline disappears after 1.5 seconds; the inspector keeps its selection.
Field changes and preview refreshes do not repeat the selection highlight or scroll.
Selections made while the preview is loading are applied once when it is ready.
Custom/older hosts can omit this capability; tree and inspector still work.
Preview hosts can also send an optional module-relative `fieldPath` with
`rakun:preview:select-module`. Bun derives it from the nearest
`data-rakun-field="title"` HTML attribute. Dot paths such as `slides.0.title`
select nested array inspectors using their current rendered positions. The
manager scrolls to and highlights the field and focuses its control; unknown
array items fall back to their editable list. Saved shared modules keep their
independent form/save scope. Hosts that omit `fieldPath` keep module selection.
Required translated fields validate actual locale values; translation metadata
does not satisfy a required field. Discard explicitly restores mounted fields
even when the saved collaboration snapshot is otherwise unchanged.
No content schemas or CRUD contracts change. Editor selection and viewport
changes are local UI state and do not create persistent business events.

## Realtime synchronization

The runtime loads `platform.realtime` from `manager.uiLocales` and selects
polling or SSE without a separate client-side transport setting. Set
`realtimeBaseUrl` to the manager API base URL so package-relative endpoints
resolve correctly:

```tsx
<ManagerBrowserApp
  client={client}
  realtimeBaseUrl="/api/rakun"
  pathname={window.location.pathname}
/>
```

The default `sseRealtime()` metadata resolves to
`<realtimeBaseUrl>/realtime`; core bootstrap configuration does not repeat the
API base path.

Core mutations publish stable topics for collaboration documents, locale
variants, versions, comments, and notifications. `useManagerSyncQuery` and
`useSync` invalidate their exact TanStack Query key after a matching event.
The `syncIntervalMs` option is used only by the polling provider; SSE does not
create periodic refresh timers. SSE multiplexes active topics onto one
`EventSource` per space. Organization connections send `tenantId` in the URL;
native `EventSource` cannot send the manager's custom tenant header. Personal
and destination-form subscriptions use separate connections, and the server
checks the selected space's current authority before authorizing its topics.

When core enables `eventSystem`, comment/review notifications are created by
independent durable consumers and inbox/counter invalidations are published after
the notification transaction commits. A successful content mutation can therefore
precede its notifications. Existing polling and SSE clients require no contract
changes; serverless hosts must keep processing pending work. Legacy notification
IDs and read state survive the automatic source-identity migration.

Custom compositions may pass a `RealtimeMetadata` or `RealtimeProvider` to
`ManagerProvider` / `ManagerAppProvider`. The root package exports
`pollingRealtime`, `sseRealtime`, `realtimeFromMetadata`, `useSync`, and
`useManagerSyncQuery`. Prefer the runtime bootstrap path so the core platform
remains the source of truth.

## Clients and navigation

- HTTP: `createHttpManagerClient` from `/client/http`.
- Custom transport: `createManagerClient` from `/client/request`.
- Router bridge: `createPathManagerNavigation` from `/state/navigation`.

Hosts can use `preloadManagerPath` to prefetch built-in route chunks from their
own router or link component.

Use operation names and payloads from Rakun contracts; do not recreate endpoint
types in host code. Keep `baseUrl` (API) distinct from `basePath` (manager UI).

## Bun memory profiler

When the manager is served by `@rakun-kit/bun`, Debugging includes a Memory
profiler route. It polls the active session every five seconds and retains only
the latest 120 samples in the live chart, avoiding an ever-growing diagnostic
response. The complete history stays in MongoDB and is loaded when an older
session is opened. It renders RSS evolution and named framework counters, and
lists historical sessions by their start date/time. `system.memoryProfiler.read` grants inspection;
`system.memoryProfiler.manage` grants start, stop, and deletion. Other adapters
return the normal unavailable state because they do not provide Bun runtime
memory measurements.

## Title field

`f.title()` renders a single text input joined to a compact H1–H6 selector.
An optional title with no text is treated as empty, including in working-state
snapshots. The heading level comes from the field's configured default until
an editor changes it. Chain `.min(length)` and `.max(length)` on the field to
validate its trimmed text length. The editor displays a live character count
and the configured minimum/maximum below the label and above the input, highlighting invalid lengths.
Save validates each filled translation independently.

## Link field picker

The `f.link()` editor always shows Title and Destination inputs. A typed or
pasted URL is stored as `{ href, title }`. Opening the destination picker
exposes the home page and configured page-route types with their content type
icons; selecting an item fills an empty title from its manager label and stores
`{ routeId, contentTypeId, title }` so core can resolve localized paths.
Persisted string values are normalized to `{ href, title: '' }` when loaded;
untitled internal references also remain editable.
An empty optional link is treated as unfilled in working-state snapshots, so it
does not block automatic previews. Partially entered titles or destinations are
preserved for completion.

Compound arrays such as `f.array(f.link())` render each value as a reorderable
card in the Info editor. Use the drag handle to change their persisted order;
current nested input values are preserved while an item is moved.

`f.menu()` renders an ordered navigation tree for headers and similar modules.
Each item reuses the internal/direct link picker and may contain unlimited child
levels. Drag vertically to reorder; drag horizontally to nest or outdent. The
level buttons expose equivalent keyboard actions. Removing a parent removes
its complete subtree, and editor-only drag identifiers are never persisted.

## Record thumbnails

Define `image: f.file().type('Image').thumbnail().optional()` on a target content
type to show its representative image in content lists, relation and content-reference options,
selected single values and multiple-selection badges. The first marked image
visible to the manager is used. Missing or broken images show a placeholder;
types without a marked image keep their text labels. Translated images use the
active content language. Media URLs, responsive sizes and private-media access
follow the existing manager media behavior. No stored relation values change.

## Media uploads

The manager preserves Unicode original file names when uploading media. Names
with accents, non-Latin scripts, or emoji are encoded into ASCII for the binary
upload headers and restored by core before metadata is saved.

The optimization popover has a Format selector for Image and Video settings.
Images retain their output-format, quality, preview, and responsive-size
controls. Videos expose their own quality and are always converted to both MP4
and WebM for browser compatibility.

When optimization is enabled, right-click an image or video and select
`Reimport` to regenerate its optimized outputs. The action keeps the existing
media ID, title, alt text, folder, and content references. You can also
multi-select images and videos and use the selection toolbar reimport action.
For an image, the same context menu offers `Replace image`. Choose a new image
and confirm to replace the underlying file while keeping the media ID, details,
folder and every reference to it across the site. Referencing pages are
revalidated when the project has route revalidation configured.
The image editor can crop to a rectangle or circle, rotate, and flip the saved
copy horizontally or vertically.
In a video's details panel, choose an existing gallery image as its poster or
enter a video second and generate one. Generated frames are saved as images in
the same media folder. The poster can also be removed from the video.
Optimization is enabled by default in the media library; generated image
previews are stored as inline `data:image/...` strings on the media record for
LQIP use.

Gallery and file-field image previews use `@rakun-kit/react` `Image` with a
layout-appropriate `sizes` value so responsive variants are selected when
available.

## Manager plugins

```tsx
import {
  defineRakunManagerPlugin,
  ManagerBrowserApp,
} from '@rakun-kit/manager-react'

const plugin = defineRakunManagerPlugin({
  id: '@acme/analytics',
  routes: [{
    id: 'dashboard',
    path: '/analytics',
    component: AnalyticsScreen,
    permissions: ['plugin.analytics.view'],
  }],
  sidebar: [{
    id: 'analytics',
    title: 'analytics.title',
    routeId: 'dashboard',
    position: 'primary',
    group: 'Plugins',
  }],
})

<ManagerBrowserApp plugins={[plugin]} {...props} />
```

Plugins can contribute routes, sidebar entries, custom field editors and
RichText extensions. Use exported plugin types from
`@rakun-kit/manager-react/plugins`. Plugin ids, route ids, field editor ids,
Lexical node types and RichText plugin ids must be unique.

RichText fields fit the available form width. The toolbar scrolls horizontally
in narrow forms, and long content scrolls inside the editable area.

Dynamic Data behavior for custom editors comes from the encoded field
`config.capabilities`, not from the editor id. `valueKind` controls source and
target compatibility; `dynamic.properties` exposes object leaves;
`mapProperties` renders them as separate mapping targets; `relation` enables
nested content-type fields; and `collection` enables homogeneous or
heterogeneous per-item mappings. A plugin editor therefore gains the standard
Dynamic Data control by declaring its behavior in its core field factory.

In Next.js, plugin registration belongs in a `'use client'` wrapper around
`RakunManagerClientPage`; pass the wrapper to `RakunManagerPage` as
`managerComponent`.

## Languages and copy

English is built in. Additional server-provided UI packs come from
`@rakun-kit/manager-locales` and are configured in core `managerLanguages`.
Content editing locale and manager UI locale are separate states.

Built-in manager copy must use the static manager translation catalog. Project
labels may use arbitrary project keys. Fields resolve `field.<fieldName>` and
layout slots resolve `layoutModule.<layoutKey>` with fallbacks.

The authenticated sidebar places Visit site at the top-right of its logo block.
It opens the validated SEO `siteUrl` in a new tab and falls back to `/` on the
current manager host when the setting is empty. Custom dashboard layout
renderers receive `siteUrl` in their layout props and should preserve an
equivalent action. On a published or hidden routed document, the edit toolbar also
shows View page for the exact selected language and locale variant. Hidden
documents open their generated identifier-based route. Draft, trashed, and
route-less documents do not show that contextual action.

## Content and template tabs

Saved content edit screens load an independent Yjs working document for the
exact document `_id`. Field changes are synchronized incrementally over the
manager HTTP client and the toolbar reports shared unsaved changes. Another
editor on the same published document or draft sees that shared working state;
an editor on a different draft uses a different room. Leaving and reopening the
screen reloads the working state from the collaboration backend.

Opening or mounting a field initializes its local conditional state without
publishing UI defaults as shared edits. Only subsequent field state changes
are sent to the collaborative document.

The edit header shows one presence avatar per open browser tab, including
multiple tabs owned by the same user. It keeps two avatars visible and collapses
additional viewers into a `+N` badge; hovering or focusing the group lists every
viewer and their focused field. Fields focused by another tab receive a visible
highlight. Presence is ephemeral and disappears after a tab leaves or its
connection expires. With SSE, the authenticated stream and its server heartbeat
maintain that presence without periodic client-side collaboration sync calls;
the polling provider refreshes it as part of its normal poll.

Each collaborative room is also persisted locally with IndexedDB, isolated by
manager user and room id. A previously opened document or shared Template loads
its local Yjs state first and then exchanges updates with core. Edits made while
the collaboration endpoint is unavailable remain in IndexedDB and are sent
when connectivity returns; the toolbar reports that state as offline and
locally stored. The first visit still needs the normal authenticated manager
read to authorize and describe the document.

Save first flushes pending Yjs updates and then asks core to persist a snapshot
of the server-side working document. Until it succeeds, public/web reads and
revalidation remain on the previous saved snapshot. Unsaved therefore means
shared-but-not-committed, not changes owned by one browser. Draft promotion is
still separate and uses the saved draft snapshot.

The edit toolbar can discard changes through the shared confirmation dialog.
Discard restores the last saved content snapshot for every editor; when the
shared Template also has unsaved work, the confirmation states that it will be
restored too. The save menu can save the current unsaved form as a separately
named, unassigned draft variant copy or create an independent draft copy.

Routeable documents keep the live preview visible as the main editing surface
and collapse the manager's global navigation when opened. Editors can reopen
that navigation from the normal header control. On wide screens, fields and the
available Info, Template, Content, SEO, layout, variant, and history sections
live in a resizable sidebar with compact vertical navigation and a preview-first
initial split. The Structure tree lists Content and Template modules, including
indented nested blocks and compound array items. Modules retain their type label
alongside their content title. Nested items appear as compact buttons in their
parent's inspector; selecting one there or in the tree opens only that item's
fields. The inspector's back button returns to its parent without losing edits.
Adding a module or nested item from the tree automatically selects it and opens
its inspector.
Use the tree or item handles to reorder items. The tree remains visible on wide
screens and opens as an overlay on smaller screens. On
tablet-sized screens, the editor opens as an overlay while the preview remains
the underlying canvas. On mobile, Rakun hides the preview, renders the editor as
the main surface, and changes the section rail into a horizontally scrollable
top bar.

Opening the automatic preview reads the current working state without showing
Save validation errors. When new or incomplete content fails server validation,
automatic updates retain the last valid preview and show a neutral reminder to
complete the fields. The next valid change resumes preview updates automatically.
Connection, permission and server failures still show their normal preview error.
Explicit preview refreshes and Save still validate the form. Existing relation
selections remain available while their options load.
Simple arrays share their field values directly; manager-only row identities
are never included in collaborative or saved link arrays.

IndexedDB persistence does not replace Save: local and shared CRDT updates are
working state, while MongoDB and public/web reads change only after the server
save operation succeeds. Save therefore requires connectivity.

The shared Template tab also uses Yjs, but in a separate room keyed only by
content type. Consequently, editors who opened different documents collaborate
on the same template. Its changes remain shared but uncommitted until Save,
which persists the template snapshot through the normal validated template
flow. It is never copied into the current document's room.

This scope intentionally excludes create-form content before its first save,
route-layout modules, Settings, literals, users, comments, reviews, and other
manager forms. The shared Template remains collaborative even while reached
from a create form because it is an existing type-level resource. Automatic
translation changes the content document's shared working state but does not
save it.

Variant creation, language assignment, promotion, trash, and restore remain
validated server mutations rather than CRDT fields. While editors are open,
the Variants tab and the editor's locale assignments refresh automatically, so
a variant created by one user appears for the others without reloading the
page.

For a routeable content type with `iterator`, Content edits the `_iterator`
modules unique to the current document. Template is enabled automatically and
edits one shared composition for every document of that type. Its warning names
the affected content type. Both tabs offer the same configured iterator modules.
Templates contain ordinary modules only. Content displays them as locked,
collapsed cards. One Add module button appends a page module; drag any card,
including locked shared modules, to place it anywhere. Shared modules cannot
be edited or deleted from Content. Their page-specific order is stored in
`_templateOrder`, including on pages with no own modules. Their stable `uid` anchors page
modules through `templateBefore`; if a shared module is deleted, content
anchored to it moves to the end. Shared values remain in Template; its order is the default for pages without an override.
Slot-based data must be migrated before using this editor; see the core manual.

Template changes require the content type's `updateAny` permission and are
saved with optimistic revision checks. Preview includes unsaved changes from
both tabs.

Fields configured with core `.help(text)` show a compact help icon beside their
label. Activating it opens the guidance in a popover, including inside iterator
and nested blocks modules. The manager resolves a translation key through its
active locale and falls back to displaying the supplied string directly.

Select fields configured with core `.segmented()` show their options as a
horizontal button group instead of a dropdown. Both single and multiple
selections support keyboard navigation; multiple selections retain their item
limits. Optional single selections can be cleared by pressing the selected
segment again. Required single selections stay selected. Long groups scroll
horizontally inside narrow panels.

## Route SEO analysis

The SEO tab of routeable content has separate Metadata and Analysis views.
Generate report creates a temporary preview snapshot from the current form and
shared template, then inspects the rendered page through the preview bridge.
The report checks title and description lengths, H1 usage, heading order,
missing image `alt` attributes, canonical URL, document language, `noindex`,
Open Graph coverage, and rendered JSON-LD validity. It also renders
representative Google and sharing previews plus the page's heading outline and
the resolved JSON-LD blocks with their detected schema types. The indexability result uses the
content's resolved SEO value and ignores `noindex` added solely to protect the
temporary preview URL from indexing. When the canonical field is empty, Rakun
derives it from Settings → SEO `siteUrl` and the resolved page route; the report
identifies a missing `siteUrl` separately.

SEO reports are advisory and do not claim to predict search rankings. Reports
generated for saved documents are persisted with their date, score and rendered
findings when the editor has `content.SeoSettings.own`; the site-wide SEO screen
uses that history to show recent page reports. The document's Analysis view also
lists its previous reports for the active language and route; selecting one
restores the saved report, while Back to current report returns to the live
result. Preview analysis requires the route to have manager preview configured.
The preview adapter must support Rakun's SEO-analysis bridge messages; the
official Bun and Next adapters do so automatically.

The secondary sidebar exposes a separate SEO screen above the media library for
users with SEO settings read access. Its Generate report action scans published
documents from every readable routeable content type in the active language,
checks stored metadata, custom Open Graph completeness and duplicate titles or
descriptions, then persists a dated `SeoAudit` snapshot. A page without its own
title or description uses the corresponding global default from Settings → SEO
without a warning on the configured home page; other pages receive a fallback
warning instead of a missing-metadata error. Previous site scores
remain visible as a paginated evolution history; recent page reports use an
independent bounded pagination. `SeoAudit` shares the `SeoSettings`
permission resource, so `own` controls generation and `readAny` controls shared
history visibility.

Rakun's `StructuredData` iterator module can be placed in Content or a shared
Template. Its typed fields support normal dynamic data mappings; the Custom
variant accepts an arbitrary JSON object. Invalid custom JSON remains visible in
the preview report as an error instead of disappearing silently.

## Dynamic data mappings

List bindings use a type-aware mapping editor. When a mapped target property is
itself a `blocks` field, choose `Nested list` to open another collection, query,
filter, and mapping editor for that property. Nested query conditions can select
`Current item` to read the parent source item at that level, or `Current
document` to read the root document. This supports mappings such as Category ->
gallery item -> Project -> image card, and the editor can repeat the flow for
deeper block structures.

Homogeneous arrays of links or relations can use either `Direct field` for the
complete array or `Nested list` for per-item mapping. This also covers core
`relation().multiple()` fields. Link items expose `title` and `href`, while
relation items expose their target content type fields; their result remains a
flat array rather than the heterogeneous `{ name, value }` shape used by
`blocks`.

Core `.min(count)` and `.max(count)` limits on `f.array(...)` and `.multiple()`
relation, file, select, and content-reference fields appear below the manager
control with its live item count. The control reports minimum/maximum validation
errors and prevents adding or confirming items beyond the maximum.

Target link fields are expanded into visible `<field>.title` and `<field>.href`
rows. Each property can select its own compatible source and core reconstructs
the mapped link object.

In the SEO tab, `Current document` exposes compatible fields from the complete
document (including fields edited in Info), while the reserved `_seo` relation
itself stays excluded as a source. On create forms, string fields configured in
core with `.seo('<seoField>')` appear as normal preconfigured dynamic bindings;
editors can replace or clear them before the first save.

## llms.txt settings

Settings → AI content edits the optional site-level `llms.txt` guide. Publishing is off
by default. Editors may override the SEO-derived site title and summary, add
Markdown guidance, and curate ordered sections of internal pages or external
URLs. Sections marked as Secondary content appear as titled subsections under
`## Optional`; Rakun never copies the complete sitemap into this document automatically. Internal page choices
are limited to published documents when their content type uses publication
states.

## Confirmations

Use the shared async confirm API instead of ad-hoc yes/no dialogs:

```tsx
import { confirm, useConfirm } from '@rakun-kit/manager-react'

const result = await confirm({
  title: 'Delete item',
  description: 'This cannot be undone.',
  confirmLabel: 'Delete',
  variant: 'destructive',
  onConfirm: async () => {
    await deleteItem()
  },
})

// 'confirmed' | 'cancelled' | 'dismissed'
if (result !== 'confirmed') return

// Or boolean helper:
if (!(await confirm.yes({ title: 'Continue?' }))) return
```

`ConfirmProvider` is mounted by `ManagerRuntimeApp` / `ManagerBrowserApp`.
`onConfirm` keeps the dialog open with a loading button until the promise
settles; thrown errors leave it open.

## Public entrypoints

- `@rakun-kit/manager-react`: manager apps, providers and common helpers.
- `/client/http`, `/client/request`: manager transports.
- `/app/runtime-app`: runtime/browser app components.
- `/state/navigation`, `/state/theme`, `/link`: host integration primitives.
- `/plugins`, `/rich-text`: plugin and RichText extension contracts.
- `/i18n`: locale runtime, catalog and locale types.
- `confirm` / `useConfirm` / `ConfirmProvider`: shared async confirmation dialogs.
- `/styles.css`: required bundled styles.

## Agent constraints

- This package can run outside Next.js; do not assume Next navigation or server
  components.
- Do not import the main React entrypoint into server bootstrap just to obtain
  locale types or data.
- Permission-gate protected UI, and handle loading, empty and error states.
- Use existing manager components and operations before adding parallel APIs.
- Keep manager/core schemas synchronized when an operation changes.
- Do not hardcode user-facing manager copy.


## Public tenant route administration

In an active organization, Spaces includes Public routes for users with effective
`tenant.routes.manage` permission. The ceiling must allow that grant. Applications
opt detail routes in with `tenantMapping: true`; the editor offers these routes
and published personal listing pages. A listing page plus organization segment
creates contextual URLs without copying the page. Choosing the shared route
omits the segment. Saves use revisions, errors leave the editor available, and
deletion requires confirmation; the server rejects final URL collisions,
including a deletion that would collide on a shared detail URL.

Custom managers use `manager.tenant.routes.list/save/delete` through the usual
space-bound typed client. Public render requests use a separate context and must
never reuse manager permissions or manager query caches. See core's tenant manual
for the operation inputs, publication/locale behavior and host cache rules.


## Ownership transfer proposals

The sidebar's `/transfers` screen tracks sent and incoming proposals in the active
space, including Personal when tenants are disabled. Editors with the type's
`content.<resource>.transfer` permission can open it from the owner/author row.
The screen lists requests with their source owner, recipient, transfer type,
status and date. **New transfer** opens a dialog with content and destination
sections; opening from the editor preselects the saved document. Searchable
selectors use authorized content, users and organizations. Manual IDs remain
available for records outside those option lists and confer no additional access.
Save unsaved work before requesting: the complete saved
family and all variants are proposed together. The sender also needs edit authority;
receivers need the type's `own` and `transfer` grants. Organization recipients must
have current membership and grants within the ceiling.

The row's inspection button opens a review dialog, with the server-authorized
accept, decline and cancel actions in its footer. Details show the exact saved values for all variants, sanitized and read-only,
as labeled fields, with the complete data and proposal version under expandable
details, without following relations or exposing source history. Proposed media can open
its own file. Changes invalidate the proposal; submitting a new request is required.
Accept, decline and cancel use explicit confirmation. The same account can request
and explicitly accept for a receiving organization when authorized. Statuses and
proposal lists refresh every ten seconds and after mutations. Space switches reset
forms, selection and query caches.

Proposal details cancel their in-flight read when closed or left during navigation.
Only pending proposals poll or refresh on focus/reconnection; reopening details
rechecks server access, including for closed proposals. A rejected or unavailable proposal
(`AUTH_REQUIRED`, `FORBIDDEN`, `NOT_FOUND` or HTTP 401/403/404) stops automatic
retries and refreshes; the error view still offers an explicit retry. Opening Spaces
does not request transfer details. Global administration does not grant access to
another space's transfer preview.

The capabilities response supplies `types`, the source-transferable names allowed
by current authority, including Media and MediaFolder independently of the generic
content-type list. Custom managers use the typed
`manager.transfers.capabilities/request/list/get/accept/cancel/decline`
operations. Retain the request's 24-character hexadecimal `id` across transport
retries and send the reviewed `version` on acceptance. `list` uses `before` and
`limit` pagination and returns `nextCursor`. An empty authorized page can still
have a cursor. Use `get`'s server-supplied action booleans and check capabilities:
standalone MongoDB supports requests/previews but disables acceptance. A replica
set or compatible cluster enables atomic acceptance independently of durable
events and tenant activation. Never implement transfer by including `owner` in a
generic save. Publication, authorship, history, schedules and editorial requirements
are preserved. Read core's tenant manual for contracts and fence recovery.


### Moving a package between spaces

The transfer form's Destination selector keeps same-space owner changes as the
default. From an organization it also offers Personal; organization destinations
exclude the current space. Organization moves always
name that organization as recipient; Personal moves name an existing user ID.
Knowing a destination ID grants no access to its records or manager space.
The sender submits from the source; an authorized receiver opens the incoming
proposal in its destination space. The same person can switch spaces and accept
explicitly when authorized at both ends.

Details show the complete `manifest` with move/copy actions and stable source and
destination IDs, followed by sanitized destination values for every included
variant, related record and prepared private file. The confirmation explains that
moves create drafts, retire source content and cancel its old schedules. Source
history/comments are retained separately; new destination editorial approvals
are required. Shared source dependencies remain available. Unresolved inbound
references, missing grants or package/file limits reject the request completely.

Custom managers add `destinationTenantId: string | null` to
`manager.transfers.request`; omission preserves same-space behavior. Use the same
list/get/accept/cancel/decline operations with the corresponding source or
destination space binding. The summary adds `destinationTenantId` and `manifest`
entries (`contentType`, `sourceId`, `destinationId`, `action`). Acceptance still
requires the exact reviewed `version` and transaction capability. Refresh/retry
capabilities to drain interrupted file cleanup and post-commit delivery; read
core's tenant manual for storage guarantees, limits and administrative recovery.

Tenant release/upgrade instructions, complete configuration examples and the
database/media recovery procedure live in core's `dist/docs/tenants.md`.
Administrative CMS backup restores require stopped writers and workers. They
preserve current family ownership/scope and advance revision identities, but are
not a full database/storage snapshot. After external-effect outages, the transfer
capabilities operation retries cleanup and accepted handoffs; accepted public
media may be unavailable until delivery succeeds. Previews use private staging
URLs, and destination media retains its original public/private access mode.
Catalog version 29 adds the transfer list, searchable request form, review guidance
and expandable saved-data labels in English and Spanish.
