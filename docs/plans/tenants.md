# Rakun tenants and transferable ownership

Design decisions and phased implementation plan for optional tenants and
transferable content ownership in Rakun.

## Status

The functional model below captures the agreed requirements. Deliveries 1–7
are implemented: explicit ownership, migration, the optional tenant domain,
core manager isolation, built-in manager space workflows and contextual public
routes, accepted ownership changes within one space and dependency-package moves
between Personal and organization spaces are available. Delivery 7 completes
integration and compatibility checks and documents activation and recovery.
Production activation remains an explicit application choice and requires the
deployment prerequisites documented in the installed tenant manual.

Field names, operations, permissions, and events are defined by the implemented
contracts and source manuals. URL examples illustrate the agreed behavior.

## Decision summary

- Add `owner` to core and use it to resolve `own` permissions.
- Keep authorship separate from ownership and the content's space.
- Add tenants as an optional core capability, disabled by default.
- Treat a tenant as an organization within the application. Multiple
  organizations can share a website, catalog, and public queries.
- Separate a user's global permissions from their role within each tenant.
- Set a permission ceiling for each tenant; its roles grant that maximum or
  less.
- Choose a personal or organization destination when creating content.
- Allow tenants to map to existing pages/routes, with an organization slug
  where appropriate.
- Require a request and acceptance to transfer ownership or move content
  between spaces.
- Migrate existing data and reserve a technical `Unknown` user for legacy
  content whose owner cannot be recovered.

## Architecture and domain

### Integrated core and optional capability

`owner` will be a core concept, available without tenants. Applications will
explicitly enable the tenant capability through configuration.

An integrated capability was chosen because it changes existing authorization,
queries, media, reviews, and routes. Current plugins can contribute entities,
operations, permissions, and screens, but they do not provide an extension point
that can fully replace these authorization rules.

Application code will continue to define the available content types and
routes. The manager will administer tenants, their limits, members, roles, and
route mappings. Creating an organization will not require editing code.

### Owner, space, and authorship

| Concept | Meaning |
| --- | --- |
| `owner` | A single owner: a user or a tenant. Ownership can be transferred. |
| Space | A scope without a tenant or a specific tenant. Stored separately from `owner`. |
| `createdBy` | Identifier of the user who created the content. Preserves original authorship. |
| Editing and audit metadata | Identify who edits, requests, accepts, or performs other actions. |

Content can belong to the Acme space and be owned by Acme or a user. Changing
its owner from Ana to Luis within Acme preserves the space. Moving it from Acme
to Beta changes its space and destination owner.

A tenant owner must match the tenant of that space. Within Acme, ownership can
be assigned to Acme or an authorized Acme member. If that member later leaves,
they retain ownership until it is transferred, but lose access derived from
their membership.

The model will apply to editorial content and media. Folders and other gallery
operations must respect the same scope and applicable ownership checks. Users,
roles, logs, and system configuration will retain their specific rules; `owner`
will not be added indiscriminately to every internal record.

Variants in a content family, including translations, will share their space
and owner and will be transferred together.

### Users, memberships, and roles

An account can have personal content and belong to multiple tenants. It will
have one global role and one role for each membership.

| Ana's scope | Example role | Access |
| --- | --- | --- |
| Global | Standard user | Granted global capabilities and content without a tenant. |
| Acme | Administrator | Permissions granted within Acme's ceiling. |
| Beta | Editor | Permissions granted within Beta's ceiling. |

Each tenant will manage its own roles. Changing Editor in Acme will not change
Editor in Beta. Reusable templates may help create those roles.

Authorizing an action on Acme content will check:

1. The content's space and the actor's access to it.
2. Acme's permission ceiling.
3. The actor's role permissions within Acme.
4. Ownership and the operation's other conditions.

Global permissions and permissions from another tenant will not be added to
Acme's permissions. Administrative access across tenants will require explicit
global privileges. Tenant roles will remain subject to their ceiling.

### Semantics of `own` and `*Any` permissions

- When the owner is a user, `own` checks that user's identity.
- When the owner is a tenant, a member with the corresponding `own` permission
  can manage that tenant-owned content.
- Tenant membership alone does not grant permissions.
- Content belonging to another owner requires `readAny`, `updateAny`, or
  `deleteAny`, depending on the action.
- Within a tenant, `*Any` permissions are limited to that tenant.
- In the scope without a tenant, global `*Any` permissions allow managing other
  users' personal content, preserving Rakun's current model.

The agreed change to `own` replaces its dependency on `createdBy` with `owner`.
Its current meaning includes creating and managing owned content. Splitting
those capabilities into separate permissions to create, edit, or delete owned
content is outside the agreed scope.

### Administration and lifecycle

- Users with specific global permissions can create tenants and set their
  ceilings through the manager. These users will not be defined through a
  hardcoded administrator list.
- Authorized tenant administrators manage members and roles within that
  ceiling.
- Joining requires an invitation accepted by the user. Membership becomes
  effective after acceptance.
- Users can leave a tenant, and administrators can revoke membership. Access
  is lost immediately.
- Lowering a ceiling first shows affected permissions and roles. On
  confirmation, those permissions are removed from the roles. Raising the
  ceiling later requires granting them again.
- Pending requests and tasks recheck permissions before execution.
- When a member leaves, tenant-owned content retains its owner. Content in the
  space owned by the departing user retains that owner until an accepted
  transfer completes.
- An administrator with the necessary permissions can initiate that transfer
  without depending on the former member.
- Deleting users who still own content and tenants with content in their space
  is blocked. Pending tenant transfers must also be resolved before deleting
  the tenant. Transferring or deleting the content is a prerequisite for
  deletion.

## Manager experience

An active-space selector will offer Personal, Acme, Beta, and other authorized
spaces. Listings and actions will respect the selected scope and effective
permissions.

The Personal scope will show authorized content without a tenant: the user's
own content with `own`, and other users' content where global `*Any` permissions
allow the action.

Creation will show a visible “Create in” selector, with the active space
preselected and authorized destinations available.

| Selected destination | Initial space | Initial owner |
| --- | --- | --- |
| Personal | Without a tenant | Creating user. |
| Acme | Acme | Acme. |
| Beta | Beta | Beta. |

Personal creation permission does not grant permission to create in Acme.
Offering Acme as a destination requires checking its ceiling and the user's
membership. `createdBy` always identifies the user performing the creation.

If content is created in another space, the manager switches to the selected
space to open it. Subsequent ownership changes use the transfer workflow.

## Public website and route mappings

### A website shared by multiple organizations

Manager isolation is compatible with a public catalog combining published
content from all tenants. A normal products page or featured-products query can
show products from multiple organizations.

