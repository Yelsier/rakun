# Optional tenants: core domain and isolation

The tenant capability provides the core domain, manager operation
contracts, built-in React manager workflows and contextual public routes. The manager supports active
spaces, global organization/ceiling administration, local roles/members,
invitation acceptance and authorized creation destinations. Tenant route mappings
reuse published pages and propagate a separate public context. Accepted ownership changes within a space and dependency-package moves between
spaces are available. Tenant activation is explicit; review the upgrade and
recovery requirements below before enabling it on an existing installation.

## Activation and context

```ts
rakunBootstrap({
  // ...normal application configuration
  tenants: { enabled: true },
})
```

Omitting `tenants` or setting `enabled: false` preserves personal ownership and
the global permission model. Existing documents remain personal; enabling the
capability does not move them into an organization. Startup refuses to disable
it while registered editorial content, media, folders or tenant templates still
have a tenant. Back up before upgrading and complete the ownership backfill
in [ownership.md](ownership.md).

### Complete configuration examples

This configuration keeps one application website and opts products into optional
organization mappings. The built-in Page type supplies the shared listing.

```ts
import {
  ContentType,
  f,
  rakunBootstrap,
  ensureRakunInitialized,
  type RakunBootstrapOptions,
} from '@rakun-kit/core'

const Product = new ContentType({
  name: 'Product',
  fields: {
    title: f.string().required(),
    slug: f.string().type('Slug').required(),
  },
  versioning: true,
  documentVisibility: true,
})

const configuration = {
  literals: {},
  contentTypes: [Product],
  mongo: { MONGO_URI: process.env.MONGO_URI!, ENVIRONMENT: 'production' },
  routes: [
    { key: 'pages', contentType: 'Page', field: 'slug', hasPage: true,
      dynamic: false, defaultBasePath: '' },
    { key: 'products', contentType: 'Product', field: 'slug', hasPage: true,
      dynamic: false, defaultBasePath: 'products', tenantMapping: true },
  ],
} satisfies RakunBootstrapOptions

// Personal-only installation; omission of tenants has the same behavior.
rakunBootstrap({ ...configuration, tenants: { enabled: false } })
await ensureRakunInitialized()
```

For an organization installation, replace the last two lines with:

```ts
rakunBootstrap({ ...configuration, tenants: { enabled: true } })
await ensureRakunInitialized()
```

With an authenticated global manager client, create Acme using
`manager.tenants.create` and a ceiling containing `content.Product.own`,
`content.Product.readAny`, `content.Product.transfer`, `tenant.roles.manage`,
`tenant.members.manage` and `tenant.routes.manage`. The actor needs global
`tenants.create` and `tenants.ceiling.configure`. Invite existing users into local
roles; each user explicitly accepts their invitation in Personal. Merely enabling
tenants creates no organization, role, membership or public listing.

Create and publish the normal Page at `/products`, including its language
assignments. In Acme, a client bound to that tenant can configure the listing:

```ts
// tenantClient is authenticated and bound to Acme; IDs come from
// manager.tenant.routes.list, not route keys or URL strings.
await tenantClient.request('manager.tenant.routes.save', {
  routeId: productsRouteId,
  pageId: productsPageId,
  slug: 'acme',
})
```

The normal `/products/` page can aggregate published products; `/products/acme/`
reuses it with Acme's public context. Acme details become
`/products/acme/<product-slug>/`. For a route that shares the normal URL namespace,
save a mapping with only `routeId` (or `id`, `expectedRevision` and `routeId` when
editing). Its details use `/products/<product-slug>/` and must have unique final
URLs. Neither configuration creates separate tenant website metadata.

Manager HTTP requests select a space with `x-rakun-tenant: <tenant ID>`.
Omitting the header selects Personal. Framework-neutral hosts and server commands
can pass `RakunRequestContext.tenantId`. A supplied context ID takes precedence
over the header. Each entry resolves the current account, membership, local
role and ceiling from MongoDB. Global and other-tenant permissions are never
combined with a local role. An existing command cannot switch space through a
nested operation.

Browser SSE subscriptions select the organization with the `tenantId` query
parameter because native `EventSource` cannot send custom headers. Explicit
request context and `x-rakun-tenant` take precedence over that query parameter.
Each connection contains topics from one space only; core resolves current
membership and authority and rejects topics from another space. Omitting all
space selectors subscribes in Personal.

