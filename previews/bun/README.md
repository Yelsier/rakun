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

The demo is a minimal website for the fictional **Forma Studio**. Open
`http://localhost:4200/`, `/services`, `/about`, `/contact`, or `/manager`.
The seeded manager login is
`admin@example.com` / `admin123`. MongoDB defaults to
`mongodb://127.0.0.1:27017/rakun_preview_bun`.

### Demo content

- Four published static pages: Home, Services, Studio and Contact.
- Three service categories: Strategy, Design and Development.
- Six services with a category relation, summary, duration, featured flag,
  deliverables and a contact link. Services and categories are reusable content
  records; they do not have individual public routes.
- **Hero**: eyebrow, heading, introduction and an optional link.
- **Service grid**: an ordered selection of existing services. Editing a service
  or category updates the related cards wherever they appear.
- **Project carousel**: three fictional projects with inline slides, editable
  text, a color selector, optional links and previous/next buttons. Its artwork
  uses CSS, so the seed needs no downloads or external image services.
- The existing page section, rich text, link and counter modules remain
  available. The Studio page includes the rich text editor and client counter.

In the manager, try editing **Services** and **Service categories**, reordering
services inside a page's grid, or adding a Hero or Carousel under **Pages →
Home → Content**. Page sections can be shared; carousel slides are inline.
The contact address uses the reserved `.example` domain and does not receive mail.

Running `bun preview:bun:seed` again updates the demo pages, services and
categories in place, including their module content. It preserves unrelated
records and an existing manager password. Seed outcomes are recorded in the
persistent event log. Use `seed:template` below when you only want the shared
template without resetting page content.

The media library uses Bun local storage in `.rakun/media` (outside the build
output). Override the directory with `RAKUN_MEDIA_DIR` and the private URL signing
secret with `RAKUN_MEDIA_TOKEN_SECRET`. The preview supplies a development secret
by default. Files upload through `/api/media/upload`; public and signed private
URLs are served by the same Bun application.

The shared Template contains the navigation header and studio footer.
Open **Pages → Home → Content**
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

`bun run preview:bun` builds the manager JavaScript and CSS at startup and
watches `manager-react/src`. Changes rebuild the manager and reload open manager
pages automatically, without restarting the preview. The runner uses the Bun
adapter source directly; restarting the command also picks up adapter changes
without a separate adapter build. Ctrl+C stops the runner and its child processes.
Manager reloads wait for JavaScript emission, import rewriting and CSS to finish,
so the running preview keeps serving its previous bundle during a rebuild. A
failed manager build does not publish partially generated files; fixing the
source and completing the next build resumes automatic reloads.
The root preview command prints the complete development output, including bundle
errors, without Bun's workspace log truncation.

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