A tenant does not imply creating an independent website with its own SEO, home
page, languages, or metadata. The application retains its website configuration.
When another website uses a different domain and consumes the manager/API, that
frontend can determine its own routes and metadata.

A public tenant context can be resolved through a domain, subdomain, prefix, or
fixed application configuration when needed. This is compatible with shared
routes and aggregate public queries. Public scope must be explicit and must
not expand manager permissions.

### Mappings configured per tenant and route

The developer defines the available pages/routes. Tenant configuration can
associate one of them and set an organization slug. The mapping is configured
per route or content type.

Example using a normal page at `/products`:

| URL | Result |
| --- | --- |
| `/products` | Normal page that can show products from all tenants. |
| `/products/acme` | The products page reused with Acme's context and filter. |
| `/products/acme/red-table` | An Acme product detail page. |
| `/products/beta/red-table` | A Beta product detail page. |
| `/products/red-table` | A personal product using the normal route. |

Creating the tenant and its mapping enables the contextual listing and details
under that segment. The mapping references the existing page/route so it follows
changes to its base URL.

A tenant can use its own segment for products and a shared route without a
tenant segment for articles. Each mapping determines that behavior.

Uniqueness is checked against the resulting URL. Slugs can repeat when they
produce different URLs. Collisions between detail pages, pages, and organization
segments must be detected: `/products/acme` cannot represent both a personal
product and Acme's listing.

The agreed model has one detail page per product. A single product page with
offers from multiple tenants is outside the agreed model.

## Ownership transfers and moves between spaces

### Two operations requiring acceptance

| Operation | Example | Effect on space |
| --- | --- | --- |
| Change owner | From Acme to Ana, or from Ana to another authorized Acme member. | Preserves Acme. |
| Move between spaces | From Personal to Acme, Acme to Personal, or Acme to Beta. | Changes to the destination. |

Both require a specific transfer permission in addition to permission to edit
the content. `own` alone does not grant transfer permission.

The sender must be authorized at the source and the receiver at the destination.
These are the authorizations of the actors at each end; the receiver's
authorization does not grant the sender access to the destination.

When moving to an organization, the destination owner is that organization.
When moving to a personal destination, the owner is the recipient user.

### Request and acceptance

- A pending request preserves the source space and owner.
- It does not incorporate or publish content at the destination before
  acceptance.
- The receiver gets a preview limited to the proposed package, even without
  general access to the source space.
- When the recipient is a user, that user accepts with the transfer permission
  applicable to the destination scope.
- When the recipient is a tenant, a member with transfer permission for the
  included types within that tenant accepts.
- The same person can request and accept if authorized at both ends. Acceptance
  remains explicit in that case.
- Permissions, memberships, the ceiling, and content state are checked again
  at acceptance.
- Acceptance applies to a specific version of the package. Editing may
  continue, but changes to proposed content invalidate the request and require
  submitting it again.

Acceptance prevents users from placing malicious content under another person
or organization's ownership without their consent.

### Variants and dependencies

Variants in a family, including translations, are transferred together. Moves
between spaces prepare a package visible to both parties:

- Embedded modules travel with the document.
- Necessary images and files are copied to the destination, preserving
  originals that other content may use.
- References to other content require including an authorized copy or
  replacing the reference.
- References that would break at the source must be resolved before executing
  the move.
- The receiver accepts the complete package and must have sufficient
  permissions for every included type.

Proposal validity covers included variants and dependencies, not only the root
document's revision. Acceptance must not incorporate versions or files different
from those reviewed.

### Publication, history, and review

| Aspect | Ownership change within the same space | Move between spaces |
| --- | --- | --- |
| Publication | Preserves status. | Destination is a draft and requires explicit publication. |
| Source URLs | Continue to follow the route within the same space. | Stop serving the moved content. |
| Schedules | Execution retains current-permission checks. | Previous scheduled publications and withdrawals are cancelled. |
| History, comments, and internal decisions | Remain in the same space. | Remain under source access controls. |
| Received information | Content and authorized history within the same space. | Current content, original authorship, and transfer record. |
| Approvals | Existing editorial requirements are preserved. | Destination policies apply and new approvals are required. |

### Atomicity and infrastructure

Acceptance requires MongoDB transactions, using a replica set or compatible
cluster. Changes to documents, variants, relations, and routes involved in
acceptance share a commit or rollback.

Standalone MongoDB still supports content and tenant management; accepting
transfers requires transactions. The manager and contracts must communicate
that capability before offering an executable acceptance action.

`db.transaction` is available independently of `eventSystem.enabled`. This
requirement does not itself require enabling durable events.

MongoDB atomicity does not cover file storage, email, realtime, or external
cache invalidation. The implementation must prepare external resources, support
recovery, and clean up temporary resources without deleting source resources
before commit.

## Review policies and traceability

Policies are managed per tenant and its roles. Policies in the personal scope
use global roles. Reviewer selection and all decisions respect the scope and
current memberships.

The policy depends on the role used to make the edit, separately from ownership.
Changing `owner`, deleting an account, or revoking membership must not remove
pending review requirements. Moving to another space applies its policies and
requires new approvals.

Relevant actions are recorded in the persistent event log: tenant
administration, ceiling changes, roles and memberships, invitations, requests,
and transfer outcomes. Automatic coverage of API errors and successful
mutations is preserved, adding domain events for meaningful phases or outcomes.
Records contain identifiers and safe context, without content payloads,
credentials, or internal error messages.

## Migration, compatibility, and activation

### Ownership migration

Existing documents remain without a tenant. When `createdBy` identifies a valid
user, that user becomes the initial `owner`.

Legacy documents without a valid creator are assigned to a reserved technical
`Unknown` user. This user cannot access the manager and has no permissions. An
authorized administrator can initiate transfers from those documents to real
owners.

The migration must be verifiable and resumable. Assigning `owner` must not
rewrite `createdBy` or attribute historical authorship to `Unknown`.

### Deleted users and authorship

The deletion guard prevents new content from being owned by a deleted account.
Historical references to authors deleted after transferring their content can
still exist.

Example: Ana creates a post, transfers it to Acme, and deletes her account.
`owner` remains Acme and `createdBy` retains Ana's original identifier. The
interface shows a translated label equivalent to “Unknown user” when it cannot
resolve that account.

### Enabling and disabling tenants

- Tenants are disabled by default.
- `owner` and its use in `own` work without tenants.
- Enabling tenants does not redistribute existing content.
- Disabling the capability is blocked while content remains linked to
  organizations. Those records must be resolved first.
- Content models and routes remain application-defined.
- Documentation must explain migration and the transaction requirement
  specific to transfers.

## Baseline before delivery 1