Manager operations and exported domain commands establish this context
automatically. For application-owned manager handlers, use
`withManagerSpace(ctx, async scopedCtx => ...)` from `@rakun-kit/core`. Use its
`scopedCtx` for authorization. ORM queries, related reads, counts, bulk writes
and ID lookups then narrow to that space and its effective permissions. These
helpers are server-only. Public web queries and trusted ORM calls outside a
manager context remain application-controlled; they do not establish a manager
permission scope. Public web operations establish the independent publication/tenant
query context described below; trusted ORM calls outside either context retain
application-controlled access.

`tenantId?: string` is persistence metadata, separate from
`owner: { type: 'user' or 'tenant', id: string }`. Absence means Personal.
`tenantId`, `owner` and `_editorialRoleId` are reserved metadata, not content
fields. Generic saves, dotted/bulk updates, collaboration, history and live
backup restores cannot move a document or change its owner. Tenant creation
starts with the organization as owner and the actor as author. Variants share
the family's space, owner and original author; independent copies start a new
family in the active space.

`own` permits the owning user or an authorized member managing tenant-owned
content. Another user's ownership still requires the corresponding `*Any`.
Every `*Any` is limited to the active space. Registered owned types need explicit
content permissions for tenant use; a hidden type can configure `permissions`
with its resource name. Permissionless owned types are unavailable in tenant
manager contexts. Related documents, files, posters, folders and managed links
must resolve inside the same space and be readable by the actor.

## Authority and operation contracts

The hidden built-in entities are `Tenant`, `TenantRole`, `TenantMembership` and
`TenantInvitation` and `TenantRouteMapping`, exported through `/internal-content-types`. Manage authority
through the operations below; generic manager CRUD cannot access these entities.
Global user and role records remain separate from local roles. Local role listing
is available to role administrators and member administrators so the latter can
assign an existing role without gaining permission to create or change roles.

| Permission                  | Scope and purpose                                                                  |
| --------------------------- | ---------------------------------------------------------------------------------- |
| `tenants.create`            | Global: create organizations and list their administration records.                |
| `tenants.ceiling.configure` | Global: preview and apply ceilings. Also needed on creation.                       |
| `tenants.delete`            | Global: delete an empty organization.                                              |
| `tenants.accessAny`         | Global: enter an organization without membership, with its ceiling as the maximum. |
| `tenant.members.manage`     | Local: invite, revoke and assign existing members' local roles.                    |
| `tenant.routes.manage`      | Local: configure mappings to application-approved public routes.                  |
| `tenant.roles.manage`       | Local: manage roles within the ceiling.                                            |

A cross-tenant operator who is already a member uses that membership's role.
The global admin-role shortcut never activates for a local role, even if its
stored name is `admin`. Global authority operations recheck the account's global
role, including when invoked from an active tenant space.

The ceiling accepts owned-content permissions, local membership/role/route permissions,
review permissions, schedule/job permissions and application-declared custom
permissions outside reserved `content`, `system` and `tenants` namespaces. It
excludes global account, configuration, backup and database-administration grants.
Tenant contexts cannot use raw ORM database access, backups or migrations.

Contracts are included in `@rakun-kit/core/manager`, with schemas in `/contracts`.
The generic manager client can call them without adapter-specific routes:

| Operation                                    | Input / outcome                                                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `manager.spaces`                             | Enabled state, active `permissions`, separate `globalPermissions`, tenant `availablePermissions`, and authorized organizations with `id`, `name`, `ceiling`, `revision`, and effective `permissions`.                                                          |
| `manager.tenants.list`                       | Global administration summaries; requires any of create, ceiling configure or delete authority.                                                                                                      |
| `manager.tenants.create`                     | `name`, `ceiling`, `initialRoleName`; provisions the creator's initial membership.                                                    |
| `manager.tenants.delete`                     | `tenantId`; requires no content, media, folders or templates in the space.                                                            |
| `manager.tenants.ceiling.preview`            | `tenantId`, `ceiling`, `expectedRevision`; returns affected role IDs, optional display names and removed permissions.                                         |
| `manager.tenants.ceiling.apply`              | Same input plus the preview's `affectedRoles`; rejects stale revisions or impact.                                                     |
| `manager.tenant.routes.list/save/delete`     | Active tenant: available detail routes, reusable published pages and revision-checked mappings.                                      |
| `manager.tenant.roles.list/save/delete`      | Active tenant; save accepts optional `id`, `name`, `permissions`. Delete rejects roles used by active members or pending invitations. |
| `manager.tenant.members.list/setRole/revoke` | Active tenant; role changes require an existing active member.                                                                        |
| `manager.tenant.leave`                       | Revokes the caller's membership without requiring a management permission.                                                            |
| `manager.tenant.invitations.list`            | Local member administrators can inspect invitations in the active tenant, including safe account/role/organization display names and status. |
| `manager.tenant.invitations.inviteAccount`   | Local member administrators invite an existing account by exact `email` and local `roleId`; does not expose a global user directory. |
| `manager.tenant.invitations.create/revoke`   | Active tenant; creation accepts existing `userId` and local `roleId`.                                                                 |
| `manager.invitations.list/accept`            | The current account's invitations; acceptance takes an invitation `id`.                                                               |

