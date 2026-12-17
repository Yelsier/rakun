# Scheduling and integrated actions

Scheduling requires `eventSystem.enabled: true` and transactional MongoDB. Configure
the project IANA timezone with `eventSystem.timezone` (default `UTC`). A schedule can
override it. Instants are `Date` values stored in UTC; parse user input with an
explicit offset. The timezone determines cron wall-clock calculations, not a
reinterpretation of a one-off UTC instant.

After initialization, `getEventService().schedules` manages schedules for registered
task definitions. Applications and plugins use the existing `eventSystem.tasks`
registry. These are trusted server APIs; callers own authorization for schedule
management. The manager provides authenticated operations, calendar/agenda and
integrated-action forms as described below.

```ts
import { getEventService, defineTask } from '@rakun-kit/core/events'
import { z } from 'zod'

// Register this definition in bootstrap/plugin eventSystem.tasks first.
const Refresh = defineTask({
  type: 'app.refresh',
  version: 1,
  schema: z.object({ id: z.string() }),
  resource: (input) => ({ type: 'Article', id: input.id }),
  run: async (input, context) => {
    await refreshArticle(input.id, context.idempotencyKey)
    return { refreshed: true }
  },
})

const schedules = getEventService().schedules
const schedule = await schedules.create(Refresh, { id: articleId }, {
  trigger: { cron: '0 9 * * 1-5' },
  timezone: 'Europe/Madrid',
  timing: { mode: 'window', durationMs: 15 * 60_000 },
  group: `article:${articleId}`,
  overlap: 'wait',
})

// Alternatively: trigger: { at: new Date('2027-01-15T09:00:00Z') }.
// Cron supports optional startAt (inclusive) and endAt (exclusive).
const paused = await schedules.pause(schedule.id, schedule.revision)
const resumed = await schedules.resume(paused.id, paused.revision)
await schedules.cancel(resumed.id, resumed.revision)
```

`timing: { mode: 'from' }` is the default: an occurrence remains eligible when late.
`window` gives each occurrence a deadline relative to its planned instant and skips
it when that deadline expires before execution. Independently, `overlap: 'skip'`
omits work while its group is running; `wait` keeps it pending. Different schedules
may target the same resource. Set a common `group` when they must not overlap.
Without a group there is no mutual exclusion.