These historical facts describe the starting point. Delivery 1 replaces the
creator-based ownership checks; the remaining facts guide later deliveries:

- `checkOwnership` compares `createdBy`, but additional checks exist in
  listings, reviews, media, and the bulk-delete interface.
- Users have a single global role, with no native tenant membership.
- Review policies are integrated into core and apply when a matching policy
  exists. They do not depend on a general bootstrap flag.
- Modules can be embedded or reference shared documents.
- Editorial/locale variants are separate documents. Translatable fields can
  also contain translations inside the document.
- Current duplication preserves shared references; it does not itself
  implement an independent copy between spaces.
- Current dependency discovery is not a complete graph. Specific links, such
  as video posters, need their own handling.
- Current public routes use a global path. URL generation, language
  assignments, and indexes need to account for the new context and collisions
  between shared and segmented routes.
- History is stored separately, linked by type and identifier. Moving content
  must not expose source history to the destination.
- Scheduled tasks already check current permissions and publish saved
  content. Integration must preserve those guarantees.
- Current migrations do not automatically define the meaning of new fields.
  They require an explicit backfill; failure does not imply automatic rollback
  of every write.

Areas to review together:

- `core/src/lib/ContentType.ts`, permissions, metadata, and the ORM.
- `core/src/api/operations`, `core/src/schemas`, and content commands.
- `core/src/api/utils/checkOwnership.ts`, listings, and review utilities.
- Media, folders, uploads, private downloads, and file references.
- Variants, duplication, history, restores, collaboration, and previews.
- `core/src/api/utils/routes`, web endpoints, and dynamic data resolution.
- `manager-react/src/client`, permission state, and affected screens.
- Bun, Express, Next, and S3 adapters where relevant.

## Implementation plan by delivery

The sequence builds and verifies the capability cumulatively. A partial
delivery must not be presented as complete tenant support or enabled in
production before all isolation surfaces have been verified.

| Delivery | Outcome | Dependencies | Status |
| --- | --- | --- | --- |
| 1 | Explicit ownership, permissions, and migration without tenants. | None. | Implemented. |
| 2 | Tenant domain, memberships, ceilings, and core isolation. | 1. | Implemented. |
| 3 | Administration and work by space in the manager. | 2. | Implemented. |
| 4 | Shared routes, mappings, and public context. | 2 and 3. | Implemented. |
| 5 | Ownership requests and acceptance within the same space. | 1 through 4. | Implemented. |
| 6 | Moves between spaces with variants and dependencies. | 5. | Implemented. |
| 7 | Full integration, compatibility, and release preparation. | 1 through 6. | Implemented. |

### Delivery 1. Explicit ownership and migration

**Scope**

- Finalize the `owner` contract as a union of user and tenant, while tenant
  support remains disabled.
- Add it to editorial content and media, preserving authorship.
- Centralize ownership resolution and replace all creator-based `own` checks,
  including listings, reviews, media, and affected UI.
- Set the initial owner on creation and define metadata preservation during
  duplication, variant creation, versioning, and restoration.
- Protect `owner` against changes through generic updates, restores, or
  collaborative saves that bypass acceptance.
- Implement the resumable backfill and technical `Unknown` user, protected
  against authentication and access grants.
- Preserve deleted authors' identifiers and add their translated
  representation in the manager.
- Block deleting users who still own content.

**Verification and exit criteria**

- Changing the creator in a fixture does not change ownership or permissions.
- `own` filters and actions agree between core and manager.
- Migration covers valid, deleted, and missing authors, including resumption
  after failure.
- `Unknown` cannot authenticate, exercise `own`, or become an administrative
  account through an ordinary update.
- Duplication, history, and collaboration do not accidentally reassign
  ownership.
- Installations without tenants retain their global `*Any` permissions and
  current routes. Direct transfers without acceptance are not exposed.

**Implemented outcome (2026-12-23)**

- The contract is `{ type: 'user' | 'tenant', id: string }`. Only user owners are
  enabled. Editorial types, media and folders carry ownership; administrative
  records retain their own policies. Overridden internal types inherit the
  built-in ownership policy.
- Core authorization, own listings, review checks, private media access, folder
  operations, manager actions, module pickers and bulk deletion use shared owner
  helpers. The Created by filter remains an authorship filter.
- Ordinary creation uses the acting user. Independent copies start a new family
  owned and authored by their creator; variants retain the family's owner and
  original author. Generic creation cannot inject family membership.
- ORM and manager updates, bulk updates, collaboration, history and backup
  restores cannot reassign ownership. Restoring deleted content with a deleted
  owner assigns Unknown and preserves the author's identifier. User deletion is
  blocked while owned content remains, including drafts and trash.
- Initialization runs an idempotent, per-document backfill, creates owner indexes
  and reserves the protected Unknown user and role. Failures resume from missing
  assignments without rewriting authorship. Reserved identities cannot log in,
  exercise permissions, receive access grants or be changed/deleted through
  ordinary operations. Initialization and backfill phases use safe persistent
  lifecycle events.
- Missing accounts retain their IDs and expose `missing: true`; manager authors,
  comments, notifications and reviews use the existing translated Unknown user
  label. Tenants, tenant creation destinations and transfer operations remain
  unavailable.
- Consumer documentation is in `core/docs/ownership.md`, linked from the core
  installed index, with manager contracts documented in its source manual.

**Verification recorded for this delivery**

- The ownership suite passes 17 tests / 82 assertions on both a temporary MongoDB
  replica set and a separate standalone server. It covers divergent creator and
  owner fixtures, projected own listings, reviews, folders, duplication, variants,
  history, backups, invalid/deleted owners, resumable failure, technical accounts,
  bulk/dotted/undefined updates, global Any permissions and safe migration events.
- The complete monorepo build and core type tests pass. Affected media,
  translation and manager module-picker tests pass in isolated processes.
- A dedicated agent-browser session on the isolated Express/Vite preview verifies
  a deleted author's translated label, Edit/trash actions for the actual owner,
  their absence for a different owner even when the actor authored that document,
  and the disappearance of bulk trash for a mixed-owner selection. The owner can
  open and save through the collaborative existing-content editor, retaining its
  owner and original author.
- Running the core test files in separate processes isolates the repository's
  existing shared-mock contamination: 83 of 86 suites pass. The remaining three
  suites have four existing failures, reproduced unchanged on the original HEAD:
  two population fixtures with invalid creation data, one default-language route
  regeneration case, and one deleted-document restore/public-route expectation.
  The combined `bun run test` also fails on the original HEAD due to shared mocks.

### Delivery 2. Tenants, memberships, ceilings, and core isolation

**Scope**

- Add optional configuration and tenant, local role, membership, and invitation
  entities, with shared operation contracts.
