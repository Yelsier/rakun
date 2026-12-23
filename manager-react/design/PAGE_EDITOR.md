# Visual page editor

The editor coordinates structure, live preview and field inspection. This document
covers architectural boundaries; shared visual principles live in
[DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md). Current dimensions, breakpoints, labels
and control treatments belong in the implementation.

## Editing state and identity

The structure follows rendered order and distinguishes page content, shared
template entries and route layout slots. Selection must identify the intended
instance even when a document is referenced more than once or modules from
different origins are interleaved.

Keep form state, validation refs and collaborative contexts alive when switching
selection, inspector sections or responsive surfaces. Changing the visible panel
must not discard edits or create a separate editing session.

Nested blocks and compound array items participate in that same selection tree.
The parent inspector owns compact navigation buttons, while each child keeps its
fields mounted in an independent inspector portal. Preserve parent identity so
tree selection, back navigation, validation and reordering address the same item.

## Preview and save scope

Publication status belongs to the saved document and is refreshed independently
from working fields. Never put it in the local/collaborative editing snapshot or
restore it when saving, discarding or restoring historical edits. Group publication
and scheduling beside Save, and distinguish publishing saved content from saving
and publishing current edits. Keep Schedule and a compact pending-action summary
visible beside these actions. Full dates and schedule management belong in an
overlay so they do not push the workspace down. Immediate withdrawal keeps pending
edits intact.

The built-in dashboard owns a single editor header. An internal portal keeps the
toolbar in the editor's form/collaboration contexts while rendering it in the
layout header; navigation remains owned by the layout. Presence stays visible
beside Editor options; the other header metadata and secondary controls live in
that panel. Keep equal space above and below header controls rather than adding
another workspace inset below them. Custom layouts without this
internal slot retain the local toolbar. Never move or remount field owners to
achieve this composition.

Fit the website viewport into the canvas independently of the manager's own
responsive layout. Keep preview selection and the inspector coordinated, and
preserve the iframe when changing the surrounding workspace.

Keep page/template save behavior and independent shared-document save scopes
explicit. Reuse the existing collaboration and permission contracts. Local
selection, panel and viewport state do not create persistent business events.
Route layout selection and shared-document editing are separate inspector views.
Open the shared editor explicitly and retain its mounted form and draft when
returning to slot selection or switching inspector sections.
Inspector back navigation uses one control to the left of the heading, for both
nested items and shared layout editors. The current view determines its parent;
do not repeat back actions inside the form.

Preview integration should tolerate optional host capabilities. Inspect the
adapter's supported contract before changing bridge messages or selection rules.
Public host configuration and protocol details belong in the package manuals.

Routine visual adjustments do not require updating this document. Update it when
editing-state ownership, identity, save boundaries or preview responsibilities
change. Report verification and its limits in the task or PR.