Invitations expire after seven days. They target existing accounts, are visible
in the manager's Personal → Spaces inbox and through the API. They do not send
mail or implement registration. Acceptance is
explicit and rechecks the inviter's current membership/authority, target role,
organization and expiry. Revocation and leaving invalidate prior invitations,
including those backing accepted memberships, so a delayed write or retry cannot
restore access. A new invitation is needed to rejoin.

A ceiling cut revokes permissions immediately and then trims stored roles. Its
revision and removed-grant ledger also cover concurrent saves and interrupted
trimming. Raising the ceiling never restores old grants; an authorized role save
must grant them again. If trimming fails after the cut, access is already
restricted. Preview/apply again with the current revision to finish trimming.
Administration, invitations, membership outcomes and ceiling phases emit safe
persistent events alongside automatic API error and mutation auditing. Names,
content, credentials and invitation payloads are not copied into those events.

## Built-in manager workflows

`ManagerBrowserApp`, `ManagerRuntimeApp` and `ManagerAppProvider` resolve the
current spaces and effective grants before rendering authenticated content.
Spaces are remembered per account, manager base path and browser tab; stored IDs
are validated against fresh server authority. Selecting another active space
confirms discarding unsaved forms and selections and opens its dashboard.

Personal → Spaces shows incoming invitations and authorized global organization
administration. Within an organization, Spaces manages local roles, members and
sent invitations, plus public route mappings for authorized route administrators. Ceiling changes always preview removed permissions by role,
then apply the confirmed impact with its expected revision. Deleting roles,
revoking membership, leaving and deleting organizations use explicit confirmation.
Server guards remain authoritative for stale revisions, roles in use and nonempty
organizations.

“Create in” defaults to the active space and offers only destinations with the
content type's effective `own` grant. Changing destination resets the creation
form and its media/relation/template context. The active manager space switches
after successful creation to open the result. Personal ownership starts with the
actor; organization ownership starts with that organization. `createdBy` remains
the actor. Existing content cannot be moved or reassigned through this selector.

The manager refreshes authority on focus, every ten seconds and after authority
mutations. Permission changes replace the affected UI state; loss of membership
returns to Personal. API requests recheck authority immediately, independently of
that UI refresh interval. A transport outage preserves a previously authorized
local editing session; it does not permit server mutations without authorization.
Space changes use separate query caches, media picker
providers and form state; collaboration persistence, presence and realtime topics
also include the space. Content lists and editors distinguish owner and author.
Custom transports must honor the request's `tenantId` and `headers`; see the
manager manual for `createSpaceManagerClient` and cache integration.

Media preparation includes `x-rakun-tenant` in its returned upload `headers`
when a tenant is active. Binary upload clients must forward the prepared headers,
in addition to the signed upload token; both context and actor are checked before
consuming or storing the file. The built-in upload/replacement helpers do this.

## Editorial state, files and deferred work

Reviews and policies use the active space and its local role IDs. The persisted
`_editorialRoleId` records the role used for an edit, independently of ownership
and current membership. Departure, role changes or missing accounts do not erase
that role's policy or a pending blocking requirement. Candidate reviewers require
current local membership and effective document permissions. Internal policy
relations retain their existing logical role-reference shape; local role IDs
resolve against `TenantRole` in a tenant context.

History, comments, favorites, notifications, previews, locale assignments and
templates carry the same scope. Template collaboration rooms are partitioned by
tenant; content rooms use their immutable document ID. Realtime topic helpers
accept an optional final tenant ID and generate space-specific topics. Custom
SSE clients must select the same space and use those topic builders. Subscriptions
and presence renewals check current authority. No manager authorization cache is
reused across requests or spaces.

Tenant preview tokens recheck their creator's access before rendering. Upload
tokens bind the actor and space; binary upload, replacement and finalization
reject tokens from another space. Account avatars must use personally owned media
without a tenant. Permission revocation blocks new private-media
URLs; already issued provider-signed URLs retain their expiry.

Core publication/withdrawal tasks store `tenantId` in their input and re-resolve
current membership, role, ceiling and document permission on execution. Event
metadata also retains its scope. Application-defined tasks must establish their
own explicit manager context when they act for a manager user.

## Standalone MongoDB and recovery

