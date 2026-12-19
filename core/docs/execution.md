# Running durable tasks across adapters

Enable `eventSystem: { enabled: true }` on a transactional MongoDB deployment.
See [events.md](events.md) for delivery, leases and cancellation, and
[schedules.md](schedules.md) for one-off and recurring schedules.

## Runtime ownership

| Host | Default profile | How work is discovered | Shutdown |
| --- | --- | --- | --- |
| Bun server | persistent, SSE | Core loop starts during server initialization | `await app.stop()`; `startRakunBun()` also handles SIGINT/SIGTERM |
| Express | persistent, polling | `await initializeRakunExpress(bootstrap)` before listening, or initialization on the first API request | Host awaits `shutdownRakun()` |
| Next | serverless, polling | Authenticated external POST ticks | Invocation budget; persistent hosts/workers use `shutdownRakun()` |

Adapters supply defaults when they own bootstrap. An explicit `bootstrap.platform`
is preserved in full, including deployment and realtime. If the application calls
core `rakunBootstrap()` first, configure its platform explicitly with the adapter's
`createNextPlatform()`, `createExpressPlatform()` or `createBunPlatform()`.
Already bootstrapped configuration is not replaced by an adapter's defaults.

Commit notifications only accelerate the loop in the same process. Periodic
polling or external ticks rediscover persisted work, including writes from other
processes and future schedules. Realtime polling/SSE only refreshes manager UI;
it is independent of task delivery and must retain its existing configuration.

## Protected Next endpoint

The main `@rakun-kit/next` entry exports `createRakunTaskHandler`. It has no
provider SDK dependency. A dedicated route can share the application's bootstrap:

```ts
// app/api/tasks/route.ts
import { createRakunTaskHandler } from '@rakun-kit/next'
import { createRakunBootstrap } from '@/server/bootstrap'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// Set the host's invocation timeout above the processing budget with I/O margin.
export const maxDuration = 30
const handler = createRakunTaskHandler({
  bootstrap: createRakunBootstrap,
  token: process.env.RAKUN_TASK_TOKEN!,
  budgetMs: 5000,
  limit: 20,
})
export const POST = handler
export const GET = handler
```

Alternatively, `rakunNext({ bootstrap, tasks: { token, budgetMs: 5000,
limit: 20, path: 'tasks' } })` mounts the same handler at `/tasks` relative to
the catch-all API route. The endpoint is absent unless configured. `path` defaults
to `tasks`. No extra integration list entry is required.

Both GET (health) and POST (process) require `Authorization: Bearer <token>`.
Responses use `Cache-Control: no-store`. Unsupported methods return 405,
invalid credentials 401, disabled durable mode 409, and unexpected failures 500.
Errors use the persistent API event log; successful POSTs record
`tasks.process.succeeded`. Neither response nor audit copies tokens, request
payloads, task inputs or internal failure messages. Task lifecycle events retain
their existing audit coverage.

Limits are server configuration, never request parameters. `budgetMs` defaults to
5000 and accepts integers from 1 to 2147000000; `limit` defaults to 20 and accepts
1–1000. Authentication and initialization happen before the processing budget.
Ticks exclude `persistent: true` tasks, including backups. Repeated/concurrent
ticks retain atomic claims and occurrence deduplication. Database driver I/O can
outlast the budget. A handler that ignores its aborted signal can continue after
the response, so effects still require idempotency.

## External scheduler examples

Invoke the endpoint about once a minute when that delay is acceptable. The host
must be reachable even when nobody uses the manager. For a Unix cron host, supply
`RAKUN_TASK_URL` and `RAKUN_TASK_TOKEN` securely in that host's environment:

```cron
* * * * * curl --fail --silent --show-error --max-time 25 -X POST -H "Authorization: Bearer $RAKUN_TASK_TOKEN" "$RAKUN_TASK_URL"
```

A CI scheduler or any HTTP scheduler can make the same request. For example,
a GitHub Actions workflow can use repository secrets without an additional SDK:

