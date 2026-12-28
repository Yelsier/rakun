# @rakun-kit/preview

Local preview app for developing `@rakun-kit/manager-react`.

Run the tenant HTTP integration journey with
`RAKUN_TEST_MONGO_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' bun run --filter @rakun-kit/preview test:tenants`
from the repository root. It uses dedicated disposable `cms_test_*` databases,
real Express HTTP requests and the Next/Bun Fetch handlers. Use a standalone URI
to verify requests/previews and rejection of transaction-dependent acceptance.
The integration tsconfig binds the adapters to one source core instance.

It runs:

- an Express Rakun API from `server/index.ts`.
- a Vite React app from `src/main.tsx`.
- aliases that point Vite directly at `../manager-react/src` and `../core/src`.

That means UI edits in `manager-react/src/**/*.tsx` hot reload without building
`@rakun-kit/manager-react`.

## Setup

```sh
cp previews/express/.env.example previews/express/.env
bun install
bun run preview
```

Open:

```txt
http://localhost:5173/backend
```

Default seeded login:

```txt
admin@example.com
admin123
```

## Environment

`previews/express/.env`:

```txt
MONGO_URI=mongodb://localhost:27017/rakun_preview
PORT=4100
VITE_PORT=5173
API_BASE_PATH=/api/rakun
MANAGER_BASE_PATH=/backend
RAKUN_MEDIA_DIR=.rakun/media
RAKUN_MEDIA_TOKEN_SECRET=dev-local-token-secret
SEED_PREVIEW=true
PREVIEW_ADMIN_EMAIL=admin@example.com
PREVIEW_ADMIN_PASSWORD=admin123
PREVIEW_ADMIN_NAME=Preview Admin
RESEND_API_KEY=
RAKUN_MAIL_FROM=
RAKUN_MAIL_TO=
RAKUN_MANAGER_URL=http://localhost:5173/backend
```

## Scripts

```sh
bun run preview
bun run preview:api
bun run preview:web
bun run preview:mail
bun run preview:mail:check
```

From inside `previews/express`:

```sh
bun run dev
bun run dev:api
bun run dev:web
```

## Durable executor and host lifecycle

Set `RAKUN_EVENT_SYSTEM_ENABLED=true` in `.env` and point `MONGO_URI` at a replica
set or compatible cluster. The default remains inline mode for standalone MongoDB.
`server/index.ts` awaits `initializeRakunExpress()` before listening, so scheduled
work can run without waiting for the first HTTP request. Its explicit
persistent/SSE platform retains the existing manager transport.

On SIGINT/SIGTERM the host stops accepting requests, closes open SSE responses,
drains HTTP and the seed, then awaits `shutdownRakun()`. Core stops claiming tasks,
aborts active handler signals and closes MongoDB after the current tick finishes.
Run `bun run preview:api` and stop it with Ctrl+C to exercise this path.

For visible demo jobs, external ticks and a separate worker, use the
[Next preview](../next/README.md#durable-tasks-external-ticks-and-worker).

## Mail preview and Resend smoke test

The sample template lives in `emails/WelcomeEmail.tsx` and exports typed
`previewProps`. Open the JSX Email preview or run its compatibility check with:

```sh
bun run preview:mail
bun run preview:mail:check
```

To send that template through the real Resend adapter, configure
`RESEND_API_KEY`, `RAKUN_MAIL_FROM` and `RAKUN_MAIL_TO` in `previews/express/.env`, then
run:

```sh
bun run preview:mail:send
```

This command is opt-in and is never executed by the normal preview or test
scripts.

When `RESEND_API_KEY` and `RAKUN_MAIL_FROM` are configured, the manager account
recovery flow is also enabled. `RAKUN_MANAGER_URL` is used as the public base
URL in password reset emails.
