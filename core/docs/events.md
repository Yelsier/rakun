# Events and tasks

The engine powers the built-in content, route, notification and media commands as
well as application/plugin events and tasks. Core always registers its own
versioned definitions and subscriptions. By default, reactions run inline before
the call returns. Set `eventSystem: { enabled: true }` to persist events and jobs
and deliver reactions through the durable worker instead.
See [commands.md](commands.md) for shared commands,
legacy notification migration and the built-in reaction guarantees.
Recurring schedules are available through [schedules.md](schedules.md).
Manager scheduling screens remain a separate delivery. See
[execution.md](execution.md) for adapter lifecycle, protected external ticks,
separate workers and shared scheduler monitoring.

## Register definitions

```ts
import { z } from 'zod'
import {
  defineEvent,
  defineSubscription,
  defineTask,
  getEventService,
  rakunBootstrap,
} from '@rakun-kit/core'

const ArticleSaved = defineEvent({
  type: 'app.article.saved',
  version: 1,
  schema: z.object({ id: z.string() }),
})

const Prepare = defineSubscription({
  id: 'app.article.prepare',
  event: ArticleSaved,
  mode: 'transactional',
  async handle(event, { db, emit }) {
    // Sequential transactional work only. No fetch, mail or other external effects.
    // Other versioned domain facts can be emitted with emit(...).
    await prepareArticleReferences(db, event.data.id)
  },
})

const Notify = defineSubscription({
  id: 'app.article.notify',
  event: ArticleSaved,
  mode: 'durable',
  retry: { maxAttempts: 5, initialDelayMs: 1000, maxDelayMs: 300_000 },
  async handle(event, { idempotencyKey, signal }) {
    await notificationProvider.send({ articleId: event.data.id, idempotencyKey, signal })
    // Return only an explicitly safe, plain JSON result, or nothing.
  },
})

const Rebuild = defineTask({
  type: 'app.article.rebuild',
  version: 1,
  schema: z.object({ id: z.string() }),
  persistent: true,
  async run(input, { db, idempotencyKey, signal, heartbeat }) {
    await rebuildArticle(db, input.id, { idempotencyKey, signal })
    return { articleId: input.id }
  },
})

rakunBootstrap({
  literals,
  contentTypes,
  mongo,
  eventSystem: {
    enabled: true,
    events: [ArticleSaved],
    subscriptions: [Prepare, Notify],
    tasks: [Rebuild],
    executor: { intervalMs: 1000, batchSize: 20, leaseMs: 30_000 },
  },
})
```

`prepareArticleReferences`, `notificationProvider` and `rebuildArticle` above are
application functions. The focused `@rakun-kit/core/events` entry exports the
definitions, service and types without bootstrapping Rakun.

`defineRakunPlugin({ id, eventSystem: { events, subscriptions, tasks } })`
contributes definitions to the same registries. A plugin initializer may use
`context.events` after initialization in both modes. Plugin contributions use
the host's execution mode; they do not enable durable processing themselves.

Event and task identities are `(type, version)`. Subscription IDs are globally
unique and stable. Identifiers accept letters, digits, `.`, `_`, `:`, and `-`,
start with a letter/digit and have at most 200 characters. Versions are positive
integers. Task types beginning with `subscription:` are reserved. Keep each event
definition in one shared server module and reference that same definition in its
subscriptions. Duplicate entries and subscriptions using another schema instance
for the registered event are rejected.

Schemas describe canonical JSON and must validate the same persisted value on
delivery. Avoid non-idempotent transforms. Keep old version definitions/consumers
registered until their pending work drains. Removing a task or subscriber makes
its pending delivery fail permanently with a safe missing-definition code; it
does not silently execute a new schema. New subscriptions receive new events;
registration never replays history.

## Execution modes

After initialization, `getEventService()` is available in both modes. Its `mode`
is `inline` when `eventSystem.enabled` is omitted or false, and `durable` when true.
Both modes validate and dispatch the same event, subscription and task registries.

