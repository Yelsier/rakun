# Rakun: transactions, events, tasks, and schedules

Plan agreed during the design review. Deliveries 1, 2, 3, 4, 5, and 6 are implemented;
remaining webhook and backup limitations are described below. This document
covers the full target, beyond the features already available.

## Implementation status

- Delivery 1 completed: portable `DBService.transaction` contract, Mongo
  implementation, propagation to operations and versions, usage guards, and manuals.
- Verification: 18 new tests passed (13 against a temporary replica set),
  type tests and the full monorepo build passed.
- Isolated core suite: 350 tests passed and three existing failures were also
  reproduced on `HEAD` before the changes (two relation fixtures and one
  language-permission case). Running without isolation also leaks mocks across
  files; these issues are outside this delivery.
- Delivery 2 completed: typed/versioned event, subscription, and task registries
  from bootstrap and plugins; portable repository bound to the ORM transaction;
  transactional subscribers and independent durable deliveries; executor with
  renewable leases, recovery, owner-conditional acknowledgement, five attempts,
  backoff with jitter, and permanent errors.
- Includes queryable states, explicit JSON results, pending-job cancellation,
  manual retries that preserve identity, overlap control, per-invocation limits,
  persistent-task classification, and an audit outbox with deduplicated
  projection. Explicit activation through `eventSystem.enabled`; requires
  transactional Mongo. Initialization, shutdown, and rebootstrap manage the
  executor lifecycle according to the configured platform profile.
- Delivery 3 completed: commands shared by APIs, applications, and tasks;
  content, bulk operations, historical restores, languages, templates,
  and layouts with transactional route and redirect preparation.
- Revalidation, deduplicated notifications, realtime invalidation, and media
  and collaboration cleanup through independent durable consumers.
  Explicit notification-identity migration, including old backups.
  Safe start and outcome facts for backups, migrations, and security.
  Without `eventSystem.enabled`, the same events and subscriptions run inline:
  preparation followed by a per-invocation FIFO queue, awaited before responding.
  This mode has no parallel legacy chain, transaction, persistent jobs, or
  recovery; a subsequent failure preserves writes and propagates after the
  independent consumers finish.
- Delivery 3 usage: `core/docs/commands.md`. Webhooks remain pending; delivery 6
  is detailed below.
  Scheduling and the manager calendar are outside this delivery.
- Delivery 2 usage and guarantees: `core/docs/events.md`.
- Delivery 2 verification: 24 new tests passed (22 against a temporary replica
  set), type tests and the full monorepo build passed. Isolated core suite:
  392 tests passed and the same three prior failures were reproduced on
  `a8923ba` in a separate checkout without these changes.

- Delivery 3 verification: 22 new tests passed against a temporary replica set,
  type tests and the full monorepo build passed.
  Isolated core suite: 414 tests passed and the same three documented prior
  failures remained (two relation fixtures and language permissions).

- Delivery 4 completed: persistent one-off and cron schedules with
  `cron-parser`, UTC and project/schedule IANA timezones; independent execution
  windows and overlap policies; transactional materialization, identity by
  schedule/date, revision-based editing, pausing, and pending-job cancellation.
- Built-in publication, selective withdrawal by assignment identity, and
  job-idempotent backup tasks on a persistent worker. Linked windows,
  current permissions/approval, and transactional receipts to recover editorial
  commands without repeating them. `keep`/`cancel` confirmation when saving
  scheduled content; the manager dialog is available from delivery 6.
- Delivery 4 usage: `core/docs/schedules.md`. Global coordination of restores
  with workers and backup of schedule definitions remain pending; current
  backups retain their content-snapshot policy.
- Delivery 4 verification: 26 new tests passed (22 against a temporary replica
  set), 90 event/command/scheduling regression cases passed, type tests and the
  full monorepo build passed. Isolated core suite: 459 tests passed and the same
  three documented prior failures remained; one additional backup recovery/restore
  case was added and passed later.

- Delivery 5 completed: Bun retains its periodic loop and graceful shutdown;
  Express offers its own bootstrap and initializes before accepting requests,
  with shutdown through `shutdownRakun()`. Next applies its serverless profile
  by default and exposes Bearer-protected ticks and health, both in the
  catch-all and on a standalone route, with configurable budget and batch size.
  Explicit profiles and realtime transports retain their configuration.
- External/persistent activations, failures, and overdue-work age are queryable
  across processes, including schedules not yet materialized and abandoned
  leases. Usage, cron/CI, and a separate worker: `core/docs/execution.md`.
