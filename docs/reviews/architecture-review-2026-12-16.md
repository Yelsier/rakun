# Rakun architecture assessment — December 16, 2026

[Open the full visual report](./architecture-review-2026-12-16.html).

The report contains six refactoring opportunities with files and line numbers,
friction examples, before/after diagrams, benefits, scope, risks, and deletion
tests. It distinguishes demonstrable problems, hypotheses, and reasonable
choices worth preserving. This is a historical assessment, not a specification
or an approved implementation plan.

## Scope and reference

- Final reference: `3da36fc7514a222e92244853834159ef437e7106`.
- History: 150 non-merge commits between July 29 and December 16, 2026;
  historical adapter paths grouped under their current names.
- Areas: core, manager, adapters, contracts, media, collaboration, and tests.
- Documentation: relevant AGENTS files, manuals, and READMEs, editor architecture,
  and the [transaction and event plan](../plans/event-system.md).
- The original assessment was read-only and generated outside the repository.
  This file and the HTML were added later for archival purposes.
- No refactors were implemented.

## Top five findings

| Priority | Finding | Evidence and friction | Scope and risk |
| --- | --- | --- | --- |
| 1 | Media reads incompatible with relative URLs | `reimportMedia.ts:144–148` passes a browser-valid URL to server-side `fetch`, which rejects it. | Core and storage; medium risk when revising the read contract. |
| 2 | Upload buffered before authorization | `adapters/next/src/index.ts:53–59` and `adapters/bun/src/api.ts:149–153` consume the body before core checks the session, token, and signed limit. | Core, Next, and Bun; medium risk around streams and cancellation. |
| 3 | Duplicated operation execution | Express, Next, and Bun repeat authentication, validation, hooks, and errors. An output-validation error is classified as a client 400. | Core and three adapters; medium/high risk across the full lifecycle. |
| 4 | Editors know the collaborative-save protocol | Page, template, and shared layout coordinate `flush`, mutation, revision, and saved vector. Duplication is demonstrable; data loss was not demonstrated. | Manager initially; medium risk around concurrency and offline mode. |
| 5 | Local storage with divergent rules and behavior | Three implementations, range and cache differences, and Next knows private Express configuration. | Three adapters; medium/high risk around token and route compatibility. |

The sixth candidate is centralizing media-replacement compensation,
coordinated with the existing event plan. The report also explains why contract
and implementation separation, framework adapters, platform capabilities,
and useful collaboration tests should be preserved.

## Initial recommendation

Start by characterizing reimport with a relative URL and private storage.
Then explore centralizing source reads in the media module. It has a concrete
failure and a narrower scope than unifying all operation execution.
No new interface has been chosen yet.

## Verification performed

18 focused tests passed:

- Manager: `yDocument.test.ts` and `indexedDbPersistence.test.ts` — 5 passed.
- Core: `collaboration/service.test.ts`, `media/reimportMedia.test.ts`, and
  `media/replaceMedia.test.ts` — 13 passed.

The minimal `fetch('/api/media/example')` check in Bun 1.4 returned
`TypeError: fetch() URL is invalid`.

No build, full suite, real Mongo, preview servers, or real video were run.
These tests do not cover every full flow identified.
The HTML includes the commands executed and the limits of each conclusion.

## Reading the HTML

Open the HTML in a browser. It includes its own CSS and six before/after diagrams
that remain available offline. Tailwind and the Mermaid dependency graph load
from a CDN and require a connection.