- Separate the space from `owner` in persistence and operation context.
- Add global permissions to create tenants and set ceilings, and local
  permissions to administer members and roles.
- Apply the ceiling to all roles and trim them when it is lowered through an
  operation with an explicit outcome and audit trail.
- Implement invitation acceptance, leaving, and immediate revocation.
- Apply isolation to queries, counts, searches, mutations, bulk actions,
  relation pickers, media, folders, and operations by ID.
- Review indexes, uniqueness constraints, and caches according to scope.
- Integrate variants, previews, collaboration, history, comments,
  notifications, and tasks with the same context.
- Add review policies by scope and editorial role, preserving pending
  requirements when memberships or owners change.
- Block tenant deletion and disabling in the agreed cases.

**Verification and exit criteria**

- Ana has different permissions in Acme and Beta and does not combine them
  with her global role to access tenant content.
- Knowing another tenant's identifier does not permit reading or modifying
  its content.
- A tenant's `own` requires membership and effective permission; `*Any` is
  limited to the active tenant.
- Revoking membership or lowering a ceiling also affects open sessions,
  requests, and tasks attempting to act afterward.
- Review policies do not disappear because their editor leaves the tenant.
- Isolation checks also cover related content and internal operations shared
  by APIs and commands.

**Implemented outcome (2026-12-24)**

- `tenants: { enabled: true }` opts into the capability. `tenantId` is independent
  of `owner`; its absence means Personal. New hidden `Tenant`, `TenantRole`,
  `TenantMembership` and `TenantInvitation` types have shared, validated manager
  operation contracts and a client manifest. Existing installations remain
  personal and tenant authority is unavailable through generic manager CRUD.
- `x-rakun-tenant` and `RakunRequestContext.tenantId` establish the operation's
  active space. Manager dispatch, direct handlers and exported domain commands
  share an async context. Tenant access reloads the account, membership, local
  role and ceiling; the global role and other memberships are not combined.
  Explicit `tenants.accessAny` supports global operators without bypassing the
  ceiling. Permission helpers remain safe to import from browser entries.
- Global creation, ceiling configuration and deletion permissions are separate
  from local member/role administration. Invitations target existing accounts,
  expire after seven days and require explicit acceptance. The inviter's current
  authority is checked again. Leaving and revocation immediately deny subsequent
  access and invalidate older invitations, including delayed acceptance retries.
  This delivery adds no mail delivery or self-registration flow.
- Ceiling preview reports removed permissions per role. Applying requires the
  expected revision and confirmed impact, records the cut and trims roles. A
  bounded removed-grant ledger keeps cuts effective through concurrent role
  saves and interrupted trimming. Raising a ceiling cannot revive an old grant;
  role assignment must grant it explicitly again. Domain phase/outcome events
  supplement automatic successful-mutation and API-error auditing.
- ORM predicates enforce space and applicable ownership on reads, ID lookups,
  searches, counts, projections, bulk writes and dependency queries. Creation,
  related documents, modules, links, posters, folders and private-media access
  use the same context. Local unique groups and indexes include the space.
  Tenant contexts cannot use global credentials/configuration, raw DB access,
  backups or migrations. Personally owned profile media cannot be replaced with
  another space's file through the global account endpoint.
- Variants retain their family's space, owner and original author; independent
  duplication uses the active destination. Generic, dotted/bulk, collaborative,
  history and live-backup updates preserve protected scope metadata. History,
  comments, notifications, favorites, previews, locale assignments and templates
  are scoped. Upload tokens bind their actor and space; template rooms and
  realtime topics distinguish spaces. Unscoped public/personal template lookup
  never selects an organization's template.
- `_editorialRoleId` records the role used for an edit. Review policies resolve
  against that identity and the active scope even after departure or account
  changes; pending blocking requirements remain applicable. Reviewer selection
  uses current local memberships and effective permissions. Publication and
  withdrawal tasks carry the space and recheck current authority at execution.
- Tenant deletion checks drafts, trash, media, folders and templates. Persisted
  writer/deletion fences prevent a concurrent creation or history restoration
  from leaving content under a deleted organization, including on standalone
  MongoDB. Failed writes release their fence or roll back with their transaction.
  Startup blocks disabling while tenant content remains. Recovery of fences left
  by a crashed standalone process is documented and requires stopping writers.
  Transfer entities remain for their later delivery, so no pending-transfer
  deletion exception or acceptance endpoint is exposed here.
- Consumer contracts, operational limits and recovery are documented in
  `core/docs/tenants.md`, the core index/ownership manual and the manager source
  manual. Manager administration, cache partitioning in built-in screens and
  creation selectors remain delivery 3; public contextual routes remain delivery
  4. This is not a production-ready completion of the full tenant feature.

**Verification recorded for this delivery**

- `core/src/tenants/tenants.test.ts` passes 16 tests / 96 assertions on a temporary
  MongoDB replica set with durable commands. A separate standalone server passes
  15 tests / 90 assertions; only the durable publication-task case is skipped.
  Coverage includes distinct Acme/Beta roles, global permission separation,
  invitation acceptance, own/Any, projected lists/counts/searches, IDs and bulk
  operations, foreign relations/files/profile avatars, variants, duplication,
  history, collaborative working state, comments, editorial-role preservation,
  revocation, ceiling cuts and interrupted trimming, global operator ceilings,
  deferred publication, deletion fencing, disable guards and template defaults.
- The 17-test / 82-assertion ownership suite from delivery 1 passes on both the
  replica set and standalone MongoDB.
- Twenty-one affected regression suites were run in separate processes to avoid
  the repository's existing shared-mock contamination. Twenty pass, including
  transactions, schedules, reviews, preview/templates, realtime, audit tracing,
  collaboration, locale variants, comments, inline commands and media uploads/
  replacements/posters. The remaining domain-command suite has its existing
  deleted-document restore/public-route expectation failure: the exact same
  failure is reproduced in an isolated copy of the original HEAD (23 passing,
  one failing test in both versions).
- The complete monorepo build and core type tests pass. A final core rebuild and
  targeted template regression check cover the last template-isolation change.
  No manager screen is added or changed in this delivery; browser validation of
  tenant workflows belongs to delivery 3.

### Delivery 3. Manager: administration and work by space

**Scope**

- Add tenant and ceiling screens for authorized global users.
- Add local role, member, and invitation management with explicit acceptance.
- Show the impact before confirming ceiling reductions.
- Add the active-space selector and propagate it through typed clients.
- Filter navigation, listings, galleries, pickers, and actions by scope and
  effective permissions.
- Add “Create in” with authorized destinations, agreed defaults, and navigation
  to the selected space after creation.
