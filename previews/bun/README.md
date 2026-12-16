# Bun preview

Small MongoDB-backed consumer of `@rakun-kit/bun`. It uses the real Rakun
bootstrap and demonstrates a static CMS route, manager, API, filesystem
modules, the `src/document.tsx` convention, client hydration, navigation, and
path revalidation.

From the repository root:

```sh
bun install
bun preview:bun:seed
bun preview:bun
```

Open `http://localhost:4200/`, `http://localhost:4200/about`, or
`http://localhost:4200/manager`. The seeded manager login is
`admin@example.com` / `admin123`. MongoDB defaults to
`mongodb://127.0.0.1:27017/rakun_preview_bun`.

The media library uses Bun local storage in `.rakun/media` (outside the build
output). Override the directory with `RAKUN_MEDIA_DIR` and the private URL signing
secret with `RAKUN_MEDIA_TOKEN_SECRET`. The preview supplies a development secret
by default. Files upload through `/api/media/upload`; public and signed private
URLs are served by the same Bun application.

To try the rich text editor, open **Pages → Home → Content** in the manager
and edit **Rich text demo**. The Home page renders the saved module.

The shared Template contains a header and footer. Open **Pages → Home → Content**
to see them as locked, collapsed cards. Add modules with the single button at
the end, then drag any card (including the locked ones) to reorder this page. Edit the shared modules in **Template**; the About page uses the
same template.

For an existing preview database, migrate legacy Content slots first using the
repository's `migrate:template-content` command. Then run
`bun run preview:bun:seed-template` to add the demo to an empty template without
resetting page content. This leaves an existing nonempty template untouched.

The development revalidation token defaults to `preview-bun-token` and can be
replaced with `RAKUN_REVALIDATE_TOKEN`.

The preview uses Tailwind CSS v4 through the Bun framework CSS pipeline. Import
`src/styles.css` from `src/document.tsx`, configure the PostCSS plugin in
`rakun.config.ts`, and use utility classes anywhere under `src/`; development
rebuilds them automatically.

## Durable executor

Copy `.env.example` to `.env`, set `RAKUN_EVENT_SYSTEM_ENABLED=true`, and use a
replica set or compatible cluster in `MONGO_URI`. The default remains inline mode
for standalone MongoDB. `rakun.config.ts` configures one-second ticks, batches of
20 jobs and 30-second renewable leases.

`bun run preview:bun` starts the periodic executor during server initialization;
no HTTP request is needed to discover scheduled work. Ctrl+C/SIGTERM uses the Bun
adapter's existing graceful stop: HTTP, watchers and the executor stop before
MongoDB closes. SSE remains the preview's default UI refresh transport.

For demo jobs with queryable results, external ticks and a separate worker, see
the [Next preview](../next/README.md#durable-tasks-external-ticks-and-worker).

Production smoke test:

```sh
bun run --filter @rakun-kit/preview-bun build
bun run --filter @rakun-kit/preview-bun start
```