```yaml
name: Rakun tasks
on:
  schedule:
    - cron: '*/5 * * * *'
  workflow_dispatch:
jobs:
  tick:
    runs-on: ubuntu-latest
    steps:
      - run: curl --fail --silent --show-error --max-time 25 -X POST -H "Authorization: Bearer $RAKUN_TASK_TOKEN" "$RAKUN_TASK_URL"
        env:
          RAKUN_TASK_URL: ${{ secrets.RAKUN_TASK_URL }}
          RAKUN_TASK_TOKEN: ${{ secrets.RAKUN_TASK_TOKEN }}
```

Choose a scheduler whose supported frequency and availability match the desired
delay; its dispatch timing determines punctuality. Do not rely on an invocation
remaining alive after the HTTP response, or on browser polling to process tasks.

## Express lifecycle

```ts
import express from 'express'
import { initializeRakunExpress, rakunExpress, shutdownRakun } from '@rakun-kit/express'
import { createRakunBootstrap } from './bootstrap'

await initializeRakunExpress(createRakunBootstrap)
const app = express()
app.use('/api/rakun', rakunExpress())
const server = app.listen(3000)
let closing = false
const close = () => {
  if (closing) return
  closing = true
  server.close(async () => {
    await shutdownRakun()
  })
}
process.once('SIGINT', close)
process.once('SIGTERM', close)
```

The host owns HTTP draining, open SSE connections, signal registration and its
shutdown timeout. `initializeRakunExpress` starts the configured core loop before
the first request. The router also accepts `bootstrap` for lazy initialization;
lazy initialization alone cannot discover schedules before the first request.
The adapter never installs process signal handlers automatically.

## Separate persistent worker

Use the same bootstrap definitions, services, secrets and database as the API.
No HTTP server, Redis or framework SDK is required:

```ts
// worker.ts — run with bun worker.ts (or the application's TypeScript runner)
import {
  ensureRakunBootstrap, ensureRakunInitialized, getEventService, shutdownRakun,
} from '@rakun-kit/core'
import { createRakunBootstrap } from './bootstrap'

ensureRakunBootstrap(createRakunBootstrap())
await ensureRakunInitialized()
getEventService().start()
let closing = false
const close = () => {
  if (closing) return
  closing = true
  void shutdownRakun().catch(() => { process.exitCode = 1 })
}
process.once('SIGINT', close)
process.once('SIGTERM', close)
```

`start()` is idempotent and can activate a persistent loop even with a shared
serverless bootstrap. It claims short and persistent tasks, renews leases and
keeps the process alive. Other API/worker processes may safely compete for work.
`wake()` accelerates an already started loop; it does not start a serverless loop.
`stop()` stops claims, aborts active handler signals and waits for active work;
`shutdownRakun()` awaits it before closing MongoDB. Handlers should cooperate with
the signal. External effects already completed are not undone.

## Monitor scheduler health

`await getEventService().health()` and the protected GET endpoint expose:

- `lastActivatedAt` and `lastFailureAt` persisted across all API/worker processes.
- `lastBoundedActivationAt` for external bounded ticks and
  `lastPersistentActivationAt` for persistent ticks. A separate worker does not
  mask the absence of external ticks.
- `pending` (pending/running jobs, including future jobs), `failed` (terminal
  failures), `oldestPendingAt` and `oldestPendingAgeMs`.

Backlog age includes due jobs, expired running leases and active schedules whose
next occurrence has not been materialized. Future work does not increase age.
Before any tick, activation timestamps are absent; age can still reveal a stopped
scheduler. With no overdue work, age is zero. Timestamps record tick activation,
not a continuous liveness heartbeat; a long running task can keep a worker busy
without another tick. Alert thresholds must account for invocation frequency,
task duration and expected backlog. Health reads do not create audit entries.

The portable `EventRepository.recordActivation(now, persistent, failed?)` method
stores monotonically increasing activation/failure timestamps; repository
`health(now)` combines them with backlog and failures. Mongo stores the singleton
in `_rakun_executor_health`, independently of content backups and audit retention.
Custom repositories must implement the same contract.