Tenant administration and ordinary content work on standalone MongoDB.
`eventSystem.enabled` retains its existing replica-set requirement. Ownership acceptance requires transactions independently of tenant activation and
`eventSystem.enabled`. Requests, tracking and limited previews work on standalone,
which reports `acceptance: false` and rejects acceptance before changing content.

Deletion and new content writes share a persisted fence on `Tenant`. An active
creation or deleted-document restore blocks deletion; a deletion fence blocks
new creations. Content checks include drafts and trash. Failed operations release
their fences in `finally`; transaction rollback also releases uncommitted fences.
A crashed standalone writer can leave `activeWrites`, and an interrupted deletion
can leave `deleting`/`deletionToken`. These fail closed with `TENANT_BUSY`.

Before clearing those bookkeeping fields through trusted administrative ORM/raw
access, stop all application writers and workers, verify the interrupted process
is gone, and inspect the tenant's content. Clear only the stale `activeWrites`
and deletion flags, then retry the original operation and restart workers. Never
expire or clear a fence while its writer could still commit. Multi-record
provisioning can also leave an empty tenant after interruption; a global tenant
administrator can delete it and repeat creation. Tenant management does not claim
a multi-document rollback on standalone deployments.

## Public routes and tenant mappings

Routes still belong to the application. Opt a detail route into mapping
administration with `tenantMapping: true`:

```ts
routes: [
  { key: 'pages', contentType: 'Page', field: 'slug', hasPage: true,
    dynamic: false, defaultBasePath: '' },
  { key: 'products', contentType: 'Product', field: 'slug', hasPage: true,
    dynamic: false, defaultBasePath: 'products', tenantMapping: true },
]
```

Publish a normal Page at `/products`. In Acme → Spaces → Public routes, select
`products`, that listing page and the segment `acme`. This stores a hidden
`TenantRouteMapping` referring to the route and page identities, rather than a
copy of the page or its URL. The local permission `tenant.routes.manage` must be
in both the ceiling and the actor's effective role. Only opted-in routes are
offered. Published personal Pages supply the reusable listing content.

The typed operations are `manager.tenant.routes.list/save/delete`. List returns
`items`, available `routes` (`id`, `key`, `contentType`) and published `pages`
(`id`, `title`). Save takes `routeId`, optional `id` and `expectedRevision` for
an edit, and either both `pageId`/`slug` or neither. A segment uses lowercase
ASCII letters, digits and internal hyphens, with at most 100 characters. Without
a page/segment, the tenant retains the normal shared detail URL. Delete takes
`id` and `expectedRevision`; removing a segmented mapping is rejected if the
resulting shared detail URLs collide. Generic manager CRUD cannot change mappings.
Mapping mutations and API errors retain persistent auditing; domain outcome events
include only mapping/tenant identifiers.

| URL | Public result |
| --- | --- |
| `/products/` | Original page; its public queries can aggregate all organizations and personal publications. |
| `/products/acme/` | Same page, with Acme's public query context. |
| `/products/acme/red-table/` | Acme's detail. |
| `/products/beta/red-table/` | Beta's independent detail with the same slug. |
| `/products/red-table/` | Personal detail on the normal route. |

A mapping without a segment shares the normal detail namespace; actual URL
collisions still fail. A directly mapped detail is rooted at the selected listing
page and segment. Unmapped descendant routes follow their parent's derived URL.
Language assignments and parent locale variants determine the actual pages and
paths. A contextual locale is unavailable when its base listing locale is not
published/assigned. Changing a listing slug, language assignment, base route or
mapping rebuilds the derived map and invalidates previous and current paths.
Final URL validation includes pages, contextual listings and all detail types.
Concurrent conflicting commands roll back together when durable events are enabled.
Standalone mode retains the existing inline-command guarantees: preflight checks
reject known mapping collisions before writing; database/infrastructure failures
are not a multi-document transaction. After an interrupted rebuild, correct the
configuration and run `manager.regenerateRoutes` before resuming public traffic.

Inside web hooks and custom `web.*` operations, `getPublicContext()` from
`@rakun-kit/core` exposes the selected `tenantId`. Hooks also receive
`context.route.tenantId`; page `info.publicTenantId` exposes the public context
separately from the source document's `tenantId`. Normal ORM reads in this context
apply publication and space predicates before projection, counts and pagination.
Shared requests aggregate publications; a tenant request narrows those queries to
that tenant. The shared listing's template and referenced modules keep their own
space, while dynamic queries and module hooks use the public route context.
Shared global layout defaults remain available on tenant details. Per-document layout
overrides are authorized through the source document, retain its space, and cannot
select another space's modules. Deleting the source clears those overrides. Private
files and unpublished related documents are not exposed.

