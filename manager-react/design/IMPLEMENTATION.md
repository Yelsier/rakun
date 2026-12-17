# Manager implementation notes

These notes describe shared implementation boundaries and lessons from the
manager redesign. They are not a change log or an inventory of component styles.
Use [DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md) for current design principles and the
source for current values and behavior. Routine UI changes do not need an entry.

## Shared implementation

- Keep page composition in the internal page recipes and visual values in shared
  CSS tokens. Screen components retain their queries, permissions and operations.
- Filter forms reuse `FilterActions` for the Apply/Reset pair. Forms own native
  submit/reset handlers; the shared recipe owns labels, icons, order and alignment.
  Follow the filter form actions section in `DESIGN_SYSTEM.md`.
- Associate form metadata with the actual focusable control, including custom
  inputs and composite controls. Visual wrappers must not break those associations.
- Preserve each resource's save scope, confirmation behavior and pending state.
  Presentation changes do not justify changes to API contracts or persistence.
- In the visual editor, keep form owners, validation refs and collaboration
  contexts stable while switching the visible inspector. Resolve selections
  through module identity and origin, including repeated references.
- Keep shared documents independently editable and preserve their drafts when
  changing the selected module or layout slot. See [PAGE_EDITOR.md](./PAGE_EDITOR.md).
- Respect native scroll containers when constraining height. Interpret overflow
  measurements alongside intended table scrolling and actual screenshots.
- Preview hosts consume the packaged stylesheet. After rebuilding it, ensure
  visual checks use the new assets rather than a cached development transform.

## Verification boundaries

Use fixtures appropriate to the change and report the checks in the task or PR.
Distinguish source review, builds, automated checks and observed browser behavior.
A stubbed iframe can verify manager layout but does not validate adapter rendering.
A mocked permission response does not establish server-side authorization.

Use isolated data for browser checks. Avoid business mutations when testing only
presentation, and do not commit authentication state or sensitive fixture data.
Keep existing API error and mutation event logging intact; local selection and
viewport changes do not introduce business events.

## Historical evidence

The December 2026 redesign and editor follow-ups included package/CSS builds,
unit tests, lint, Chromium checks and targeted accessibility checks. Coverage
varied by task; it does not establish complete accessibility conformance or every
plugin, permission, media, network and collaboration state.

Local evidence was stored under ignored `.codex/` directories, including
`design-audit/implementation-2026-12-13/` and `page-editor-2026-12-13/`, with
additional targeted fixture results. Those captures and measurements describe the
revision checked at the time and must not be presented as validation of later
changes. Some editor checks used real Bun iframes; others used stubs.

[DESIGN_AUDIT.md](./DESIGN_AUDIT.md) and
[ANIMATION_AUDIT.md](./ANIMATION_AUDIT.md) retain the original findings and review
limits. Consult them when investigating that work, and recheck findings against
current code before treating them as outstanding tasks.