- Distinguish ownership from authorship in the interface.
- Use static translation catalog keys and update affected locales.

**Verification and exit criteria**

- Switching between Personal, Acme, and Beta does not reuse another space's
  data from caches, forms, or previous selections.
- Creating in each destination produces the correct space, owner, and author.
- Personal permissions do not offer unauthorized organizations as destinations.
- Invitations require acceptance, and membership changes update available
  actions.
- Browser checks cover permissions, empty states, errors, mobile layouts, and
  the full administration and creation flow.

**Implemented outcome (2026-12-27)**

- The manager's `/spaces` screen supports organization creation and deletion,
  ceiling configuration, local role editing, member role assignment/revocation,
  invitations to existing accounts and leaving. Incoming invitations appear in
  Personal and require explicit acceptance. All destructive actions use the
  shared confirmation dialogs; ceiling changes first display affected roles and
  permission removals, then apply the confirmed impact with its expected revision.
- Active-space selection uses the typed client context and keeps global and local
  authority separate. `manager.spaces` supplies global grants, per-organization
  effective grants/ceilings and the available ceiling catalog. Member administrators
  can list assignable roles without receiving role-editing authority. Local
  invitation listing and exact-email invitations avoid exposing a global account
  directory. Existing API error, mutation and safe domain auditing is preserved.
- Each space has its own query client, media provider and fresh form/selection
  state. Space-bound HTTP/custom clients propagate the immutable tenant context
  to built-in and plugin operations; query identities include their space.
  Collaboration persistence, presence and realtime subscriptions are partitioned
  too. The selected space is validated and remembered per account, manager base
  path and browser tab. Authority refreshes on focus, every ten seconds and after
  authority mutations; the server still checks every operation immediately.
- “Create in” offers only destinations with effective creation permission and
  defaults to the active space. Changing destination clears the previous form and
  scopes fields, relations, templates, previews and media to that destination.
  Successful creation switches the manager to the destination and opens the result;
  creation in the same space also refreshes its previous list cache.
- Content actions, bulk selection and module/media controls recognize tenant
  ownership within the active space. Lists, editors and media details distinguish
  owner from original author. Account refreshes cannot replace local authority
  with the global role; logout and session expiry clear authenticated space state.
- Prepared binary uploads now carry the tenant header alongside the actor/space
  bound token. Browser validation also exposed and fixed Express's undefined
  middleware `body` being mistaken for a Fetch body, and local storage's `ENOENT`
  needing the existing missing-object classification. Other storage failures still
  reject uploads. These fixes retain bounded reads and persistent upload auditing.
- Static English and complete Spanish messages cover the workflows in catalog
  version 25. Core, manager and locale source manuals document the supported
  behavior and custom-client requirements. Public routes and transfers remain
  outside this delivery.

**Verification recorded for this delivery**

- Final tenant integration suite: 20 tests / 126 assertions pass on an isolated
  MongoDB replica set with durable commands. Standalone MongoDB passes 19 tests /
  120 assertions, with only the durable publication-task case skipped. Coverage
  includes destination permissions, exact-email invitations and explicit acceptance,
  local member/role authority, ceiling impact/revisions, revocation, isolation and
  prepared binary upload context.
- Ownership regression: 17 tests / 82 assertions pass on the replica set. Binary
  uploads pass 13 tests / 77 assertions, including Express middleware bodies,
  missing local objects, rejection of other storage errors, bounded reads and audit.
  API tracing/audit passes six tests / 21 assertions.
- Seven targeted manager suites pass 21 tests / 75 assertions, covering HTTP and
  custom transports, plugin requests, Personal overrides, cache identities,
  account-refresh authority, ownership, realtime, IndexedDB, media, permission
  editing and module pickers. The new manager screens/helpers pass ESLint.
- The complete monorepo build and core type tests pass. A final core rebuild and
  upload regression run cover the last local-storage compatibility fix.
- A dedicated agent-browser session on isolated Express/Vite fixtures verifies
  organization/role creation, invitations and explicit acceptance, Personal/Acme
  creation and ownership/authorship, Acme own access, Beta read-only actions and
  its exclusion from unauthorized creation destinations, form resets, cache
  refresh after same-space creation, space persistence after reload and logout.
  Mobile checks at 390px verify the space selector and document-width containment.
  Final browser checks verify the ceiling reduction preview names the affected
  role and removed grants, explicit confirmation changes its revision/ceiling,
  and a real private binary upload succeeds with the correct tenant owner, space
  and original actor.

### Delivery 4. Routes, mappings, and public context

**Scope**

- Define contracts for mapping tenants to available pages/routes and slugs.
- Enable contextual listings and details without manually creating a complete
  additional page for each organization.
- Preserve shared catalogs and public queries, including featured products.
- Propagate context when a route, domain, or application selects a tenant.
- Integrate languages, variants, parents, modules, routes, previews, sitemap,
  redirects, and static generation with the applicable public scope.
- Check uniqueness against final URLs and detect collisions between personal
  products, pages, and organization segments.
- Update derived routes when the base page or mapping changes.
- Review caches and invalidation to distinguish shared queries from queries
  restricted to a tenant.
- Integrate contracts into Bun, Express, and Next while keeping core
  independent of frameworks.

**Verification and exit criteria**

- `/products`, `/products/acme`, their details, and personal products work as
  described in the agreed examples.
- The same slug works in Acme and Beta when their URLs differ.
- Actual collisions are rejected with a logged application error.
- A shared page shows authorized publications from multiple organizations;
  Acme context filters to Acme.
- Route changes do not serve stale content from another space.
- The application can keep a shared website or consume the API from another
  frontend with its own metadata.

**Implemented outcome (2026-12-27)**

- Application-defined detail routes opt in with `tenantMapping: true`. The hidden
  `TenantRouteMapping` entity associates a tenant/route with a shared Page family
  and organization segment, or retains the normal shared detail namespace.
  `manager.tenant.routes.list/save/delete` use the local `tenant.routes.manage`
  permission, ceilings, immutable manager space and optimistic revisions.
  The manager's Spaces screen offers creation/editing and confirmed deletion,
  with English and Spanish catalog version 26 messages.
- `/products` retains its aggregate public queries; `/products/acme` reuses that
  Page with Acme context, and mapped details distinguish Acme/Beta/personal URLs.
  Public scope has its own async context and publication/space ORM predicates,
  applied before projections/counts. It never supplies manager authority. Hooks
  receive `route.tenantId`; output `info.publicTenantId` stays separate from the
  source document's `tenantId`. Application/domain resolvers, explicit public
  tenant input and the separate public tenant header propagate the same scope.