Public context never creates a manager actor or expands manager permissions.
`withPublicContext({ tenantId }, () => ...)` supports trusted application queries;
manager predicates still apply if a manager operation is already active. Exported
`getPublicContext`/`withPublicContext` are server APIs, not browser imports.

### Domains, explicit scope and caches

`web.page` accepts an optional public `tenantId`; the public API also recognizes
`x-rakun-public-tenant`. This is independent of the authenticated manager's
`x-rakun-tenant`. Unknown tenants fail closed. Explicit context cannot select a
route belonging to another tenant. Configure an application/domain resolver when
needed:

```ts
tenants: {
  enabled: true,
  publicContext: ({ headers }) => {
    const host = headers?.['x-rakun-public-host'] ?? headers?.host
    return host === 'acme.example.com' ? { tenantId: acmeId } : undefined
  },
}
```

The application owns the domain-to-tenant lookup and any proxy trust policy.
Next's web helpers forward the frontend host as `x-rakun-public-host`; a separate
frontend can instead pass an explicit tenant. With a resolver, `web.staticPaths`
returns no static paths and pages render dynamically, because the same pathname
can have different public contexts. Explicit tenant requests also bypass automatic
path caches. Without a resolver, mapped URLs are distinct static-generation and
cache identities. Do not memoize application queries by pathname alone: include
the public tenant (or a shared marker), locale and query arguments.

Sitemap and static paths include contextual listings and details. Canonical and
alternate links keep the listing identity distinct from its contextual aliases;
ordinary links to the original page do not accidentally select another tenant.
Mapping changes use existing slug-redirect approval rules. Generated route-change
redirects never override a newly occupied live URL. Explicitly configured manual
redirects keep their existing precedence. Configure normal path revalidation for
Bun/Next and external frontends; durable delivery retains retries after commit.
A separate frontend still owns its rendering and metadata. No tenant website,
SEO settings, home page or language configuration is provisioned automatically.


## Accepted ownership changes within a space

Ownership changes work with tenants enabled or disabled. They preserve the space,
all publication states, original authorship, history, comments, schedules, review
revisions and `_editorialRoleId`. For moves between spaces, use the explicit destination described below. Omitting
it retains this same-space behavior.

Every ownership-capable type with a permission resource generates
`content.<resource>.transfer`, separately from `own`. Resource aliases use the
same `permissions.resource` as its other grants; server code can call
`getOwnershipTransferPermission(contentType)` from core. Types with
`permissions: false` cannot be transferred through the manager. The sender needs
this grant and current edit permission (`own` for its owner or `updateAny`) for
every variant in the family. The recipient needs `transfer` and `own` at
acceptance. Within organizations these grants must be in the local role and
ceiling. A user recipient must be an active, accepted member of that organization;
a tenant recipient must be the current organization, accepted by an authorized
member. Global cross-tenant access does not make somebody a receiving member.
The sender may also explicitly accept for the receiving organization when they
meet those requirements. Authorized administrators can propose transfers from
content owned by departed members or the technical Unknown user.

Typed operations use the immutable active manager space. Same-space transfers
use that space at both ends; moves use the source outbox and destination inbox:

| Operation | Input and behavior |
| --- | --- |
| `manager.transfers.capabilities` | Returns `{ acceptance, types }`; `types` lists source-transferable type names under current authority, including hidden media/folder types. `acceptance` comes from MongoDB topology. A replica set or compatible cluster is required, even with durable events disabled. |
| `manager.transfers.request` | `{ id, contentType, documentId, recipient: { type: 'user' or 'tenant', id } }`. `id` is a client-generated 24-character hexadecimal identity retained across retries. Proposes the complete saved family; does not change content. |
| `manager.transfers.list` | `{ before?, limit? }`, default 30 and maximum 100. Returns `{ items, nextCursor? }` for sent/authorized incoming proposals in this space. Continue with `before: nextCursor`; authorization can produce an empty page that still has a cursor. |
| `manager.transfers.get` | `{ id }`. Returns `{ proposal, documents, canAccept, canCancel, canDecline }`. The bounded authorization covers this proposal only, without ordinary source reads or history access. |
| `manager.transfers.accept` | `{ id, version }` using the exact reviewed proposal token. Rechecks source and destination accounts, roles, membership, invitations, ceiling and all saved variants. Retries of the same accepted identity return that outcome. |
| `manager.transfers.cancel` | `{ id }`, requester only. Leaves content unchanged. |
| `manager.transfers.decline` | `{ id }`, authorized recipient only. Leaves content unchanged. |