- Delivery 5 verification: 18 new tests passed (17 against a temporary replica
  set); 99 core, 33 Next, 7 Express, and one Bun executor regression tests passed.
  Type tests and the full monorepo build passed.
  The full core suite was not rerun in this delivery.

- Delivery 6 completed: Schedules page with a monthly calendar and
  timeline/agenda, server-calculated cron forecasts, and actual executions
  with timezone, dates, delay, attempts, skips, and safe results. Filters,
  explicit bounded pages, and navigation to content, jobs, and audit records.
- Shared operations to query, create/edit built-in actions, pause, resume,
  cancel pending jobs, and retry failures; dedicated schedule and job permissions
  in addition to resource permissions. Custom tasks are displayed without
  exposing their private inputs or allowing their creation/replacement through
  built-in forms.
- Scheduling from the editor and confirmation to keep/cancel dates when saving
  normal or collaborative content and restoring versions. Linked windows share
  a correlation; changing their dates requires cancelling both actions and
  creating a new pair. English and Spanish updated.
- Delivery 6 usage: `core/docs/schedules.md` and `manager-react/docs/index.md`.
- Subsequent UX adjustment: the calendar is for inspection and cancellation.
  Creation uses contextual forms in the content editor and beside backups in
  System; operations retain advanced management capabilities.
- Subsequent correction: the calendar displays only definitions and their dates,
  excluding subscriber jobs and side effects. Debug → Events separates domain
  events from their executions, with states, attempts, and safe results.
  Editor unpublishing moves the entire document/variant to draft, with protection
  against subsequent reassignment of published content.
- Delivery 6 verification: 20 new tests passed (18 against a temporary replica
  set), 95 distinct event/command/scheduling/manager cases verified across runs,
  type tests and the full build passed.
  Playwright against an isolated host with fixtures: calendar, agenda, forms,
  retries, basePath links, keep/cancel/dismiss confirmation, empty/error/permission
  states, 360 px, and dark theme. Axe reported no violations on the checked
  screen. Visual testing uses simulated data; contracts and permissions are
  also verified against real Mongo. The full core suite was not rerun.

## Overview

Build an integrated, extensible system where business operations emit events
and their consumers execute the corresponding reactions.
It will share identity and traceability across events, audit records,
notifications, tasks, and schedules.

Implementation starts with ORM transactions. It then introduces the event
engine, migrates current chains, and adds scheduling and its manager interface.

Core will define the guarantees and shared logic. Adapters will integrate how
the engine runs and wakes up for each deployment. Mongo will be the first
persistence implementation, through contracts prepared for future SQL engines.

## Architecture and public contracts

| Component | Contract and responsibility |
| --- | --- |
| Transactions | `db.transaction(async tx => …)`: ORM operations and participating repositories share commit or rollback. |
| Events | Typed and versioned definitions; persistent emission within a transaction. |
| Subscriptions | Consumers with stable identities, registered by core, applications, or plugins. |
| Audit | Immutable, safe history of facts and outcomes; retains current query APIs. |
| Tasks | Typed definitions and persistent jobs with execution, attempts, results, and recovery. |
| Schedules | Creation and management of one-off or recurring executions, independent of the mechanism that wakes the executor. |
| Execution | Shared engine to process pending work, through persistent integration or external invocations. |

- Add public event, subscription, and task-type registries through bootstrap and
  plugins. Validate duplicate identifiers and incompatible schemas during
  initialization.
- Events will include identifier, type, version, date, actor, resource,
  correlation, and causation. Their data will be explicit and serializable;
  they will never contain request contexts, credentials, or full documents by
  default.
- Separate the operational event log, execution states, and audit history.
  Clearing audit records must not delete pending work.
- Keep `recordEvent()` as the audit API. Domain-event emission will be a
  separate operation with transactional persistence.
- Introduce transactional subscribers for changes that must be prepared before
  the operation commits, and durable subscribers for independent reactions
  after commit.
- Each durable consumer will have its own task and tracking. A revalidation
  failure will not repeat a notification that already completed.
- Delivery will be at least once: stable identifiers, idempotent consumers,
  and deduplication. External effects require their own idempotency or
  idempotency from the receiver.

## Implementation by delivery

### 1. Portable ORM transactions

- Define `DBTransaction` without session types or Mongo-specific options.
- Propagate transactional context through reads, CRUD, uniqueness, `upsert`,
  bulk operations, dependencies, and version history, including cleanup and
  restoration.
