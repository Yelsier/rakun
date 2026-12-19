# Shared domain commands

Enable `eventSystem: { enabled: true }` to commit built-in business writes, domain
events and pending deliveries together. MongoDB must support transactions. A
persistent host starts the worker automatically; a serverless host must invoke
`getEventService().processPending(...)` periodically as described in [events.md](events.md).
Without the opt-in, the same commands emit the same events and use the same
subscriptions. Preparation runs first; queued reactions run sequentially in the
same call before it returns. There is no separate legacy reaction chain. Inline
mode needs no transactional MongoDB, but has no rollback, persistent jobs or
automatic recovery. See [events.md](events.md#execution-modes) for error semantics.

## Commands for applications and tasks

Call `ensureRakunInitialized()` before using commands. Import them from the
server-only main `@rakun-kit/core` entry. The manager API
calls these same implementations. Each accepts `{ input, ctx }`, where `input`
uses the corresponding manager operation contract and `ctx` is an authorized
`RakunRequestContext`. A background caller must resolve its actor and current
permissions before constructing that context; it need not have an HTTP request.

| Exports                                                                                                                                             | Manager operations                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `createContent`, `updateContent`, `deleteContent`, `trashContent`, `duplicateContent`                                                               | `manager.create`, `manager.update`, `manager.delete`, `manager.trash`, `manager.duplicate`                             |
| `createContentVersion`, `promoteContentVersion`                                                                                                     | `manager.contentVersions.create`, `manager.contentVersions.promote`                                                    |
| `restoreContentVersion`                                                                                                                             | `manager.versions.restore`                                                                                             |
| `createLocaleVariant`, `assignContentLocales`, `unassignContentLocales`, `setPrimaryContentVariant`, `trashContentVariant`, `restoreContentVariant` | Existing `manager.localeVariants.*` mutations                                                                          |
| `setDefaultContentLanguage`, `regenerateContentRoutes`, `updateContentTemplate`, `setContentLayoutOverride`                                         | `manager.setDefaultLanguage`, `manager.regenerateRoutes`, `manager.template.update`, `manager.routeLayout.setOverride` |
| `createComment`                                                                                                                                     | `manager.comments.create`                                                                                              |
| `requestContentReview`, `decideContentReview`, `cancelContentReview`                                                                                | `manager.reviews.request`, `manager.reviews.decide`, `manager.reviews.cancel`                                          |

```ts
import { updateContent, runDomainCommand } from '@rakun-kit/core'

await updateContent({
  ctx,
  input: { contentType: 'Article', id: articleId, data: { title: 'Ready' } },
})

// One atomic command when the engine is enabled. Await operations sequentially.
await runDomainCommand(ctx, async () => {
  await updateContent({ ctx, input: firstUpdate })
  await updateContent({ ctx, input: secondUpdate })
})
```

Named commands retain validation, ownership, permissions, current editorial
approval and URL conflict checks. `runDomainCommand` also supplies a scoped
`DBTransaction` for trusted server commands with bulk `updateMany`, `delete`,
`clear` and `upsert` operations. Such low-level writes retain ORM validation and
hooks; their caller owns authorization and editorial rules. Tracking applies to
writes through that handle. Ordinary root ORM writes do not acquire domain
reactions automatically. In inline mode, grouping still tracks all writes and
prepares routes once before draining reactions; the database writes are not atomic.

In durable mode MongoDB may repeat a command callback. Keep it limited to sequential database
work; external calls belong to durable subscriptions. Nest named commands inside
`runDomainCommand`, rather than opening an additional `events.transaction` or ORM
transaction around them. Custom transactional subscribers use their supplied
`db` and `emit` APIs.

## Built-in events and reactions

The main entry exports `ContentChanged`, `RoutesChanged`, `CommentsCreated`,
`ReviewsChanged`, `NotificationsRequested`, `NotificationsChanged`,
`RealtimeInvalidated`, `MediaChanged`, `SecurityChanged` and `OperationLifecycle`.
Every definition is version 1. Applications can reference these shared definitions
in additional subscriptions; do not register them again in `eventSystem.events`.
Core uses stable `rakun.*` subscription IDs for its consumers.
The descriptions below refer to commit, durable jobs and retries in durable mode.
Inline mode invokes those same consumers during the call, after preparation,
without a database transaction or persisted deliveries.

- `content.changed` captures resource IDs, operation (`created`, `saved`,
  `restored`, `published`, `withdrawn`, `deleted`) and the previous route URLs.
  The transactional consumer rebuilds the route map as one batch and prepares
  slug redirects before commit, covering deleted assignments, bulk edits and
  child routes. Default-language changes, saved shared templates and layout
  overrides use the same transaction. This conservative batch rebuild favors consistency over
  per-document routing optimizations. URL conflicts abort the whole command.
- `routes.changed` captures the old and new paths. Its durable consumer sends
  the existing authenticated `{ path }` POST to `bootstrap.revalidate`; the
  configured Bun/Next/external host keeps its existing cache invalidation contract.
- `comments.created` and `reviews.changed` capture notification recipients and
  the necessary notification data from the review state at command time.
  Notification creation runs independently of revalidation. Deleted targets or
  users are skipped. The new notification and `manager.notifications.changed`
  event commit together; its consumer publishes the existing inbox/counter topic.
- `manager.realtime.invalidated` publishes the existing content/version/comment
  invalidation topics after commit. Realtime remains UI refresh transport.
- `media.changed` captures obsolete storage keys and affected documents before
  the old metadata disappears. The record is updated or removed before cleanup
  starts. Cleanup and dependent-page revalidation have independent jobs and
  retries. Cleanup preserves protected static assets and skips keys still
  referenced by a current media record. Storage deletion must tolerate replay.
- Deleted collaboration rooms are cleaned by a separate durable consumer.
  Unsaved Yjs sync remains collaboration state and emits no saved/published
  content events, route changes or revalidation jobs.

Media replacements/reimports finish external upload and optimization before
opening the database command. A failed database command cleans the new upload;
a successful command queues old-object cleanup. API success confirms persistence
and queued reactions; it does not wait for external revalidation or old storage
to be removed. Failed reactions are inspectable/retryable through the event
service, using the existing stable job identity. Inline mode instead waits for
those same cleanup and revalidation consumers before returning; a post-command
failure does not remove new storage referenced by the saved media record.

Backups, backup restores and each executed schema migration emit
`system.operation` facts with `attempted`, `succeeded` and `failed` phases.
Password changes/resets, session revocation, IP unblocking, MFA confirmation,
recovery-code regeneration and WebAuthn registration emit the same safe lifecycle
facts. Generic manager user/role commands also emit `security.changed` identifiers.
Authentication, credential issuance and interactive translation retain their
current contracts. These observations contain no credential values, request
payloads, backup reasons, raw error messages or command results.

## Identity and audit compatibility

Initialization explicitly fills legacy notifications' `sourceEventId` with
`legacy:<commentId>` and missing `kind` with `comment_mention`, then replaces the
old `(user, commentId)` unique index with `(user, sourceEventId, kind)`.
Notification IDs, source comment/review links, timestamps and read state stay
intact. Restoring legacy notification backup snapshots applies the same
normalization before inserting them. New deliveries in either mode use the domain event
ID as `sourceEventId`; repeating a delivery preserves the existing row/read state.
The internal source identity is not added to manager HTTP response contracts.

Safe domain audit projection is deduplicated by domain event ID. Media storage
keys, comment/feedback text and recipient snapshots remain private operational
event data and are not copied to the manager audit log. API mutation success and
error events remain automatic and share command correlation IDs. Errors are
recorded at the API boundary after an aborted transaction has unwound.

Scheduled publication/withdrawal uses these same commands with current actor
permissions and approval. Saving scheduled content requires
`input.scheduleDecision: 'keep' | 'cancel'` for normal/collaborative saves and history
restoration; otherwise it fails with `CONFLICT` / `SCHEDULE_CONFIRMATION_REQUIRED`.
Trusted bulk commands accept the same decision as the third `runDomainCommand`
argument. Cancellation and the save commit together. See [schedules.md](schedules.md)
for integrated tasks, linked windows and backup workers. Adapter execution endpoints
and manager scheduling screens remain separate deliveries.