A proposal summary contains `id`, `contentType`, `familyId`, optional `tenantId`,
`requestedBy`, `sourceOwner`, `recipient`, `documentIds`, `version`, `status`,
`createdAt` and optional `acceptedBy`/`resolvedAt`. Statuses are `pending`,
`accepted`, `invalidated`, `cancelled` and `declined`. Reusing an identity for a
different package/recipient is rejected. Submit a new identity after invalidation.
No automatic expiry, account registration or email notification is introduced.
Recipient selection uses an existing user ID; no global user directory is exposed.

The preview returns sanitized saved values and embedded modules without invoking
hooks or populating references to additional source records. Password/secret fields
are removed. A proposed media record can resolve its own file/variants; referenced
posters and other records are not expanded. Provider-signed private URLs retain
their existing expiration behavior. Pending proposals store identifiers and a
fingerprint rather than copies of source content/history. Stale/resolved proposals
return no content, preventing access to a later, unreviewed version.

ORM edits, creates, deletes, bulk writes and history restoration invalidate affected
pending families, including changes to locale assignments. Preview and acceptance
also fingerprint the whole current family and assignments, detecting trusted raw
imports. Acceptance changes all live variants and its outcome/audit record in one
MongoDB transaction. Competing proposals are invalidated in the same commit;
concurrent retries converge on the committed outcome. All outcomes retain safe
persistent domain events alongside automatic API failure and mutation events.
Audit data contains resource identifiers, never content snapshots or private causes.

Ownership writers use `RakunOwnershipWriteFence` records keyed by content type.
Acceptance requires an empty `activeWrites` set and writes that fence transactionally,
so newly inserted variants cannot race acceptance. Ordinary edits still work on
standalone. A crashed standalone writer may leave a token: stop all writers/workers,
verify the process is gone and inspect the interrupted write before clearing only
its stale token. Never expire a token while a writer might still commit. Account
deletion similarly uses `ManagerUser._ownershipDeleting`; after quiescing writers,
verify the account/content state before clearing an interrupted deletion flag.
Authority records have an internal `_transferFence` counter to serialize permission
changes/deletion with acceptance; it is bookkeeping, not a content revision.
Trusted raw writers/imports must quiesce transfers; raw MongoDB writes bypass ORM
fences. Realtime notifications after commit are advisory, can be retried by repeating
acceptance, and do not affect the committed outcome. Same-space ownership changes perform no external file copies or public cache
invalidation. Moves use the preparation and delivery process below. Neither
workflow sends mail automatically.


With an application-supplied `eventLog.adapter`, the local transactional record
also acts as a retryable projection source. Delivery to that adapter happens after
commit using the required deduplication key. Failures leave
`RakunEventLog._transferAuditPending` set and do not repeat or undo ownership.
Each subsequent `manager.transfers.*` operation retries up to 100 pending records;
ordinary standalone invalidations also attempt delivery immediately. After an
adapter outage, call `manager.transfers.capabilities` until pending records have
drained, or keep the manager transfer screen open. Do not clear pending flags to
hide a delivery failure. The default MongoDB event log needs no projection.


## Accepted moves between spaces

Use `manager.transfers.request` in the source space with an explicit
`destinationTenantId`: an organization ID or `null` for Personal. Omission
preserves the source space. Personal → organization, organization → Personal
and organization → organization all require explicit acceptance in the
**destination** space. A tenant destination must also be the tenant recipient;
a Personal destination must have a user recipient. The sender needs no access
to the destination. The receiving user needs current membership where applicable,
plus `own` and `transfer` for every included persisted type. The sender needs
edit and `transfer` for every source family and dependency. Both ends are
rechecked and serialized against authority changes during acceptance.

```ts
// Source-bound authenticated client: a personal document moving to Acme.
const proposal = await sourceClient.request('manager.transfers.request', {
  id: requestId, // Retain this identity across transport retries.
  contentType: 'Product',
  documentId,
  recipient: { type: 'tenant', id: acmeId },
  destinationTenantId: acmeId,
})
// A separately authenticated, Acme-bound receiving client reviews get({ id })
// and explicitly accepts { id: proposal.id, version: proposal.version }.
```

The summary adds `destinationTenantId` and `manifest` for moves. Each manifest
entry has `contentType`, `sourceId`, `destinationId` and `action` (`move` for the
root family, `copy` for dependencies). Destination IDs are stable across retries.
`get.documents` previews the destination values for the **whole** package,
including new IDs, remapped references, draft state, sanitized embedded values
and private prepared media URLs. It does not expose source comments, history,
editorial roles or internal decisions. Incoming proposals appear only in the
receiving space; the sender's outbox remains in the source space. A sender who
is also an authorized recipient may switch spaces and explicitly accept.

