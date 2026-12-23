# Manager design system

This is the shared design reference for the manager. It describes reusable
principles and composition patterns. Current token values live in
`src/styles/globals.css`; shared page recipes live in
`src/components/manager-page.tsx`. Those recipes are internal components.

Update this reference when a shared design principle or reusable pattern changes.
Routine adjustments to a component's spacing, alignment, labels, icons, badges or
responsive thresholds belong in code and do not require a documentation change.
Do not catalogue individual screens or maintain a UI change log here.

## Layout and hierarchy

Keep the manager dense, clear and task-oriented. Reuse shared page, list, form
and workspace compositions before introducing a new pattern.

Give each route one main heading and a consistent location for its primary
action. Separate navigation, filters and contextual utilities from resource
actions. Let one container own each inset; avoid duplicated padding and headings.
Use section headings and whitespace to organize content without framing every
small group in another card.

Adapt the composition to available space, including narrow panels, long
translations and zoom. Keep controls reachable and allow text to wrap. Preserve
intentional table scrolling and the editor's internal scrolling.

## Actions and editing scope

Make the primary task easy to find and keep secondary metadata visually quieter.
Use neutral navigation treatments for destinations and action treatments for
operations. Group related controls and keep their order consistent across
similar surfaces.

Save, discard and destructive actions must communicate which resource they
affect. Independent resources need independent controls. Explain shared effects
and respect permissions before offering an action. Preserve pending, disabled,
confirmation and error states when changing presentation.

### Table inspection actions

Tables that open read-only details use the internal `DetailsButton` recipe:
an `Eye` icon in a ghost button at the standard icon size, with a translated
screen-reader label. Keep the trailing column narrow and its header label visually
hidden, as in Logs, Events and Schedule definitions. Avoid a one-off text button
for the same inspection action.

When a table's detail surface already owns a destructive action and its
confirmation, keep that action there instead of duplicating it in the row.
Schedule cancellation belongs in Schedule details. Preserve resource permissions,
pending states and confirmation before mutations.

### Filter form actions

Multi-field filter forms with Apply/Reset actions use the internal
`FilterActions` recipe in `src/components/filter-actions.tsx`. Keep one shared
implementation for alignment, copy, icons, order, size and variants; do not rebuild
the pair in individual screens. This applies to Logs, Events, Schedules and future
filter forms. Individual field clear buttons and immediate column filters retain
their own local controls.

Place the action row below the field grid, spanning its full width and aligned to
the inline end (right in LTR). Apply comes first: the default primary button, `Filter` icon and
the static `filters.apply` translation. Reset follows: an outline button with
`RotateCcw` and `common.reset`. Both use the default button size, the same icon
scale and the shared spacing. Keep visible text and this order when wrapping on
narrow screens; avoid page-specific alignment overrides, small buttons, alternate
reset labels or icon substitutions.

The form owns `onSubmit` and `onReset`; the recipe uses native submit/reset button
types. Reset clears draft and applied filters, validation and pagination according
to the screen's existing default scope. Reset must also work before Apply and
after invalid input. Show validation above the action row through the recipe's
`error` prop so feedback does not alter button alignment. Screens retain their
query, permissions, loading and mutation boundaries.

Check consistency across screens, not just each screen in isolation: compare the
action order, translated labels, icon shapes, height, spacing and inline alignment
in desktop and narrow layouts, including validation and reset behavior.

## Typography, controls and color

Use the bundled interface font, shared type hierarchy and existing spacing,
control, icon and surface tokens. Reserve monospaced text for code and identifiers.
Avoid local copies of shared values or new palettes for an existing semantic role.

Use theme-aware foreground/background pairs with readable contrast in normal,
hover, focus and selected states. Distinguish brand decoration from accessible
action colors. Status and provenance must remain understandable through text or
icons as well as color; secondary badges must not compete with content titles.

Segmented view selectors size each item to its content. Preserve the selected
button's horizontal padding even when neighboring labels have different lengths;
do not force equal widths that squeeze or overflow the longer label. Text view
selectors use the same responsive padding recipe across screens. Icon-only groups
retain the shared control sizing. A layout needing equal-width segments must opt
in explicitly and verify that every label fits within its padding.

## Interaction and accessibility

Use semantic controls with accessible names and associated field labels,
descriptions and errors. Each action has one focusable interactive element;
do not nest buttons or links. Keep focus visible and touch targets usable.

Make essential actions available to keyboard and touch users. Supplement spatial
interactions such as dragging with accessible alternatives. Tooltips supplement
an action's accessible name rather than replacing it.

Dialogs and menus reuse the existing primitives and focus management. Keep long
bodies scrollable, their actions reachable and their dimensions within the
viewport. Controls and explanatory text should not cause avoidable layout shifts.

## Workspaces and feedback

Structure, preview and inspection should stay coordinated without losing field
values, selection, validation refs or collaborative state when panels change.
Make content origin and shared editing scope clear without prescribing a
particular abbreviation, badge style or panel size. See [PAGE_EDITOR.md](./PAGE_EDITOR.md)
for the editor's architectural boundaries.

Use consistent loading, empty, error and permission presentations. Loading
announces its status and preserves useful layout context. Errors show safe,
translated copy; empty states expose relevant permitted actions.

Motion should help orientation and feedback without delaying frequent tasks.
Use the shared motion tokens, allow repeated interactions to interrupt effects,
and respect reduced motion in CSS and JavaScript. Retain static focus and
selection indicators when decorative motion is removed.

## Verification

Match verification to the affected behavior: relevant viewport and panel widths,
long text, themes, keyboard/touch access and reduced motion. Build CSS and the
package when required by the package instructions. Builds alone do not establish
visual or accessibility conformance.

Report checks and their limits in the task or PR. Update design documents only
for lasting shared decisions; historical audits are evidence from their original
review, not specifications to keep synchronized with each UI adjustment.