- Hooks will receive a `context.db` bound to the same transaction.
- Restrict the handle to the callback: initially no nested transactions,
  parallel operations, or direct access to `rawDB`, backups, or migrations.
- An error in a transactional operation will mark the transaction for rollback,
  even if the callback catches that error.
- Use Mongo driver sessions and retries; document that the callback may repeat
  and must be limited to transactional work.
- Detect unsupported configurations before the callback. Never silently fall
  back to independent writes.
- Review earlier partial changes against this contract; do not treat them as
  a validated implementation until the checks pass.

### 2. Event persistence and task executor

- Save the business change, its events, and pending deliveries in the same
  transaction.
- Run transactional consumers before commit. Their failures roll back the
  entire operation.
- Activate durable consumers only after commit. Recovery will depend on
  persisted work rather than an in-memory signal.
- Implement exclusive claiming, execution expiry and renewal, crash recovery,
  and acknowledgement conditional on the current owner.
- Introduce queryable states: pending, running, completed, failed, cancelled,
  and skipped; retain attempts and safe results.
- Apply five attempts by default, with exponential backoff and jitter,
  configurable by task type. Permanent errors are not retried automatically.
- New subscriptions receive new events. Retrying a failed delivery preserves
  its identity; there will be no automatic replay of the entire history.
- Allow declaration of short tasks and tasks that require a persistent executor.

### 3. Migrate current chains to subscriptions

Extract domain commands shared by APIs, tasks, and applications.
Reactions will no longer be invoked manually from each endpoint.

| Source | Migration |
| --- | --- |
| Save, create, restore, publish, withdraw, or delete content | Emit domain events from the shared flow, including bulk operations. |
| Content and language-assignment changes | Transactional subscribers update routes and redirects, then emit `routes.changed`. |
| `routes.changed` | A durable consumer requests invalidation or regeneration from the corresponding adapter. |
| Comments and reviews | Consumers create idempotent notifications by event, recipient, and type. |
| Notification changes | Publish inbox and counter invalidations through existing realtime. |
| Media replacement or deletion | Preserve the correct persistence order and run subsequent cleanup and revalidation as recoverable jobs. |
| Backups, restores, migrations, and significant security actions | Emit start and outcome facts for audit, observability, and future integrations. |

- Capture data in events before it disappears: previous URLs, recipients
  determined by the current review, and old storage keys for private cleanup.
- Keep permissions, validation, editorial rules, review decisions, and URL
  conflicts inside the corresponding command.
- When a publication commits, its routes and redirects must be ready.
  External revalidation, notifications, and future webhooks will execute
  independently.
- Unsaved Yjs changes remain part of collaboration state; they will not emit
  saved-content or published-content events.
- Use the same events and subscriptions in both modes. Without persistence,
  run preparation followed by accumulated reactions in order within the same
  call. `eventSystem.enabled` activates transactional guarantees and durable
  delivery, rather than a second implementation of the business flow.
- Preserve automatic logging of API errors and successful mutations,
  correlating them with domain events. Errors are logged outside an aborted
  transaction.
- Keep existing notifications compatible through an explicit migration of
  their source identity and deduplication.
- Authentication, credential issuance, and interactive translation retain
  their current contracts; their facts and secondary alerts may integrate
  with events.

### 4. Scheduling and built-in actions

- Support one-off dates, cron recurrences, and multiple schedules for the same
  resource.
- Store instants in UTC, with a project-configurable IANA timezone, UTC by
  default, and per-schedule overrides.