The graph includes all saved variants of every included family, relation-shaped
references, schema-declared `ContentReference` IDs, internal route links, module
references, embedded/translated values, RichText image `mediaId`, video
`posterMediaId`, media folders and
folder parents. Source shared-template modules are materialized in copied
content, retaining page-specific ordering; changing a source template invalidates
the proposal. Destination shared templates remain independently configured.
The graph never silently copies system configuration under a content grant.
Unregistered, missing, foreign-space or unauthorized dependencies fail closed.
Replace such references in the source before submitting again.

Inbound references outside the moving root family block the move, including
links from copied dependencies that will remain at source, saved templates,
route mappings and per-document layout overrides. Remove or replace them first;
there is no automatic source rewrite or placeholder. Nonempty gallery folders
therefore require resolving their remaining inbound references before moving the
folder itself. Copied folder paths use `transfers/<proposalId>/<sourcePath>` to
preserve relative hierarchy without colliding with existing destination paths.

The bounded package supports at most 100 persisted documents (including all
variants), 100 distinct file objects, 32 MiB per object and 128 MiB total binary
content. An oversized package is rejected completely. Media copies include the
original, preview, responsive sizes and video sources; referenced posters have
their own media records in the manifest. The storage adapter must support trusted
reads through `readObject` or an absolute signed storage URL, plus the normal
`headObject`, `putObject` and `deleteObject` methods. Official local and S3
adapters already provide these methods. Preparation uses private, content-addressed
staging keys and private preview URLs. Destination media preserves the source's
public/private access mode. Private files keep signed reads; public destination
keys are populated only after acceptance commits, through the retryable effects
handoff. A delivery outage may leave accepted public media temporarily unavailable;
recovery retries pinned staging bytes without repeating the move. RichText image
previews use staging URLs and saved destination images use destination URLs.
Original shared files and dependency records are retained. RichText image nodes
receive the copied media ID and a prepared private URL; provider-signed URLs keep
their normal expiry behavior. Arbitrary external URLs and application text are
not inferred to be CMS references or rewritten.

Requests prepare private binary copies before exposing a pending proposal.
Fingerprints cover the complete family/dependency graph, locale assignments,
source templates and binary hashes. Source/dependency edits and lifecycle changes
invalidate the proposal; preview/acceptance additionally detect raw changes,
new inbound references and changed file bytes. Transient storage failures keep
the request pending so it can be retried. Prepared keys belong exclusively to
this workflow: applications and raw storage jobs must never overwrite them.
Acceptance verifies prepared bytes before starting MongoDB work; external object
storage is not part of MongoDB's snapshot. Trusted raw writers, imports and storage
maintenance must quiesce transfers as described for ownership fences.

Acceptance requires the existing transaction capability. It atomically inserts
new destination documents, remaps their references/locale identities, assigns
the receiver's current editorial role, creates fresh destination history where
versioning is enabled, cancels source schedules and pending occurrences, removes
source route maps/locale assignments, and retires the source root family. Every
received document is a draft, with preserved original authorship; publication
must go through destination policies and new approvals. All supported reference
writers are fenced during the commit, preventing a concurrent ORM writer from
creating a new inbound reference during the source check.

Original history, comments, review decisions and collaboration identities retain
their original source IDs and space; none is attached to destination IDs. The
private `RakunMovedContent` collection retains source snapshots with their
original space, ownership and transfer identifiers. It has no generic manager
CRUD/preview operation. Retired IDs cannot be recreated through ordinary creation,
variant creation, history restore or backup restore, preventing old schedules or
URLs from reviving the moved content. These archives require normal protected
backup/retention handling; they are not public content or a receiver history API.

### File preparation and external-effect recovery

`RakunTransferPreparation` journals each planned private key **before** its put.
Preparation failures leave the source unchanged. Repeating the same request ID
and unchanged package can retry preparation. If the package changes, submit a
new ID. Concurrent preparation writes can only put the same bytes under a
content-addressed key. Active-writer tokens prevent cleanup from racing uploads
or proposal creation. After a process crash, stop all transfer writers, verify
the interrupted process cannot resume, inspect its journal/proposal and clear
only that stale `activeWrites` token. Never expire a potentially live token.
This is the same administrative quiescence rule as ownership-write fences.