- Final URL generation includes contextual listing aliases, language assignments,
  locale variants, parent/descendant routes and hidden-document identifiers.
  Mappings retain Page family identities, including when only a non-primary
  listing variant is published. Whole-map preflight rejects real collisions
  before replacing routes; stale revisions and foreign mapping IDs are rejected.
  Shared listing/route changes rebuild derived URLs. Sitemap, static generation,
  canonical links, alternates, populated links and authorized previews use the
  corresponding identities and scopes.
- Shared templates and layout defaults retain their source space while dynamic
  queries/module hooks retain the public tenant. Per-document layout overrides
  authorize through their source and restrict module selection to its space;
  deleting the source clears them. Synchronizing application-defined routes runs
  outside manager ownership predicates. Lazy hook raw-database access preserves
  tenant restrictions without breaking hooks that use the safe ORM.
- Mapping changes use existing slug-redirect approval and invalidation reactions.
  Generated redirects cannot override a newly occupied live URL. Distinct mapped
  paths remain cache/static-generation identities; domain/application resolvers
  disable path-only static generation. Explicit scoped Next requests and Bun
  HTML/flight header requests bypass automatic caches. Express, Bun and Next
  preserve the shared core contracts; a separate frontend still owns metadata.
- Persistent safe mapping outcome events supplement automatic API-error and
  successful-mutation logging. Source manuals describe contracts, public versus
  manager context, host/cache rules and standalone recovery. Standalone retains
  the existing inline-command guarantees; transactional rollback and concurrent
  command guarantees require the existing durable event mode. Transfers remain
  outside this delivery.

**Verification recorded for this delivery**

- The public-route integration suite passes 15 tests / 65 assertions on an
  isolated MongoDB replica set with durable commands. Standalone passes 14 tests /
  61 assertions, skipping only the transactional concurrency case. It covers shared/Acme/Beta
  catalogs, identical detail slugs, personal/segment collisions, safe error logs,
  mapping revisions/permissions, derived URL updates, scoped counts/projections,
  sitemap/static paths, application/domain context, previews, canonical links,
  locale variants/parents, shared layout defaults and tenant overrides, deletion
  cleanup, rollback and simultaneous mapping claims.
- Browser checks in a dedicated agent-browser session against isolated
  Express/Vite fixtures cover creating, editing and explicitly deleting a
  mapping. API checks from that session confirm the new contextual path resolves
  and its previous path stops serving the listing. At 390px, the editor and
  resulting screen remain within the document width.
- The full monorepo build passes. Core type tests and manager space-client tests
  pass. Route/map/link/preview/dynamic-data, tenant isolation, ownership, audit,
  Next web-helper and Bun cache regression suites were run in isolated processes.
  Existing failures in the default-language permission fixture, legacy populated
  relation fixtures and the deleted-document restore/public-route expectation
  reproduce in a separate copy of the original HEAD; they are not introduced
  by this delivery. The final complete monorepo rebuild and core type checks also
  pass; the nine manager client/locale tests pass with source TypeScript path
  mappings, and the affected manager components pass ESLint.

### Delivery 5. Requests and acceptance within the same space

**Scope**

- Finalize and implement the specific transfer permission and its source and
  destination checks.
- Model the request, its proposed version, recipient, and outcomes.
- Implement a limited preview and explicit acceptance by the user or an
  authorized member of the receiving tenant.
- Allow the sender to accept when authorized at both ends.
- Invalidate proposals when included content changes and recheck all
  conditions during acceptance.
- Transfer the entire family in one transaction, with identity and idempotency
  for retries and concurrent acceptances.
- Integrate operations and tracking into the manager, exposing capabilities
  when MongoDB supports the required transactions.
- Preserve publication, history, and editorial requirements within the space.
- Record requests, invalidation, and outcomes in the persistent audit log.

**Verification and exit criteria**

- Requesting does not change the owner or publish anything at the destination.
- The receiver can access the proposal without general source-space access.
- Acceptance by a third party, lost permissions, stale proposals, and direct
  `owner` updates outside the workflow are rejected.
- Variants, permissions, and the transactional outcome remain consistent
  through failures, retries, and simultaneous acceptances.
- Standalone MongoDB communicates the limitation and does not perform partial
  acceptance.

**Implemented outcome (2026-12-27)**

- Ownership-capable permission resources expose a separate
  `content.<resource>.transfer` grant. Source editing, destination `own`, current
  global/local authority, accepted memberships and ceilings are rechecked.
  User recipients in organizations require active membership; tenant recipients
  are the current organization and require explicit acceptance by an authorized
  member. A sender authorized at both ends can accept explicitly. Personal
  transfers work with tenants disabled; global editors can recover Unknown-owned
  content. Cross-space recipients remain rejected.
- Hidden `ContentTransfer` records carry a retry identity, source owner, recipient,
  complete family identities, a proposed fingerprint and pending/accepted/invalidated/
  cancelled/declined outcomes. The typed `manager.transfers.*` contracts expose
  capabilities, request, bounded cursor tracking, limited preview, acceptance,
  cancellation and decline. Generic manager CRUD cannot read or change proposals;
  ordinary owner updates remain protected.
- Sanitized previews cover the saved family and embedded values without granting
  general source reads, following related records or exposing history/secrets.
  Media proposals can resolve their own file outputs without expanding referenced
  posters. Edits, variant lifecycle, bulk writes, restores and locale assignments
  invalidate affected proposals. Fingerprints also reject stale raw-import state.
- Acceptance uses a snapshot/majority MongoDB transaction independently of durable
  events. All family owners, the accepted outcome, competing-proposal invalidation
  and safe domain audit events commit together. Content-type write fences cover
  newly inserted variants and standalone-style writers; authority-record writes
  serialize concurrent permission changes. User deletion claims its guard before
  checking ownership so it cannot delete a newly accepted recipient. Retries and
  simultaneous acceptance converge on one outcome. Failed transactions retain
  the source family and pending request.
- Publication, original authorship, history, comments, revision tokens, schedules
  and editorial-role requirements are preserved by updating only ownership.
  Advisory realtime invalidation follows commit. No file copying, external mail
  or public-route change is introduced. Persistent request/invalidation/outcome
  events contain safe identifiers alongside the automatic API failure/mutation log.
  Custom event-log adapters receive deduplicated projections after commit; persisted
  pending records retry after outages without repeating ownership changes.
- The built-in `/transfers` manager screen offers creation, sent/incoming tracking,
  complete saved-variant preview and confirmed acceptance/decline/cancellation.
  Capabilities also expose authorized media/folder types independently of generic
  manager visibility. Authorized editor ownership rows link to prefilled requests. Standalone reports
  its limitation and never exposes executable acceptance. English and complete
  Spanish catalog version 27 messages and the core/manager/locale source manuals
  document the contracts, limits and recovery of interrupted writer/deletion fences.