In inline mode, `transaction(callback)` runs against the ordinary database;
the method name does not promise atomicity in this mode. Transactional subscribers
run during emission as preparation. After the callback succeeds, durable-mode
subscribers and immediate tasks run sequentially from an invocation-local FIFO
queue. Consumer emissions append their reactions to that same queue. Concurrent
invocations have separate queues. There is no global ordering between requests.
Each subscriber receives an independent event snapshot with the same correlation,
causation and delivery identity rules as durable mode.

Inline mode works with standalone MongoDB. It does not store operational events
or jobs, start a worker, retry automatically, or recover work after process loss.
The persistent audit log remains active, including safe domain projections and
delivery failures. After a reaction fails, independent queued consumers still
run; the call then rejects with `InlineDeliveryError`. Business writes already
completed are retained. A callback/preparation failure discards its pending
reactions but cannot roll back its writes either. Avoid blindly retrying a failed
create or external effect. Media cleanup keeps newly referenced storage when only
post-command delivery failed.

Only immediate tasks and non-persistent subscriptions can run inline. Future
dates, deadlines, overlap groups and `persistent: true` require durable mode and
are rejected inline. No persisted task deduplication is available inline.
`processPending()` reports zero work, `health()` reports no pending/failed jobs,
and `cancel()`/`retry()` return false. Queued work has a limit of 1000 deliveries
per invocation; transactional cascades retain the 100-emission limit per callback.
Await all work; starting more event transactions from a completed inline scope
is rejected. Nested event transactions during preparation are unsupported.

`createEventService(db, config, auditLog?, mode?)` defaults to durable mode for
direct service construction; Rakun selects the mode from bootstrap configuration.

## Commit a durable command

After `ensureRakunInitialized()` with `eventSystem.enabled: true`:

```ts
const events = getEventService()
const article = await events.transaction(async ({ db, emit, enqueue }) => {
  const saved = await db.update(Article, articleId, validatedData, { actorId: userId })
  await emit(
    ArticleSaved,
    { id: saved._id },
    {
      actor: { type: 'manager-user', id: userId },
      resource: { type: Article.name, id: saved._id },
      correlationId: commandId,
    }
  )
  await enqueue(Rebuild, { id: saved._id })
  return saved
})
```

The callback and all transactional subscribers may be retried by MongoDB.
Await every database/event operation sequentially. The transaction handle expires
with the callback; nested transactions, parallel ORM operations and raw driver
access remain prohibited. An event validation or subscriber failure aborts the
whole transaction even if application code catches it. Unawaited emission is
rejected. Transactional cascades are limited to 100 emissions per callback.

Each event carries its UUID, version, UTC timestamp, actor/resource and correlation
and causation IDs. A root emission creates a correlation ID when none was supplied.
Nested emissions through the subscriber's context inherit the parent correlation
and point their causation ID to it. Supply the request correlation explicitly when
it must match API audit events. Each subscriber gets an independent input snapshot.

`db.events` is the portable persistence contract, not the application emission API.
Its Mongo `append`/`enqueue` methods require the transaction-bound repository.
They share the same session and lifecycle/rollback guards as ORM CRUD and versions.
Do not open an ORM transaction and then nest `events.transaction` inside it;
start the command through the event service when it needs emission.

`recordEvent()` remains the separate audit API. Existing automatic API failure and
mutation logging is unchanged. Logging an error outside an aborted command remains
the API boundary's responsibility.

## Delivery and retries

Each durable subscriber has its own persisted job. A failed consumer never repeats
a completed sibling. The guarantee is at least once: use `context.idempotencyKey`
(the stable job/delivery ID) for external effect deduplication. No database claim
can make an arbitrary external side effect exactly once.