Each `manager.transfers.*` operation attempts cleanup of up to 100 orphaned or
terminal preparations and retries pending post-commit effects. Pending proposals
and accepted copies are excluded from cleanup. Cleanup deletes only journaled
private destination keys, checks live Media references, and never deletes source
keys. Failures retain the journal for a later retry; `cleaned` journals are safe
identity/recovery records. Drain recovery with repeated
`manager.transfers.capabilities` calls after an outage. There is no independent
transfer cleanup worker, automatic expiry or mail delivery in this delivery.

The accepted proposal atomically stores `_moveEffectsPending` and affected source
paths. After commit, the handoff emits normal `RoutesChanged` and
`RealtimeInvalidated` events. Durable mode persists subscription jobs with the
existing executor retries; inline mode attempts reactions immediately and retains
the marker on failure. A crash between delivery and clearing the marker can
repeat idempotent invalidations. Neither mode repeats the move or file copies.
A cache provider outage can temporarily serve an old cached response until this
handoff succeeds; MongoDB routes and source content have already been retired.
Inspect the existing executor backlog for failures after a durable handoff.
Persistent safe file-attempt/outcome, cleanup and effect-outcome events supplement
the automatic API-error/mutation audit and the accepted transfer record.

## Upgrade, imports and disaster recovery

1. Stop manager/API writers, schedulers, transfer preparers and executors. Take a
   consistent database backup and preserve the matching media objects. Keep the
   previous application/configuration available for recovery. Do this before
   changing ownership data or activating tenants.
2. Deploy and await `ensureRakunInitialized()` before serving requests. Ownership
   migration runs on standalone and replica sets, preserves original authorship
   and existing ownership, and resumes missing assignments after failure. Verify
   each registered owned collection has no missing/null owner. Enabling tenants
   leaves existing documents personal. Reserved technical-identity collisions
   require resolving the unrelated record before retrying initialization.
3. Check current ceilings, accepted memberships and per-type grants. Exercise a
   personal user, a member of both organizations and an explicit
   `tenants.accessAny` operator. Global `*Any` does not grant organization access;
   tenant ceilings still constrain the global operator.
4. On standalone, keep durable events disabled. Tenant management, content,
   mappings, requests and previews work, while `manager.transfers.capabilities`
   reports `acceptance: false`. Use a replica set/compatible cluster for
   acceptance, even with durable events disabled. Configure workers separately
   when enabling durable reactions; there is no silent transaction fallback.
5. After a restore/import, validate family ownership/space, content references,
   local role ceilings and media availability before resuming writers. Trusted
   legacy raw imports must run `runOwnershipMigration(dbService)` from core while
   transfers remain stopped. The backfill supplies missing owners; it is not a
   validator/repair tool for arbitrary cross-space references or forged metadata.
   Rebuild derived routes with `manager.regenerateRoutes` and invalidate host
   caches before allowing public traffic.

The built-in CMS backup adapter snapshots registered content collections. It
does not snapshot every private runtime collection, storage object, custom audit
adapter or collaboration store, and its restore is not a multi-collection
transaction. It preserves live ownership/scope/family metadata, restores deleted
variants under current family authority, advances versioned revision identities
and rejects retired source families or removal of current owners/tenants needed
by content, templates or pending transfers. Keep writes stopped throughout the
preflight and restore; these checks are not a concurrent-transfer lock.

For disaster recovery use a consistent **whole database** backup, including
`RakunMovedContent`, `RakunTransferPreparation`, `RakunOwnershipWriteFence`,
`ContentTransfer`, `RakunEventLog`, event/job/schedule collections and the matching
media keys. Retired-source tombstones, accepted outcomes, prepared object keys
and pending handoffs must stay together. Restoring only old content or deleting
tombstones can resurrect moved sources; restoring only old proposals/journals
can lose the reviewed package or cleanup ownership. Do not mix recovery snapshots
from different points in time. Custom storage/audit/collaboration systems require
their corresponding provider backup and retention procedures.

After a crash, inspect the interrupted operation while writers remain stopped.
Clear only verified stale ownership/preparation `activeWrites` tokens and
`ManagerUser._ownershipDeleting` flags as described above; never expire a token
belonging to a process that may resume. Retry interrupted initialization or the
same unchanged request identity. Drain bounded cleanup, audit projection and
post-commit handoffs by calling `manager.transfers.capabilities` repeatedly;
inspect durable executor jobs after handoff. Preserve accepted destination files
and source originals. External cache/storage/audit failures do not undo a MongoDB
commit, and idempotent invalidations can repeat during recovery.

To disable tenants, first move/delete registered organization content, media,
folders and templates and resolve pending transfers at both ends. Startup rejects
disabling while those links exist. Organization configuration and historical
records may remain retained under their original scope; disabling does not turn
them into Personal records or grant access to source history.