**Verification recorded for this delivery**

- The ownership-transfer suite passes on a real isolated replica set with durable
  events disabled and enabled, and on standalone. It covers authorization,
  recipient-only previews, secrets, variants, invalidation, retries, concurrency,
  injected mid-family rollback, revocation racing acceptance, deletion guards,
  tenant-disabled personal content and Unknown-owner recovery. Transaction-only
  assertions run on the replica set; standalone verifies the capability and
  rejection without partial ownership changes.
- The combined transfer, ownership, MongoDB-transaction and API-audit regressions
  pass 59 tests / 242 assertions; the final media/folder
  transfer regression also passes in the 24-case transfer suite (87 assertions on
  the replica set, with durable events disabled and enabled; 49 on standalone).
  Tenant administration/isolation with durable
  commands passes 20 tests / 126 assertions. Permission/review regressions pass
  14 tests / 53 assertions, and manager client/realtime/locale/permission-editor
  regressions pass 20 tests / 70 assertions. Core type tests, affected manager
  ESLint checks and the complete monorepo build pass.

- Dedicated agent-browser checks against isolated Express/Vite fixtures cover a
  sender's request, both saved variants, recipient-only preview, explicit confirmed
  acceptance and the resulting ownership/authorship in the editor. The recipient's
  ordinary source read returns 404 before acceptance and 200 afterwards. Editor
  links prefill the family request, and the complete preview/action flow remains
  within the document width at 390px. Empty states and server failure feedback are
  visible through the shared manager components. The final standalone browser
  check confirms the transaction requirement is displayed and no acceptance
  action is offered.

### Delivery 6. Moves between spaces and dependency packages

**Scope**

- Extend acceptance to Personal → tenant, tenant → Personal, and tenant → tenant.
- Build a family, module, and dependency manifest, including specific media
  references such as video posters.
- Verify authorization for all included resources and detect inbound
  references that would break at the source.
- Prepare copies of media and authorized related content, remapping references
  to the destination and preserving shared originals.
- Include the entire package in the preview and invalidate it when any
  relevant element changes.
- Create the result as a draft, preserve authorship, and keep history,
  comments, and internal decisions under source access controls.
- Cancel previous schedules, remove source routes, and integrate destination
  editorial policies.
- Coordinate external file preparation with the MongoDB commit and recovery
  from failures or interrupted processes.
- Publish external reactions after commit with their actual guarantees,
  both in inline mode and with durable events.

**Verification and exit criteria**

- The receiver accepts exactly the content, variants, and files reviewed.
- Shared dependencies at the source continue to work.
- Insufficient permissions or unresolved references prevent the move.
- The destination cannot read source history or internal comments.
- The result is a draft and requires destination approval/publication.
- Old URLs and schedules do not republish the moved content.
- Failures before and during commit preserve source state; subsequent external
  failures allow recovery without repeating the transfer or deleting files
  still in use.

**Implemented outcome (2026-12-27)**

- `manager.transfers.request` accepts an explicit `destinationTenantId` (a tenant
  ID or `null` for Personal), preserving same-space behavior when omitted.
  Personal → tenant, tenant → Personal and tenant → tenant use the source outbox
  and destination inbox. The sender needs no destination access. Current source
  edit/transfer grants and receiving membership, own/transfer grants and ceilings
  are checked for every included persisted type and rechecked at acceptance.
- Move summaries expose a complete manifest with stable source/destination IDs
  and `move`/`copy` actions. The bounded graph includes complete variant families,
  relations, ContentReference IDs, internal links, embedded/translated modules,
  source shared templates, RichText image media IDs, video posters, files and
  folder ancestors. The preview shows the entire sanitized destination package;
  dependency, variant, assignment, template, binary or inbound-reference changes
  invalidate it. External inbound references must be resolved at source before
  requesting/accepting, including references from dependencies left behind.
- Media objects are copied privately before exposing the request, including
  previews, responsive sizes and video sources. Prepared binary hashes pin the
  reviewed files. Shared source records/files remain available. Folder copies use
  a transfer-specific path namespace. Operational limits are 100 documents,
  100 objects, 32 MiB per object and 128 MiB total; exceeding a limit rejects the
  whole package. Opaque external URLs/text are not inferred as CMS references.
- Acceptance keeps the transaction requirement independent of durable events.
  It creates new destination identities as drafts, remaps family references and
  locale assignments, preserves authorship, creates fresh destination history
  and assigns the receiving editorial role. Source root records/routes are
  retired and previous schedules/pending occurrences cancelled atomically.
  Source comments, history and internal decisions retain source identities and
  access controls. Private `RakunMovedContent` snapshots retain the source;
  ordinary creation, history restore and backup restore cannot reactivate those
  IDs. Destination policies and new approvals govern later publication.
- All supported reference writers are fenced during graph validation/commit.
  Authority records serialize permission revocation and tenant/user deletion
  against acceptance. Mid-package failures roll back every MongoDB change;
  stable identities and accepted outcomes make concurrent retries converge.
  Source resources are never deleted during external file preparation.
- `RakunTransferPreparation` journals planned keys before storage writes and
  guards in-flight preparers against cleanup. Transfer operations retry bounded
  orphan/terminal cleanup and retain accepted objects; crashed writer tokens
  require the documented quiescence/recovery procedure. A persisted accepted
  proposal handoff retries post-commit path/realtime events: durable mode uses
  existing subscription jobs and inline mode retains failed handoffs for retry.
  Delivery can repeat idempotent invalidations, never the move. Storage/cache
  outages and provider-signed URL expiry retain their documented external limits.
- The manager offers destination selection, complete package inspection and
  explicit destination acceptance, with English and Spanish catalog version 28
  messages. Core/ownership, manager and locale manuals document contracts,
  permissions, limits, source retention and recovery. Safe preparation/cleanup/
  effect outcomes supplement existing transfer and automatic API audit events.

**Verification recorded for this delivery**

- The transfer suite passes 37 cases on isolated real MongoDB replica-set and
  standalone databases, with durable events disabled and enabled on the replica
  set. It covers all three move directions, destination-only previews, shared
  dependencies, RichText/media/poster copies, templates/internal links, inbound
  references, per-type permissions, graph/file invalidation, preparation failure
  cleanup/retry, mid-package rollback, concurrent acceptance, source retention,
  backup guards, source schedules/routes and destination review policies.
  External invalidation failures are retried in inline mode and through actual
  durable subscription jobs without repeating the committed transfer.