Jobs have `pending`, `running`, `completed`, `failed`, `cancelled` and `skipped`
states, with scheduled/start/end times and per-attempt history. Claims are atomic;
only the current, unexpired owner can renew or acknowledge an execution. The worker
renews its lease automatically and exposes `heartbeat()` for an explicit check.
An abandoned lease is recovered, preserving the expired attempt. It consumes one
attempt; after the fifth attempt by default the job fails.

Failures use exponential backoff capped by `maxDelayMs`, with randomized delay
between half and the full backoff interval. Override the defaults per task or
durable subscription. Throw `PermanentTaskError('resource.conflict')` for errors
requiring intervention and `SkipTaskError('resource.replaced')` for an intentional
omission. Use static codes matching `[a-z][a-z0-9._]{0,99}`. Arbitrary error messages,
stacks, causes and input payloads are never copied to attempt/audit failure data.
Results are opt-in JSON; the application must choose safe fields.

```ts
const events = getEventService()
await events.enqueue(
  Rebuild,
  { id: articleId },
  {
    id: commandId, // Optional stable command identity for deduplication.
    at: new Date('2027-01-15T10:00:00Z'),
    deadline: new Date('2027-01-15T11:00:00Z'),
    group: `article:${articleId}`, // Optional mutual-exclusion group.
    overlap: 'wait', // Or 'skip'. Independent of the execution deadline.
  }
)
await events.cancel(jobId) // Only pending work; never claims a running job was cancelled.
await events.retry(jobId) // Only failed work; same identity/history, one additional attempt.
```

Reusing a command ID for a different task/version/input is rejected. Re-enqueuing
the same command returns the original job, preserving its original timing and
state. Omit an explicit ID when intentionally creating a new command. A deadline
at/before the scheduled instant is invalid. If the deadline expires before claim,
the job is skipped; without a deadline it remains eligible when processed late.
Overlap groups have a unique running-owner index, including competing executors.
Cancellation is cooperative after execution starts: handlers should respect
`context.signal`; externally completed effects are not undone.

## Execution and shutdown

With a `persistent` platform profile, initialization starts the loop after plugin
initializers complete. `shutdownRakun()` stops claiming, aborts active handler
signals, waits for the active tick and then closes the database. A persistent
handler that ignores cancellation must finish before shutdown can complete.
Rebootstrap stops the previous loop before creating its replacement.

`events.start()`, `events.stop()` and `events.wake()` control the same loop. A wake
after commit accelerates delivery; persisted polling recovers missed wakes and
process restarts. Multiple worker processes may use the same bootstrap/database.
A separate worker can initialize the normal bootstrap and call `start()` even
when its shared configuration uses a serverless profile. Wire host termination
to `shutdownRakun()`.

Serverless/edge profiles do not start a loop. The host can call:

```ts
await ensureRakunInitialized()
await getEventService().processPending({ budgetMs: 5000, limit: 20 })
```

Arrange a protected host endpoint or external worker to call this periodically.
The Next adapter provides `createRakunTaskHandler` and the optional `rakunNext.tasks`
endpoint; see [execution.md](execution.md). Use a roughly one-minute external tick when that
delivery delay is acceptable. `persistent: true` tasks are excluded from bounded
ticks unless `processPending({ persistent: true })` is explicitly requested.

A bounded tick stops waiting for a handler when its budget expires, aborts its
signal, stops renewal and leaves its lease for recovery. A handler that ignores
cancellation may still be executing; idempotency remains necessary. Database I/O
is subject to the driver's timeouts, so the budget is not a hard database deadline.
Persistent-loop ticks allow long handlers and keep renewing their leases. One
service executes jobs sequentially; overlapping ticks return zero processed jobs
while the active tick keeps its own budget. `start()` keeps the worker process
alive until it is stopped.
Batch size accepts 1–1000, lease duration 100–2147000000ms, and interval
1–2147000000ms. Ordinary bounded calls default to 10 seconds and 20 jobs.

