# Optional tenants: core domain and isolation

This is delivery 2 of the tenant plan. The core domain and manager operation
contracts are available for integration. The built-in manager space selector,
administration screens and creation destinations belong to delivery 3. Tenant
route mappings and contextual public URLs belong to delivery 4. Transfers and
moves are unavailable. Keep this capability out of production until the complete
integration and isolation checks in the tenant plan have been completed.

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

Manager HTTP requests select a space with `x-rakun-tenant: <tenant ID>`.
Omitting the header selects Personal. Framework-neutral hosts and server commands
can pass `RakunRequestContext.tenantId`. A supplied context ID takes precedence
over the header. Each entry resolves the current account, membership, local
role and ceiling from MongoDB. Global and other-tenant permissions are never
combined with a local role. An existing command cannot switch space through a
nested operation.

Manager operations and exported domain commands establish this context
automatically. For application-owned manager handlers, use
`withManagerSpace(ctx, async scopedCtx => ...)` from `@rakun-kit/core`. Use its
`scopedCtx` for authorization. ORM queries, related reads, counts, bulk writes
and ID lookups then narrow to that space and its effective permissions. These
helpers are server-only. Public web queries and trusted ORM calls outside a
manager context remain application-controlled; they do not establish a manager
permission scope. Public tenant context and route mappings are a separate delivery.

`tenantId?: string` is persistence metadata, separate from
`owner: { type: 'user' | 'tenant', id: string }`. Absence means Personal.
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
`TenantInvitation`, exported through `/internal-content-types`. Manage authority
through the operations below; generic manager CRUD cannot access these entities.
Global user and role records remain separate from local roles.

| Permission                  | Scope and purpose                                                                  |
| --------------------------- | ---------------------------------------------------------------------------------- |
| `tenants.create`            | Global: create organizations and list their administration records.                |
| `tenants.ceiling.configure` | Global: preview and apply ceilings. Also needed on creation.                       |
| `tenants.delete`            | Global: delete an empty organization.                                              |
| `tenants.accessAny`         | Global: enter an organization without membership, with its ceiling as the maximum. |
| `tenant.members.manage`     | Local: invite, revoke and assign existing members' local roles.                    |
| `tenant.roles.manage`       | Local: manage roles within the ceiling.                                            |

A cross-tenant operator who is already a member uses that membership's role.
The global admin-role shortcut never activates for a local role, even if its
stored name is `admin`. Global authority operations recheck the account's global
role, including when invoked from an active tenant space.

The ceiling accepts owned-content permissions, local membership/role permissions,
review permissions, schedule/job permissions and application-declared custom
permissions outside reserved `content`, `system` and `tenants` namespaces. It
excludes global account, configuration, backup and database-administration grants.
Tenant contexts cannot use raw ORM database access, backups or migrations.

Contracts are included in `@rakun-kit/core/manager`, with schemas in `/contracts`.
The generic manager client can call them without adapter-specific routes:

| Operation                                    | Input / outcome                                                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `manager.spaces`                             | Enabled state, available organizations and effective permission identifiers.                                                          |
| `manager.tenants.list`                       | Global administration summaries.                                                                                                      |
| `manager.tenants.create`                     | `name`, `ceiling`, `initialRoleName`; provisions the creator's initial membership.                                                    |
| `manager.tenants.delete`                     | `tenantId`; requires no content, media, folders or templates in the space.                                                            |
| `manager.tenants.ceiling.preview`            | `tenantId`, `ceiling`, `expectedRevision`; returns affected role IDs and removed permissions.                                         |
| `manager.tenants.ceiling.apply`              | Same input plus the preview's `affectedRoles`; rejects stale revisions or impact.                                                     |
| `manager.tenant.roles.list/save/delete`      | Active tenant; save accepts optional `id`, `name`, `permissions`. Delete rejects roles used by active members or pending invitations. |
| `manager.tenant.members.list/setRole/revoke` | Active tenant; role changes require an existing active member.                                                                        |
| `manager.tenant.leave`                       | Revokes the caller's membership without requiring a management permission.                                                            |
| `manager.tenant.invitations.create/revoke`   | Active tenant; creation accepts existing `userId` and local `roleId`.                                                                 |
| `manager.invitations.list/accept`            | The current account's invitations; acceptance takes an invitation `id`.                                                               |

Invitations expire after seven days. They target existing accounts, are visible
through the API, and do not send mail or implement registration. Acceptance is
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
`eventSystem.enabled` retains its existing replica-set requirement. Accepted
ownership transfers are not available in this delivery; their future transaction
requirement is independent of tenant activation.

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
