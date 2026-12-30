# Bun tenants preview

Private, standalone Bun application for testing the optional tenant domain with
the real manager, API, local media and public web rendering. It uses its own
database (`rakun_preview_tenants_bun`), port (`4300`) and media directory.

From the repository root, with local MongoDB running:

```sh
bun install
bun preview:tenants-bun:seed
bun preview:tenants-bun
```

Open <http://localhost:4300/manager> or <http://localhost:4300/>. The preview uses
the built workspace packages; build them with `bun run build` on a fresh checkout
or after changing their source. It needs no external services beyond MongoDB.
Copy `.env.example` to `.env` inside this directory to override the defaults.
A replica set is required to **accept ownership transfers or moves**. Ordinary
tenant management and the seed also work on standalone MongoDB.

## Accounts and fixtures

All new fixture accounts use password **`tenants123`**. Reseeding preserves an
existing password.

| Account                | Personal / global role                   | Acme                                  | Beta                                  |
| ---------------------- | ---------------------------------------- | ------------------------------------- | ------------------------------------- |
| `admin@example.com`    | All global permissions                   | Administrators                        | Administrators                        |
| `ana@example.com`      | Own personal products/media and transfer | Editors                               | Readers                               |
| `bruno@example.com`    | Own personal products/media and transfer | No membership                         | Editors                               |
| `guest@example.com`    | No content grants                        | Pending Editors invitation            | No membership                         |
| `operator@example.com` | Only `tenants.accessAny`                 | Access through ceiling, no membership | Access through ceiling, no membership |

The seed creates two organizations, three local roles per organization, two
shared published Pages, and six Products: one published `red-table` and one
`draft-table` in each of Personal, Acme and Beta. Personal products belong to
Ana; organization products belong to the organization. Each space also has one
folder and a private SVG file referenced by its products. This provides a real
dependency package for transfer testing without downloading assets.

The seed provisions tenants, ceilings, roles, memberships, invitations and route
mappings through the public operation contracts, including explicit invitation
acceptance for Ana and Bruno. The guest invitation remains pending for manual
acceptance. Seed lifecycle outcomes and operation outcomes/errors are persisted
in the event log without passwords or content payloads.

Run the seed while the preview and workers are stopped. It restores demo role
permissions, ceilings, account role assignments, page/product values and route
mappings in place. It preserves unrelated records, existing passwords, resource
ownership, and an already accepted guest invitation. Stable fixture identities
prevent duplicates on repeated runs. Use a fresh preview database for a complete
reset after experimenting with moves or deleting fixture organizations; the
seed is a fixture loader, not a live-data migration tool.

## Manager scenarios

1. As admin, open **Personal → Spaces** to create an empty organization, change a
   ceiling with its impact preview, or delete an empty organization. Acme and Beta
   cannot be deleted while they contain fixture content, including drafts/media.
2. Switch between Acme and Beta. Open **Spaces** to edit local roles, members,
   invitations and public route mappings. Revoking a grant takes effect on the
   next API operation; the manager also refreshes authority periodically.
3. As Ana, edit Acme products, then switch to Beta: its local Readers role permits
   reading and grants no creation/editing. Personal and Acme are offered as
   product creation destinations. Bruno cannot enter Acme.
4. As guest, accept the Acme invitation in **Personal → Spaces**. No email is sent
   and accepting does not add global permissions.
5. As operator, enter either organization without membership. Its effective
   authority comes from the ceiling. This access alone does not make the account
   an eligible receiving member for ownership transfers.
6. Check the media library in all three spaces. Folder/file selection stays in
   the active space and the sample files use signed private URLs.
7. With a replica set, use **Transfers** to propose a change of owner within Acme,
   or move Ana's personal draft to Acme. Accept in the destination as an authorized
   member (admin or Ana). The product references a private file and folder so the
   move also exercises dependencies. Moves create new destination drafts and
   retire source content; same-space ownership changes preserve publication.

## Public routes and bootstrap options

`rakun.config.ts` enables `tenants.enabled` and opts the Product detail route into
manager mappings with `tenantMapping: true`. The shared Page at `/products/` is
reused by both organizations; the Catalog module queries Product through the
public context, so only published records in that context appear.

| URL                           | Expected result                            |
| ----------------------------- | ------------------------------------------ |
| `/` and `/products/`          | Three published products across all spaces |
| `/products/acme/`             | Only Acme's published product              |
| `/products/beta/`             | Only Beta's published product              |
| `/products/red-table/`        | Personal product detail                    |
| `/products/acme/red-table/`   | Acme detail with the same slug             |
| `/products/beta/red-table/`   | Beta detail with the same slug             |
| `/products/acme/draft-table/` | 404                                        |

The optional `RAKUN_TENANT_DOMAINS=true` activates `tenants.publicContext` for
`acme.localhost` and `beta.localhost`. Use those hosts on port 4300 (or send a
matching `Host` header) to test domain context: `/products/` then lists only the
selected tenant's publications. This is a local example; domain resolution and
proxy trust policy belong to the application. With this resolver, static paths
are disabled and public pages render dynamically. Without it, mapped routes
can be statically generated. Organizations and their local authority live in
MongoDB; the bootstrap defines capabilities and available routes.

Media defaults to private storage under `.rakun/media`. Override
`RAKUN_MEDIA_DIR`, `RAKUN_MEDIA_TOKEN_SECRET` and `RAKUN_REVALIDATE_TOKEN` as needed.
Set `RAKUN_EVENT_SYSTEM_ENABLED=true` only with a replica set to test durable
events and deferred work. Transfer acceptance requires transactions independently
of this flag. The manager includes English and Spanish UI packs.

## Verification

After seeding, run these from the repository root:

```sh
bun run --filter @rakun-kit/preview-tenants-bun typecheck
bun preview:tenants-bun:check
bun run --filter @rakun-kit/preview-tenants-bun build
```

The check uses real operations to verify local role differences, Personal/tenant
isolation, rejection of foreign document IDs and unauthorized spaces, the guest
invitation, operator access, shared/contextual catalogs, details with duplicate
slugs, and draft exclusion. Run it against the seeded baseline before editing
the fixtures; it records expected rejected API operations in the event log.

Run the seed twice to check repeatability. To test production rendering, follow
the build with `bun run --filter @rakun-kit/preview-tenants-bun start`.