- Ownership, MongoDB transactions and review regressions pass 36 tests / 154
  assertions; tenant administration/isolation with durable events passes 20 / 126;
  public tenant routes with durable events passes 15 / 65; API audit tracing
  passes six / 21; manager space clients, realtime and locale regressions pass
  12 / 49 using source TypeScript path mappings. Core type tests, affected
  manager ESLint and the complete monorepo build pass. A final core rebuild
  covers the RichText dependency addition.

### Delivery 7. Integration, compatibility, and release preparation

**Scope**

- Complete the review of operations, commands, adapters, media, and screens
  that used the creator as owner.
- Review backups, restores, imports, and legacy data to preserve ownership,
  scope, history, and recoverability.
- Verify initialization, resumable migration, and the guard against disabling
  tenants while tenant data exists.
- Complete configuration examples with tenants disabled and enabled, shared
  routes, and organization mappings.
- Document the transfer transaction requirement, external-effect limitations,
  and recovery procedure.
- Review exports and public surfaces when adding entrypoints.
- Record the actual outcome and verification of each delivery in this
  document when completed.

**Verification and exit criteria**

- A complete permission matrix with two tenants, several roles, a user
  belonging to both, personal users, and an authorized global administrator.
- An integrated journey: create tenant, set ceiling, invite, accept, create
  role, create content, publish, request transfer, and accept at the destination.
- Regression checks with tenants disabled and migrated legacy data.
- Verification against standalone MongoDB and a replica set, respecting the
  capabilities declared for each.
- Browser and API checks in affected adapters, a full build, and documentation
  synchronized with the contracts actually published.

**Implemented outcome (2026-12-28)**

- Reviewed creator references across core operations/commands, manager lists,
  editor helpers, media and adapters. Remaining `createdBy` uses describe
  authorship, audit metadata, preview authors, migration or historical editing
  roles; ownership authorization uses `owner` and effective space permissions.
- Backup preflight now restores deleted variants under current family ownership,
  scope and editorial role, preserves live family identities and original
  authorship, and rejects retired family identities as well as retired document
  IDs. It rejects removing pending transfer source/destination tenants and tenants
  needed by retained templates. Versioned restores advance beyond snapshot,
  current and historical revisions, preventing duplicate history identities on
  later edits/deletions and invalidating stale collaboration revision tokens.
- Fixed the misplaced preview argument in destination package materialization
  and typed staged media resolution. Public RichText/media previews use private
  staging URLs; accepted documents use destination URLs and retain media access
  mode. An injected public-storage delivery failure leaves the move committed
  and retryable; recovery delivers the pinned bytes without repeating it.
- Added a complete read/update/delete permission matrix covering Personal, two
  tenants, dual membership, different local roles, mismatched author/owner and an
  explicit global cross-tenant operator. The integrated operation journey covers
  creation, ceiling confirmation, invitations/acceptance, local roles, content
  creation/publication and explicit destination acceptance. Standalone verifies
  capability rejection without partial changes.
- Added startup tests for migrated legacy variants/deleted authors, idempotent
  concurrent initialization, tenant activation preserving Personal records,
  reserved identity collision recovery and retrying the disable guard after
  content/pending-transfer resolution. Existing injected migration failure tests
  continue to verify resumability.
- Added the repeatable Express-preview `test:tenants` suite: real HTTP through
  Express and Fetch requests through Next/Bun handlers exercise authentication,
  invitation acceptance, header scope, source-read isolation, reviewed proposals,
  destination drafts and safe API audit failures. A dedicated tsconfig keeps
  all adapters on one core singleton. No new published entrypoint or export is
  needed; the complete package build validates the existing surfaces.
- Core/ownership, manager and all three web-adapter manuals now include complete
  disabled/enabled configuration, shared/segmented mapping examples, transaction
  requirements, media delivery guarantees and quiesced restore/import recovery.
  CMS content backups are explicitly distinguished from consistent whole-database
  and object-storage disaster recovery, including private archives/journals,
  tombstones, fences and pending external handoffs.

**Verification recorded for this delivery**

- Real isolated MongoDB replica set: tenant matrix/journey/restores passes 25
  tests / 279 assertions with durable commands; inline mode passes 24 tests / 273
  assertions and skips only deferred publication. Transfer regression passes 38
  tests / 190 assertions with durable events, including public staging and
  post-commit storage recovery. Public tenant routes pass 15 / 65.
- Real isolated standalone: tenant matrix/journey/restores passes 24 tests / 272
  assertions, skipping deferred publication; transfer regression passes 38 / 83;
  legacy ownership and startup regressions pass 20 / 98. Transaction-dependent
  assertions use capability checks and verify rejection rather than partial
  acceptance. Replica-set startup tests also pass independently.
- The three-adapter HTTP suite passes on replica set (3 / 54) and standalone
  (3 / 51). Ownership/history, MongoDB transactions and review regressions pass
  36 / 156 on replica set. API-audit regressions pass 6 / 21; manager space/client
  regressions pass 10 / 45. Core public type tests, formatting checks,
  `git diff --check` and the complete monorepo build pass.
- A dedicated agent-browser session against an isolated Express/Vite fixture
  verifies login, Personal scope, the transfer screen and switching the request
  form to an organization destination. End-to-end acceptance and standalone
  capability rejection are verified by the three-adapter API journey above.

## Verification and documentation in every delivery

- Run the smallest tests covering each change. For core, use the relevant
  `bun test` suites or `bun run --filter @rakun-kit/core test`, according to
  scope.
- Run `bun run build` when exports, shared types, or contracts change, following
  `AGENTS.md`.
- Verify transactions and concurrency against real MongoDB in a temporary
  replica set. Include failure and recovery cases, not only successful flows.
- Use `agent-browser` for manager validation, with a dedicated session per
  task and the procedure in `AGENTS.md`.
- Update source manuals for core, manager, and affected adapters in the same
  delivery that changes their public usage. Keep the installed index
  `core/docs/index.md` accurate and review documented responsibilities.
- Do not edit `dist`, other generated outputs, or `node_modules`.
- Preserve API error and mutation auditing, checking that sensitive content is
  not persisted.

## Finalized contracts and scope limits

The implemented deliveries and source manuals define the names and persisted
representations for spaces, memberships, permissions, operations, events and
editorial snapshots. The following limits do not represent pending deliveries:

- Requests and invitations use their published states and actions; additional
  states, expiration policies or notification channels require a separate change.
- Recipient selection and invitations use existing accounts; a new
  self-registration system is outside the agreed scope.

Delivery 6 defines new destination identities, private source archives, folder
namespaces, bounded package/file sizes and recovery journals. Mapping permissions
and slug-change redirect behavior are defined by delivery 4.

Future changes must preserve the distinction between organizations and websites,
permission boundaries between scopes, and acceptance as a prerequisite for transfers.