Recurrences use [cron-parser](https://github.com/harrisiirak/cron-parser), including
its IANA timezone/DST rules. For a daily 02:30 recurrence in Europe/Madrid, the spring
gap runs at 03:30 local on the transition day; the repeated autumn hour produces one
occurrence. Hashed expressions use the schedule ID as a stable seed.

## Persistence, editing and execution

Schedules have `active`, `paused`, `completed` and `cancelled` states and an optimistic
`revision`. `completed` means the one-off or finite recurrence has been materialized,
not that every job succeeded. Inspect jobs separately:

```ts
const schedule = await schedules.get(scheduleId)
const definitions = await schedules.list({ resource: { type: 'Article', id: articleId } })
const jobs = await db.events.listJobs({ scheduleId, limit: 200 })
```

Listing returns at most 200 definitions; use `afterId` with the last returned ID to
page in ID order. A schedule's `nextAt` is its next unmaterialized occurrence. Jobs
retain the original `scheduledAt`, `scheduleId` and `scheduleRevision`, start/end
times, state, attempts and safe result/error code.

`update(id, revision, task, input, options)` replaces the definition and its timing.
A stale revision fails. Pause, edit and cancellation cancel materialized pending
jobs atomically with the definition change. They do not cancel or undo a running
job. Resume retains the paused cursor, so missed occurrences follow their original
execution-window policy. Jobs explicitly cancelled while pausing stay cancelled.
An edit can replace a cancelled occurrence at the same instant, preserving its job
ID and attempt history. It never automatically replays a completed or running
occurrence; failed jobs require explicit `events.retry(jobId)`.

`reactivate(id, revision, { at? })` accepts only cancelled definitions. One-off
dates must be in the future; pass `at` to replace an elapsed date. Recurrences
restart at their next future occurrence in the original timezone, without catching
up cancelled dates. The ID and creation time remain, the revision advances, and
the registered task validates the saved input again. Trusted callers may also
provide refreshed `input` and `actor` options.

`delete(id, revision)` accepts only cancelled definitions and hides them from
`get`, normal lists and the manager calendar. It retains an internal `deletedAt`
tombstone, execution history and the recoverable `schedule.deleted` audit entry.
Deleted definitions cannot be reactivated. Trusted history queries can use
`list({ includeDeleted: true })`; do not physically remove operational records.

Every `processPending` call materializes a bounded batch of due occurrences before
claiming work. Cursor advancement and job insertion share a transaction; the stable
`schedule:<id>:<UTC milliseconds>` job ID deduplicates competing executors and crash
recovery. Each missed occurrence is retained, including expired windows as skipped
jobs. Materialization uses the invocation budget and batch limit; a large backlog
may need several ticks. The persistent loop uses the same path. Scheduling needs
regular ticks, including after restarts; it does not install a host cron endpoint.
See [events.md](events.md) for worker integration, leases, retries and audit.

Definitions live in `_rakun_schedules`; execution receipts for integrated editorial
actions live in `_rakun_task_effects`. Resource coordination uses
`_rakun_schedule_resources`. These are operational collections, separate from audit
and content backups. Do not remove them while schedules/jobs depend on them.
Schedule changes use the same recoverable audit outbox as task transitions; their
projection contains IDs and outcomes, never task inputs.

## Integrated publication and withdrawal

The main `@rakun-kit/core` entry exports `PublishContentTask`, `WithdrawContentTask`,
`CreateBackupTask`, `schedulePublicationWindow` and `scheduleContentWithdrawal`.
Bootstrap registers these definitions automatically; do not register them again.

```ts
import {
  getEventService, PublishContentTask, schedulePublicationWindow,
  scheduleContentWithdrawal,
} from '@rakun-kit/core'

const target = {
  contentType: 'Article',
  documentId: variantId,
  routeKey: 'articles',
  languageCodes: ['en', 'es'],
}
await getEventService().schedules.create(PublishContentTask, target, {
  actor: { type: 'manager-user', id: userId },
  trigger: { at: new Date('2027-01-15T09:00:00Z') },
})

const [publication, withdrawal] = await schedulePublicationWindow({
  ctx,
  input: target,
  startAt: new Date('2027-01-15T09:00:00Z'),
  endAt: new Date('2027-01-16T18:00:00Z'),
})

// Withdraw the currently assigned variant independently of a publication job.
await scheduleContentWithdrawal({
  ctx,
  input: target,
  schedule: { trigger: { at: new Date('2027-01-16T18:00:00Z') } },
})
```

Integrated tasks require a live `manager-user` actor. Each execution resolves the
current user and role and runs shared domain commands with current ownership,
permissions, editorial approval and route-conflict rules. Publication uses the
latest saved document, including confirmed edits, never unsaved Yjs state. Deleted
or trashed publication targets are skipped. Approval/permission/URL conflicts are
permanent failures with safe codes and require intervention and explicit retry.
The task resource is derived from its validated target, ensuring save confirmation
also applies when callers omit `resource`.

A publication window atomically creates two schedules with a common overlap group.
The publication deadline is the window end, checked before the command and again
after route preparation before commit. The withdrawal references that publication's
stable job receipt. Do not edit the two schedules independently to retime a window;
cancel both and create a new pair. Generic `createPair` is available for other linked
actions, with independently managed schedule lifecycles.

The editor supplies `withdrawalScope: 'document'` on its target. This changes the
whole document/variant to `draft`, removing all its public routes, without changing
other variants. Route publication identity is checked against captured assignment
tokens (or the linked publication receipt), so confirmed content edits can keep
their dates while a later reassignment remains protected. Assignments are retained
for future publication. `hidden` is still routable and is not an unpublication.

Without this option, withdrawal with `languageCodes` removes only matching locale
assignments for that document. Each assignment
has a private token changed on reassignment; even replacing a variant and later
assigning it again cannot make an old withdrawal target the new assignment. Other
locales/variants remain published. Removing the last assignment also moves a
visibility-enabled document to draft. If no assignment still matches, the job is skipped.
`scheduleContentWithdrawal` also initializes identities for legacy assignments.
For content without routes/locales, withdrawal requires document visibility and the
captured revision token; it moves only that unchanged publication to draft.
Editorial writes, their events and the safe receipt commit together. Recovery after
commit returns the receipt rather than publishing/withdrawing again.

## Saving scheduled content

Publication state is independent of working edits. Collaborative saves ignore
`_visibility`, including values remaining in rooms created by older clients.
Restoring content history preserves the current visibility of existing content;
recreating a missing visibility-enabled document restores it as draft. Explicit
publication/withdrawal changes take effect immediately without saving local edits
and retain schedules. The manager refreshes the actual routed document state
through the content-version realtime topic, with polling fallback.

`manager.update` and `manager.contentCollaboration.save` accept
`publish: { routeKey?, languageCodes? }` to save and publish together. Approval,
permissions and locale route conflicts are checked by the existing promotion
command; transactional deployments roll back the save if promotion fails. This
uses the same schedule confirmation as an ordinary save. A workflow-only update
does not require save confirmation and keeps schedules unchanged.

Saving content with an active/paused schedule or materialized pending occurrence
requires an explicit decision. Core rejects an unconfirmed save with HTTP 409,
`CONFLICT` and `cause.key: 'SCHEDULE_CONFIRMATION_REQUIRED'`. The existing manager API
audit wrapper records that failure outside the aborted transaction.

After obtaining the user's decision, pass `input.scheduleDecision: 'keep'` to
`updateContent`, `manager.update`, `manager.contentCollaboration.save` or
`restoreContentVersion` / `manager.versions.restore`. The dates remain and the task
will use the saved changes. Pass `'cancel'` to cancel the affected schedules and
pending occurrences in the same transaction as the save. Validation failure rolls
back both. Unsaved Yjs synchronization requires no confirmation.

Trusted bulk commands can use
`runDomainCommand(ctx, callback, { scheduleDecision: 'keep' | 'cancel' })`.
Ordinary ORM writes remain low-level and do not enforce this workflow. A separate
content variant can prepare independent material without editing the scheduled one.
The manager asks for this decision when saving ordinary or collaborative content
and when restoring historical versions. Closing the dialog leaves the content
unsaved. Custom callers must supply the decision explicitly after confirmation.

## Manager operations and permissions

The built-in `/schedules` manager route shows schedule definitions in a monthly
calendar, agenda and Definitions tab. Dates, including past occurrences and completed/paused/cancelled
definitions, use the same server-side timezone/DST rules as the executor. Internal
subscriber jobs and side effects are excluded. Displayed states belong to the
definition: `completed` means it has no next occurrence, not that a task succeeded.
Execution states, attempts and safe results live in Debug → Events; see [events.md](events.md).
Details support confirmed cancellation, deletion of cancelled definitions and
reactivation with a future date for one-off actions. Recurrences resume from their
next future occurrence. Deletion removes the definition from all three views;
execution and audit history remain in Debug. Create schedules in the content
editor or beside backups in Settings → System. Editing,
pause/resume and retry remain supported by the operations below, without controls
on the calendar screen.

The transport-neutral manager clients expose these shared Zod contracts:

| Operation | Purpose | Required permission |
| --- | --- | --- |
| `manager.schedules.list` | Definitions and unmaterialized forecasts | `system.schedules.read` |
| `manager.schedules.save` | Create/replace integrated publication, withdrawal or backup | `system.schedules.manage` |
| `manager.schedules.change` | Revision-checked pause, resume, cancel, delete or reactivate | `system.schedules.manage` |
| `manager.jobs.list` | Real executions and shared executor health, with event/correlation filters | `system.jobs.read` |
| `manager.events.list` | Safe durable domain-event metadata | `system.eventLog.read` |
| `manager.jobs.change` | Cancel a pending job or retry a failed one | `system.jobs.manage` |

These permissions are additional to the affected content's read/update/ownership
permissions; backup operations also require `content.Backup.readAny` or
`content.Backup.updateAny`. Read lists omit inaccessible resources. Private
authentication content types remain inaccessible. Application-defined resources
without a registered content type rely on the system permissions and the task's
server-defined authorization. The executor continues to resolve the original
actor's current resource permissions and approval at execution time.

`schedules.list` requires an ordered `from`/`to` range of at most 93 days and accepts
resource, task type, schedule state and `afterId` filters. It scans at most 50
definitions per page, returns `nextCursor` (pass it as `afterId`), and forecasts at
most 100 occurrences per definition / 500 per page, with `forecastTruncated`.
Definitions themselves are retained even when they have no occurrence in the
range. Occurrences are computed from the trigger across the requested range,
independently of state or the executor's `nextAt`; they describe planned dates,
not successful executions. Use page controls or narrower filters; the UI marks
partial views.
`jobs.list` accepts resource, task type, states, schedule ID, job ID and date bounds,
plus event ID/correlation, with a stable `{ at, id }` cursor across equal planned instants (50 scanned jobs per
page). A page may be empty after authorization filtering and still have a cursor.
Trusted repositories expose the equivalent `JobQuery.before` and
`ScheduleQuery.type` filters. A job ID lookup ignores the other list filters.

`schedules.save` takes an action (`publish`, `withdraw`, `backup`), trigger, optional
timezone, timing and overlap; editorial actions take a target containing
`contentType`, `documentId` and optional `routeKey`/`languageCodes`/`withdrawalScope`;
backups take
optional `contentTypes`. Replacement requires both `id` and `revision`. A new
one-off publication can include `withdrawAt` to create a linked window. Independent
withdrawal replacement captures current assignment identities again. Linked
windows must be cancelled and recreated to change their dates; both schedules are
visible and share a correlation ID. Cancelling one definition does not cancel its
partner. Cancel both when abandoning the entire window.

`schedules.change` takes `id`, `revision` and `action`. `delete` and `reactivate`
require a cancelled definition; `reactivate` optionally takes a future ISO `at`
for one-off actions. Reactivating an independent withdrawal captures current
assignment/revision guards again and uses the requesting manager as actor. Linked
windows cannot be reactivated individually; recreate the pair from the editor.
Responses expose `reactivatable` to distinguish these linked definitions.

Custom tasks and their schedules are visible and their lifecycle is manageable,
but their definitions/inputs remain server-configured. Manager responses never
include arbitrary task inputs, captured withdrawal tokens, lease owners or event
payloads. Custom task results must follow the existing safe JSON result contract.
Every mutation retains automatic success audit and every API error retains
persistent failure audit. Task/schedule transitions also retain the durable audit
outbox; these are distinct from diagnostic logging.

The content editor keeps Schedule visible in its header alongside a compact count
and next-date summary. Its floating panel lists the document's active and paused
publication/withdrawal definitions with planned dates, schedule timezones and
languages, including dates outside the current month. Details support confirmed cancellation without leaving the editor;
the filtered calendar retains history and further definition pages. Definition
state does not represent execution success. The editor offers one-off publication/withdrawal for saved content with
its current document, route and language already selected. Publication can include
an optional linked withdrawal date. Backups are scheduled from Settings → System
for all content, once, daily, weekly or with custom cron. Both forms use default
execution/overlap policies; advanced options remain available through the APIs.
Actions always use saved content; creating a schedule does not
save unsaved collaborative edits. Form dates represent the browser's local zone
and are transmitted as UTC instants; the browser's IANA zone determines cron
wall-clock recurrence. Calendar/agenda use the browser zone and details show the
schedule zone. Backups still require a persistent worker. No scheduler is installed
by opening the manager; configure an adapter trigger as in [execution.md](execution.md).

## Scheduled backups

```ts
await getEventService().schedules.create(CreateBackupTask, {
  contentTypes: ['Article', 'Page'],
}, {
  actor: { type: 'manager-user', id: userId },
  trigger: { cron: '0 3 * * *' },
  group: 'project:backup',
  overlap: 'skip',
})
```

The actor must retain `content.Backup.updateAny`. These tasks are always
`persistent: true`: bounded serverless ticks can materialize them but ordinary
bounded claims exclude them. Run a persistent worker with the same bootstrap and
database. The existing backup lifecycle events record attempted/succeeded/failed
outcomes; task audit adds execution identity and scheduling context.

`db.backups.create({ idempotencyKey })` supports stable server-side identity.
Integrated backups use the job ID, producing a single backup record across retries.
Completed snapshots are reused unchanged. A renewable snapshot lease and isolated
snapshot generations keep partial or expired writers from making a backup restorable;
recovery rebuilds an incomplete generation. Restoration selects only the completed
generation. Content snapshots remain nontransactional across collections, as with
manual backups; callers must retain the existing backup/restore operational policy.