- Use [cron-parser](https://github.com/harrisiirak/cron-parser) to calculate
  recurrences and cover daylight-saving changes with explicit tests.
- Distinguish two policies: an execution window, after which an occurrence is
  skipped; and not-before, which allows delayed execution.
- Keep the overlap policy separate: skip or wait when an execution in the same
  group already exists.
- Deduplicate each occurrence by schedule and planned date. Prevent multiple
  executors from creating the same job.
- Cancel pending jobs; an execution that has already started will not appear
  as cancelled or be undone automatically.
- Introduce built-in publication, content-withdrawal, and backup-creation
  tasks. Applications and plugins may register other tasks.
- Allow publication windows through linked publish and withdraw actions.
  A delayed publication must never execute after its window ends.
- Withdrawal will affect only the scheduled variant and assignments; it will
  be skipped if another variant has replaced them.
- When saving scheduled content, require confirmation to keep the dates with
  the changes included, or allow cancellation of the schedule. A variant
  allows independent content preparation.
- Execute against the latest saved content, respecting current permissions
  and editorial approval. Conflicts remain visible and require intervention.
- Make backups idempotent per job and run them on a persistent worker when
  their duration is incompatible with serverless.

### 5. Adapter integration

- Core will expose bounded processing of pending work and controls to start,
  stop, and wake the executor.
- Bun will integrate the periodic loop with its server and graceful shutdown.
- Express will offer integration with the host lifecycle and `shutdownRakun()`.
- Next serverless will expose a protected, neutral endpoint for external
  invocations, with configurable time budget and batch size.
- Add configuration examples for external schedulers, without requiring the
  Vercel SDK or Redis.
- Post-commit signals may accelerate execution; external or persistent ticks
  will guarantee that pending work is discovered again.
- Allow a separate persistent worker using the same bootstrap and database
  for long tasks.
- Apply each adapter's default platform profile correctly, respecting explicit
  configuration.
- Preserve polling for serverless and the current SSE configuration. Realtime
  remains a UI refresh channel, independent of durable delivery transport.
- Expose the last activation, pending-work age, and failures to detect a
  missing or stopped external scheduler.

### 6. Manager: calendar, timeline, and operation

- Create a Schedules page with a monthly calendar and timeline/agenda.
- Show both forecast occurrences and actual executions: planned time,
  timezone, start, end, delay, skip, and outcome.
- Add filters by resource, action, state, and time range, with navigation to
  content, tasks, and correlated audit records.
- The calendar and agenda are for inspecting or cancelling schedules and
  pending jobs, without creation, editing, pause/resume, or retries.
- Create schedules from their resource: backups in System, beside backups;
  publish/unpublish in the content editor itself. Use simple contextual forms,
  without entering IDs or technical policies. APIs retain advanced management
  options.
- Offer scheduled publication and withdrawal from the editor, including
  warnings when scheduled content changes.
- Display custom tasks even when their creation is configured on the server.
- Introduce dedicated permissions to inspect and manage schedules and jobs,
  in addition to permissions on the affected resources.
- Use existing components, shared contracts, static translations, and
  accessible loading, error, and empty states.

## Verification and acceptance criteria

- Transactions: commit, rollback, versions, hooks, reading own writes,
  concurrency, retries, session release, and rejection of invalid usage.
  Real Mongo through a temporary replica-set instance.
- Events and tasks: crashes before/after commit, repeated delivery, independent
  consumers, execution recovery, competing executors, and notification,
  audit, and backup deduplication.
- Content and routes: URL conflicts, old/new redirects, publication with
  current approval, locales, restores, media, and no revalidation for unsaved
  Yjs changes.
- Scheduling: one-off dates, recurrences, timezones and daylight-saving
  changes, delays, expired windows, no overlap, editing/cancellation, and
  publication/withdrawal of replaced variants.
- Adapters: persistent execution, repeated or concurrent serverless ticks,
  authentication, per-invocation limits, graceful shutdown, and a separate worker.
- Manager: permissions, calendar/timeline, future recurrences, actual states,
  editing warnings, and full traceability.
- Update core, manager, adapter, and affected-package manuals in every delivery.
  Run relevant tests and the full build when exports or shared contracts change.

## Agreed compatibility and limitations

- Transactional Mongo will be required when durable flows are enabled; the
  first milestone will keep normal operations available without transactions.
  Configuration requires a replica set or compatible cluster.
  [MongoDB requirements](https://www.mongodb.com/docs/manual/data-modeling/enforce-consistency/transactions/).
- New contracts will be portable; the SQL adapter remains a future implementation.
- Webhooks are planned through versioned events, stable identity, subscriptions,
  and independent deliveries. Their configuration and HTTP delivery will be
  implemented in a later delivery.
- Initial notifications will target the manager. Email, push, and website users
  will be later channels.
- The timeliness target will be approximately one minute with a suitable
  trigger; that trigger's frequency and availability determine the actual delay.
- Automatic purging will be disabled by default. No cleanup may delete pending
  work or information needed to recover it.
- Backups will separate schedule definitions from operational states. A restore
  will pause execution, invalidate obsolete jobs, and recover schedules pending
  review without replaying old deliveries.
- Deployment will proceed through verifiable deliveries. Each migrated flow
  will have a single subscription-based reaction path, avoiding simultaneous
  execution of the old and new chains.
