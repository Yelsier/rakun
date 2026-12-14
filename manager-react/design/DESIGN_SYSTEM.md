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

## Visual page editing workspace

Approved by the page-editor implementation request of 13 December 2026. Routed
content with preview uses a persistent left structure tree (256px initially),
center scaled page canvas, and right inspector (360px initially). Desktop panel
widths are adjustable; below 1280px the tree becomes an overlay, and below 768px
Structure/Preview/Edit are alternate surfaces of the same mounted workspace.

Use the existing Inter, control, status, focus and motion tokens. Source badges
identify Content, Template and Layout independently of color. Info/SEO sit above
the tree; Variants/History below it. Resource actions remain in their current save
scope. Shared layout documents have explicit independent Save/Discard controls.
Viewport scaling is a canvas behavior, not a responsive breakpoint of the site.
Selection opens one field subtree while all editor owners/refs remain mounted.
Tree module origins use compact C (Content, blue) and T (Template, violet)
badges, with dedicated `--manager-source-*` foreground/background/border tokens
for both themes. Full source names remain in row accessible labels and badge
tooltips on hover/focus. Badge controls are siblings of module-selection buttons,
avoiding nested interactive elements; selecting either opens the same module.
Preview selection uses a temporary 1.5-second outline, restarting on a new
selection; it does not leave a permanent frame on the web page. Explicit
inspection-mode hover feedback remains available. Reduced motion keeps the
temporary indicator static and avoids smooth scrolling.

Module tree rows use a context menu for sibling movement, removal and eligible
Content-to-Template moves; do not show inline up/down arrows. Preserve drag
handles and Alt+Up/Down on the focused row or its open menu, and support Shift+F10
and touch long-press for the menu. Handle focus is not required for reordering.
Keep movement labels plain; do not append keyboard-shortcut hints to their text.
Template mutations respect template update permission and show shared scope;
removal asks for confirmation and retains referenced documents.
The root tree has one Add module action. Its picker defaults to Content and
offers a shared-template checkbox when template editing is permitted. Checked
scope uses the template's allowed module catalogue and explains its shared effect;
closing the picker resets the scope. Nested pickers keep their parent scope.

The inspector heading owns the selected module icon, title and actions menu.
Do not repeat the module heading inside the field body. Preserve contextual
badges, conditional-visibility information and independent shared-save controls.

Shared-module status occupies its own line above the actions. Discard and Save
fill the available width with an 8px gap: stacked in narrow containers, two equal
columns from 384px of content width. Long action labels can wrap.

Field header actions use their intrinsic width. Labels and actions share a row
while their actual contents fit; do not reserve a fixed flex basis for compact
icons, which would prematurely stack headers in a narrow inspector.

Regular field headers (label, actions and optional description) leave 8px before
their control. Keep separation between fields independent from this small gap.

SEO owns its inspector insets: its tab bar and bodies use 12px horizontal padding,
without an additional workspace inset. The Metadata/Analysis bar is 44px tall.

SEO analysis inside the inspector uses open sections with compact subsection
headings and whitespace; single dividers separate report actions and history.
Avoid enclosing each block in a Card with page-sized padding. Checks use rows
with status text/icons, saved reports use selectable rows, and empty states stay
inline. Google and social previews keep one frame to represent their output;
do not add another card around that frame.
