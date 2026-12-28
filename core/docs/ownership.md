# Explicit ownership

Rakun stores ownership separately from authorship. `owner` has the public
`Owner` contract, exported by `@rakun-kit/core`, `/contracts`, `/client`, and
`/types`:

```ts
type Owner =
  | { type: 'user'; id: string }
  | { type: 'tenant'; id: string }
```

User ownership works without tenants. `tenants: { enabled: true }` additionally
enables tenant ownership and the core space model described in
[tenants.md](tenants.md). Accepted ownership changes within one space use
`manager.transfers.*` and a separate per-type `transfer` permission. Acceptance
requires a MongoDB replica set or compatible cluster independently of durable
events; standalone supports requests and previews. The same operations support
accepted dependency-package moves between Personal and organization spaces,
creating new destination drafts. In Personal, global
`readAny`, `updateAny` and `deleteAny` retain their existing behavior; inside an
organization, local effective permissions and the active space limit them.

For user-owned documents, `own` tests `owner.type === 'user'` and `owner.id === actor._id`. It never falls
back to `createdBy`. Use `isUserOwner(document, userId)` or
`getUserOwnerId(document)` from `/client` or `/contracts` in custom managers;
`OwnerSchema` and `userOwner(id)` are available from the same entries. For
tenant-owned content, an active member also needs the applicable local permission
within the ceiling. `isUserOwner` remains an identity helper for user owners;
custom tenant managers must use the active effective permissions and scope too.

## Types and creation

Application content types carry ownership by default. `ContentType` accepts
`ownership: false` for records that are not owned editorial content. Internal
types opt in explicitly: Page, Media, MediaFolder, shared route layout records,
Redirect and RobotsRule. Users, roles, logs, sessions and site configuration keep
their own rules. Host overrides of internal types inherit the built-in policy
unless they explicitly configure it. `owner` is a reserved metadata name, not a
field to declare in `ContentType.fields`.

Personal manager creation sets the acting user as owner and creator. Tenant
creation sets the organization as owner and the actor as creator. Generic input cannot
choose another owner or join an existing variant family. Trusted ORM creation
can supply an existing user owner; otherwise it uses `actorId`, then `createdBy`, then the
reserved Unknown identity. Unresolvable ORM creator identifiers also use Unknown
without rewriting authorship. Embedded values remain part of their owning document.

Independent duplication produces a new family in the active space, owned by that
space's normal creation owner and authored by the user making the copy. Locale variants and draft versions retain the family's owner
and original author, even when another editor creates them. `updatedBy` records
the acting editor. Creating a variant also requires permission to edit its source;
read access and personal creation permission alone are insufficient. The owner is included in history snapshots.

`db.update`, `db.updateMany`, generic manager updates and collaboration cannot
change or unset ownership, including dotted paths. Upserts preserve an existing
record's owner. Historical restores preserve the live owner and author. Restoring
a deleted document whose previous owner no longer exists assigns Unknown while
retaining the original `createdBy` identifier. Administrative backup restores
also preserve ownership of live documents and reject removing a current owner
before replacing live collections. Restored deleted variants inherit the family's
current owner, space and editorial role while retaining historical authorship.
Live family identities are preserved. Restored versioned documents receive a
revision greater than their snapshot, live revision and retained/restored history,
so subsequent edits/deletions cannot reuse history identities. A tenant snapshot
cannot remove the source or destination of a pending transfer or a tenant with
remaining content/templates. These protections do not make a whole backup
restore atomic. Source identities retired by an accepted cross-space move cannot
be recreated through ordinary creation, history restore or backup restore.
Their snapshots/history keep source identities; the destination receives a new
family with fresh history and destination review requirements. Read
[tenants.md](tenants.md) for the complete package, storage and recovery contracts.

Deleting a user through the ORM or manager is blocked while any owned content,
including media, folders, drafts or trash, references that user. Historical
author identifiers are not rewritten when an account is deleted.

## Migration and operation

Back up existing databases before upgrading. Initialization runs the ownership
backfill after schema migrations and before accepting requests. It covers
registered owned types, keeps existing owners, assigns valid creators as initial
owners and assigns deleted or absent creators to Unknown. Missing variant owners
inherit the primary owner's identity. Authorship, timestamps and revisions are
not rewritten. An index on `owner.type` and `owner.id` supports permission queries.

The backfill writes one document at a time and requires no MongoDB transactions.
It is safe on standalone MongoDB. Completed documents act as checkpoints;
failure stops initialization without rolling back earlier assignments. Retrying
initialization resumes the missing assignments. Check missing ownership with
`{ $or: [{ owner: { $exists: false } }, { owner: null }] }` on each owned collection.
Never serve manager requests with this permission model before completing the
backfill. For trusted raw imports, call `await runOwnershipMigration(dbService)`
from `@rakun-kit/core` after the import and before serving requests again.

The reserved Unknown user has ID `000000000000000000000001` and its no-permission
role has ID `000000000000000000000002`. Initialization rejects pre-existing
unrelated records at either ID. The user cannot authenticate or exercise
permissions, including `own`, even if a stored role is changed. Ordinary ORM and
manager operations cannot update, grant access to, restore over or delete these
identities. Unknown is excluded from mention and review candidate selection.
Missing authors are returned with their original identifier and `missing: true`;
the manager renders its translated `common.unknownUser` label.

Backfill attempts, failures and completion are recorded through the persistent
operation lifecycle as `ownership.migrate.*`, with the content type and migration
identity. Creation of the reserved identities records `ownership.unknown.initialize.*`.
API failures and successful mutations retain automatic auditing.
No content payloads or credentials are recorded by these migration events.

Administrative restores and raw imports require quiescing API writers, workers
and transfers. CMS backups cover registered content types; they are not a full
database/object-storage disaster-recovery snapshot. Read the
[release and recovery procedure](tenants.md#upgrade-imports-and-disaster-recovery)
before operating a tenant installation.