`events.health()` reports shared persisted activation/failure timestamps, separate
bounded/persistent activation timestamps, pending/failed counts and overdue work
age. Due schedules not yet materialized and abandoned leases also contribute to
backlog age; future jobs do not. See [execution.md](execution.md) for the monitoring
fields and their limits.
Use `(await getMongoService()).events.listJobs(...)` to inspect statuses, attempts
and safe results server-side. Filters include type, states, event ID, resource,
correlation and time range; at most 200 jobs are returned. This repository is a
trusted server API, not an authorized manager operation.

## Event history and execution diagnostics

The manager's Debug → Events route (`/debugging/events`) lists durable domain
events and task executions in separate views. These are operational records;
`/debugging/logs` remains the persistent audit stream. The scheduling calendar only
shows schedule definitions and their planned dates, never internal subscriber jobs.

`manager.events.list` requires `system.eventLog.read` plus resource read/ownership
permissions. It returns `enabled`, safe metadata-only `items` and an optional
`nextCursor: { at, id }`. Metadata includes type/version, UTC emission time, actor,
resource, correlation and causation. Event data is deliberately omitted, including
for custom events; private authentication resources are excluded. Inline mode
returns `enabled: false` and an empty list because there is no durable history.

Filters are `type`, `resource: { type, id? }`, `correlationId`, UTC `from`/`to`, and
`cursor`. Pagination scans at most 50 events in descending emission-time/ID order;
an empty authorized page can still have a cursor. Tied timestamps do not duplicate
or omit events across pages. No successful read is added to audit; API errors keep
the normal persistent failure audit.

With `system.jobs.read`, event details query `manager.jobs.list` using `eventId`.
The operations also accept `correlationId` to inspect a complete execution chain.
Jobs retain separate resource authorization and expose safe outcomes/attempts,
not inputs. Transactional subscribers complete with the event's commit and do not
create durable delivery jobs. Event emission does not imply every durable consumer
has completed. The execution view also includes scheduled and directly enqueued
jobs, so failed/skipped actions can be diagnosed even when they emit no new event.

Trusted server code can call `db.events.listEvents({ type, resource, correlationId,
from, to, before: { at: Date, id }, limit })`. It returns full domain events, including
data, with a default limit of 50 and maximum 200. This repository does not perform
manager authorization; custom `EventRepository` implementations must provide it.

## Audit and retention

Attempted, completed, failed, expired, skipped, cancelled and manually retried
executions produce safe task audit entries. The entry is written atomically with
its job transition to an audit outbox in that job. Projection to `RakunEventLog`
is independent: audit storage outages do not repeat or block unrelated handlers.
Subsequent ticks recover unacknowledged audit entries. `events.projectAudit()` can
also flush a bounded batch explicitly.

Audit writes use `deduplicationKey`; the default Mongo adapter enforces its unique
index and deduplicates replay after a crash between audit append and acknowledgement.
Custom `EventLogAdapter.append` implementations must honor this optional key with
an equivalent atomic deduplication guarantee. Without it, audit retries can create
duplicate rows. Existing audit calls without a key retain append behavior.

Domain events live in `_rakun_domain_events`; job state and its audit outbox live
in `_rakun_task_jobs`, and shared executor monitoring in `_rakun_executor_health`.
These collections are separate from audit, ordinary content
and content backups. Audit cleanup never removes queued work. There is no automatic
purge or domain-event replay. Do not delete operational collections while deliveries
or audit projections still depend on them. Backup, restore and migration operations
emit safe start/result facts. Legacy notification snapshots are normalized when
restored. Shared execution pausing, obsolete schedule cancellation and exporting
schedule definitions in backups remain pending integration work. Content restores require stopping
workers explicitly; they do not pause other processes or restore schedule definitions.
See [schedules.md](schedules.md) for the available scheduling API, built-in actions
and idempotent backup jobs.
