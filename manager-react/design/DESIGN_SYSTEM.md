# Manager design system

Approved for implementation by the request of 13 December 2026. Values live in
`src/styles/globals.css`; internal compositions live in `components/manager-page.tsx`.
These components are not public package exports.

## Layout and actions

`ManagerPage` owns page padding: 4 spacing units on mobile, 6 from tablet; block
padding and section gaps use 6 units. The dashboard layout only pads its global
header. Lists have an 80rem maximum, administrative forms 64rem, workspaces use
available width. The content editor keeps its own internal scrolling and insets.

Use one `PageHeader` and h1 per route. Put Create in its actions, and filters,
tabs and existing searches in `ListToolbar`. Do not add searches or actions.
`FormActions` keeps a resource's Save visible at the top; independent forms use
their section header (Profile, Home page, selected literal). It must never imply
that it saves other sections. `WorkspaceToolbar` puts utilities first and the
primary action last. In the editor: status, Discard, Save and save options.

Hubs use neutral `SettingsLink` navigation, in one/two/three columns. Preserve
routes, permissions, tour targets, callbacks, confirmations and pending states.

## Type, controls and semantics

Inter Variable is bundled and used for body and headings. Page titles use
1.5rem/2rem 600; sections 1.125rem/1.5rem 600; field labels .875rem/1.25rem 500;
metadata .75rem/1rem 400. Mono is reserved for code and identifiers.

Controls use 9 spacing units, compact controls 8, coarse pointer targets at least
11 (44px). Action icons use 4 units and navigation icons 5. Control/surface radii
alias the existing medium/large radii. One focusable element per action; use
`Button asChild` for links, buttons for callback pagination, associated labels
for controls and real accessible text for boolean indicators. Column action
headings may be visually hidden; `RowActionsTrigger` shares their menu control. Dynamic Data remains visible and keyboard and
touch accessible, with a compact unlinked control.

## Color and motion

Brand green remains #2abb67. Light action/sidebar green is #166534 with white
text (7.13:1; 90% hover over white approximately 5.67:1). Dark action green keeps
dark foreground; sidebar uses the same accessible pair. Status tokens define
foreground/background/border in both themes for draft, hidden, published,
success, warning, error and offline. Preserve text/icons alongside color.

Motion uses 150ms/200ms and ease-out. Reduced motion removes decorative animation
and transitions while preserving static focus and selection indicators.

## Dialogs and states

Dialog sizes are standard (32rem), wide (48rem) and workspace (80rem), all bounded
by viewport minus two insets. Long bodies scroll; footers remain visible and
order existing secondary actions before primary actions in the DOM. Keep
existing close-only flows and Radix focus management.

`PageState` shares loading, empty, error and permission presentation. Loading
announces its status and uses aria-busy; errors expose only existing safe copy.
Empty sections stay compact and only show existing permitted actions. No new
network recovery behavior belongs to this visual change.

## Verification

Build CSS and the manager package. Review mobile (including narrow widths),
tablet, desktop, zoom, long text, both themes and keyboard navigation. Preserve
intentional horizontal table scrolling and cursor pagination. Record actual
coverage and remaining fixture limits in `IMPLEMENTATION.md`; builds alone do
not establish visual or accessibility conformance.
