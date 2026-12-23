# Manager motion audit

Historical document: the locations, measurements, and proposals below describe
the stated review, rather than a specification to update with every change.
See [DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md) for current principles and check
findings against the current code before applying them.

December 13, 2026 · Commit `f1035f7` · Standard `improve-animations` scope:
interactive `manager-react` interface.

Status: audit complete; finding selection pending. This document contains
evidence and proposals, not implemented changes or execution plans.
It is stored in `manager-react/design/` at the user's request, alongside
[DESIGN_AUDIT.md](./DESIGN_AUDIT.md), [DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md), and
[IMPLEMENTATION.md](./IMPLEMENTATION.md).

## Basis and limitations

Static review of components, screens, styles, call sites, and installed
dependencies. No installations, builds, formatters, commits, or data mutations
were run. The interface was not exercised and frames were not measured:
continuity and performance risks are distinguished from defects verifiable
in code. Earlier design screenshots do not demonstrate motion quality.

At review time, the shared policy specified 150/200 ms, `ease-out`, and removal
of decorative transitions under reduced motion, preserving static focus and
selection. This audit does not propose replacing that curve or introducing
an animation library.

## Reconnaissance

- React, TypeScript, and Tailwind 4; Radix components and `tw-animate-css`
  utilities. The package does not use Motion, React Spring, or GSAP.
- Vaul manages drawers; Sonner handles toasts. `@dnd-kit` manages general
  sortables and the Menu field. Module navigation has its own drag behavior
  based on events and DOM-order changes.
- Shared CSS: `src/styles/globals.css:106` defines
  `--manager-motion-fast: 150ms`, `--manager-motion-normal: 200ms`, and
  `--manager-motion-ease: ease-out`. Preview selection uses these tokens in
  `globals.css:269`. The reduced-motion policy is in `globals.css:468`.
- Local motion: Tailwind classes in `components/ui`, selection toolbars,
  editor navigation, and the module picker. JavaScript: FLIP through
  `Element.animate()` and programmatic editor scrolling.
- Character: dense, functional CMS; brief responses, spatial orientation,
  and no decorative animations during repetitive navigation.

Estimated frequencies by task, without telemetry:

| Surface | Frequency | Implementation / criterion |
| --- | --- | --- |
| Button, field, badge, link, row, and tab hover/focus | High, dozens or hundreds per session | Color, shadow, and opacity; do not add bounces or per-row entrances. |
| Sidebar and RichText toolbar tooltips | High | `ui/tooltip.tsx`; currently zoom and movement on every opening. |
| Comment `@` suggestions | High while typing | `ui/mention.tsx`, used in `ContentCommentsDrawer.tsx:1118`; animated entrance triggered by typing. |
| Dropdowns, selects, popovers, and context menus | Medium/high depending on editing | Radix entrances/exits with .95 scale and calculated origin. |
| Relation and reaction hover cards | Medium | `ui/hover-card.tsx`; Radix origin, CSS entrance/exit. |
| Switches and tree, folder, module, and Dynamic Data chevrons | Medium/high | Reversible CSS transitions; immediate logical selection. |
| Desktop and mobile sidebar | Medium | Width/position at a linear 200 ms on desktop; Sheet at 500/300 ms on mobile. |
| Editor navigation overlay | Medium | `edit.tsx:91`; transform/opacity, 200 ms `ease-out`, stays mounted. |
| Array, Menu, and module reordering | Medium; bursts during composition | Dnd-kit and card/navigation FLIP; do not equate DOM synchronization with decorative animation. |
| Module selection/navigation, selection from preview, and module creation | Medium/high | Smooth scrolling and CSS highlight; static outline retained under reduced motion. |
| Dialogs, confirmations, drawers, and toasts | Occasional | Radix/Vaul/Sonner; preserve focus management and presence lifecycles. |
| Content and media multi-selection | Medium; bursts | Toolbar with 200 ms CSS entrance; immediate unmount when selection is cleared. |
| Media: dropzone, progress, loading, and previews | Occasional, repeated progress | Dropzone opacity, spin, transform/clip-path/stroke-dashoffset progress. |
| Query/field skeletons and spinners | Depends on latency | Waiting indicators, covered by reduced-motion CSS; not gratuitous decoration. |
| Module picker with images | Occasional | 1.02 hover zoom at 300 ms; Tailwind already limits hover to compatible devices. |
| Tour | Rare | CSS overlay and scrolling; `tour.tsx:361` checks reduced motion. |
| ScrollSpy | Depends on navigation | `scroll-spy.tsx:24` adapts scrolling to reduced motion. |
| Authentication OTP/caret | Occasional | `ui/input-otp.tsx`; focus feedback and caret blinking. |
| CommandDialog | No usage found outside its internal definition/export | Inherits Dialog; no active command palette is attributed to the manager. |

## Prioritized findings

Ordered by scope and impact relative to cost. HIGH/MEDIUM are the skill's
severity levels; they do not imply functional failures or measured dropped frames.
Paths in this table are relative to `manager-react/src/`.

| # | Severity | Category | Location | Finding | Proposal |
| --- | --- | --- | --- | --- | --- |
| 1 | HIGH | Easing / cohesion | `components/ui/dialog.tsx:77`, `dropdown-menu.tsx:36`, `select.tsx:90`, `popover.tsx:29` | Entrances and exits do not set easing and inherit `ease` from `tw-animate-css`, rather than the approved `ease-out`. | Apply existing tokens to occasional overlays and synchronize content/backdrop. |
| 2 | MEDIUM | Accessibility | `router/dashboard/[contentType]/[edit]/_components/module-reorder-animation.ts:47` and the scroll calls detailed below | Reduced-motion CSS does not cover `Element.animate()` or smooth scrolling explicitly requested from JS. | Check the preference at execution time; skip FLIP and use `auto` scrolling when enabled. |
| 3 | HIGH | Purpose / frequency / origin | `components/ui/tooltip.tsx:23`, `tooltip.tsx:45`, `mention.tsx:61` | Frequent hints repeat zoom/movement, including suggestions opened by typing `@`; each Tooltip also creates its own Provider. | Show suggestions immediately and avoid repeated motion in tooltips; share the Provider to coordinate hints. |
| 4 | MEDIUM | Performance / scope | `components/ui/switch.tsx:17`, `tabs.tsx:67`, `input-otp.tsx:54` | `transition-all` makes properties unrelated to the intended feedback animatable. | Enumerate colors/shadow; keep switch-thumb transform separate. |
| 5 | MEDIUM | Easing / performance / frequency | `components/ui/sidebar.tsx:210`, `sidebar.tsx:221`, `sidebar.tsx:390`, `sidebar.tsx:456` | The sidebar animates width/position/margin and control dimensions; its main transitions are linear and the keyboard shortcut uses the same path. | Remove motion from the shortcut and limit pointer-triggered motion; avoid interpolating internal dimensions and use the approved curve. |
| 6 | MEDIUM | Interruptibility | `router/dashboard/[contentType]/[edit]/_components/module-reorder-animation.ts:41` | Each FLIP creates another animation without explicit retargeting/cancellation; a second reorder may measure elements that are still transformed. | Preserve visual position before replacing the effect and retarget without jumps; test bursts before closing the finding. |

### 1. Overlays outside the approved curve

The installed dependency defines:

```css
--animate-in: enter var(--tw-animation-duration,var(--tw-duration,.15s))var(--tw-ease,ease) /* ... */;
```

Evidence is in
`manager-react/node_modules/tw-animate-css/dist/tw-animate.css:1`;
the existing packaged CSS also shows this fallback in
`manager-react/dist/styles.css:1478`. Both were read without modification.
`dialog.tsx:77` sets duration but not `--tw-ease`; dropdown, select, and popover
also leave the curve unset. The same pattern appears in submenus, context menus,
hover cards, and selection toolbars. Sheet declares `ease-in-out` in
`sheet.tsx:57`, another departure from the approved baseline.

Proposal: 150 ms for small hints that remain animated, 200 ms for
selects/popovers/dialogs, and `var(--manager-motion-ease)` for actual animation
easing. Review each container's overlay too. Do not blindly normalize Vaul,
Sonner, progress, or spinners: they are different patterns. Resolve finding 3
before adding timing to hints that will no longer animate.

### 2. Incomplete reduced motion in JavaScript

FLIP calls `el.animate()` without checking `matchMedia`, with a 220 ms duration.
The `animation-duration: 0.01ms !important` rule applies to CSS animations;
it does not change the duration of the Animation object created by Web Animations.

Explicit scroll calls without a local or caller-side preference check:

- `router/dashboard/[contentType]/[edit]/_context/EditPageContext.tsx:202`:
  `scrollContainer.scrollTo({ top, behavior: 'smooth' })`.
- `router/dashboard/[contentType]/[edit]/_components/ModuleNavigation.tsx:160`:
  the same call when revealing a module.
- `router/dashboard/[contentType]/[edit]/_fields/ListField/ListUI.tsx:336`:
  `viewport.scrollTo({ top, behavior: 'smooth' })` when adding a module.
- `router/dashboard/[contentType]/[edit]/_components/ContentCommentsDrawer.tsx:667`:
  `scrollMessagesToEnd` defaults to `smooth`; sending calls it without an
  argument at line 842. Opening/unread calls already use `auto`.

Proposal: check `(prefers-reduced-motion: reduce)` when each action starts,
preserving DOM/state order, focus, outline, unread marker, and final scroll
position. Use existing Tour and ScrollSpy checks as references. Keep the approved
global policy. Do not change reorder commit timers without reviewing their
synchronization role.

### 3. Frequent hints with repeated motion

`TooltipProvider` has `delayDuration = 0`, but this only removes the wait:
`TooltipContent` still runs `animate-in fade-in-0 zoom-in-95` and slides on
every opening. Each `Tooltip`'s local Provider separates coordination from
the outer sidebar/RichText Provider. This wrapper has no initial 700 ms delay;
that potential finding is dismissed.

`MentionContent` combines zoom/slides without an explicit origin and is used
in the comment composer. Removing animation from this typing surface also
resolves the origin without introducing another positioning mechanism.
This does not propose removing entrances from occasional keyboard-opened dialogs.

Proposal: immediate opening/closing for mentions; tooltips without spatial
motion and with immediate appearance during continuous navigation and keyboard
focus. Preserve content, positioning, Escape, ARIA, filtering, and selection.

### 4. Overly broad transitions

All three controls literally use `transition-all`. Switch already separates
thumb motion in `switch.tsx:25`, so its root does not need to animate dimensions.
Tabs and OTP need state/focus feedback, not unrestricted interpolation of any
property. `SidebarRail` also has `transition-all` in `sidebar.tsx:282`, but it
was not found mounted in `AppSidebar`; it is not used to inflate this finding's
impact.

Proposal: list the properties actually used for color and shadow, preserve
static focus indicators, and do not add a transform to every keystroke.
No measurements demonstrate current jank; the verified defect is the
indiscriminate scope of the transition.

### 5. Sidebar: layout motion and linear easing

The gap animates `width`; the container animates `left,right,width`; labels
animate `margin,opacity`; internal buttons animate `width,height,padding`.
The actual sidebar mounts in `components/app-sidebar.tsx:298` with `variant="inset"`;
the effect may affect available screen/editor space.
The keyboard listener at `sidebar.tsx:86` calls the same `toggleSidebar`.

Proposal: make the shortcut immediate; for pointer interaction, prefer a brief
response using current tokens and avoid animating internal sizes. Interpolating
workspace width requires an explicit choice between preserving layout continuity
and changing its reserved space immediately. Do not impose a page-wide FLIP or
claim dropped frames without profiling. The mobile Sheet's 500 ms alone does
not violate the budget.

### 6. FLIP without interruption management

`capturePositions` collects visual rectangles. `playFlip` reads another rectangle
and calls `el.animate()` inside a loop; it does not retain the returned Animation,
cancel previous effects, or separate final reads from writes.
`ModuleNavigation.tsx:602` and `ListUI.tsx:453` allow new sequences to start;
their 220 ms timers defer React reconciliation rather than cancel effects.

This demonstrates the absence of an explicit policy for overlapping effects;
a visible jump remains a risk to reproduce, not a browser observation.
Proposal: capture visual position, remove the previous effect without losing
that position, and animate toward the final position, batching measurements
before creating effects. Keep the documented DOM-first approach and
synchronization between cards and navigation. Do not block interaction.
The 220 ms value and its local easing are noted as an existing exception;
they are not a separate finding and do not justify changing the deferred
commit to 200 ms.

## Coverage of the eight categories

| Category | Result |
| --- | --- |
| Purpose and frequency | Findings 3 and 5. No decorative route/list entrances requiring general removal. |
| Easing and duration | Findings 1 and 5. No confirmed pure `ease-in` or UI durations outside the budget. |
| Physics and origin | Mentions included in 3. Popover, select, context/dropdown menu, hover card, and tooltip use Radix origin; .95 is appropriate. Centered modal is correct. No `scale(0)` in project code. |
| Interruptibility | Finding 6. Editor overlay and switch thumb already use reversible transitions. Vaul gestures are not rewritten without evidence. |
| Performance | Findings 4 and 5; measurement batching included in 6. No continuous rAF loops or child transforms driven by a parent variable were found. Transform/clip-path progress is allowed; SVG stroke animation is not equated with page-layout animation. |
| Accessibility | Finding 2. Existing reduced-motion CSS policy is deliberate. Tailwind 4 generates `@media (hover: hover)` for the reviewed group-hover cases; unguarded touch hover is not falsely reported. |
| Cohesion and tokens | Findings 1 and 5. Preserve existing tokens, without a new scale or parallel curve. |
| Opportunities | One spatial candidate detailed below; requires visual verification. |

Exceptions and dismissed findings: Sonner uses its 400 ms transitions; Vaul
uses 500 ms and `cubic-bezier(0.32, 0.72, 0, 1)`. Both fit the catalog's
exceptions. They are not asked to shrink solely for exceeding 300 ms.
Global removal of decorative transitions under reduced motion is an approved
decision, not a defect reopened by this audit.

## Additional opportunity

While dragging in the module tree, `ModuleNavigation.tsx:311` swaps siblings
with `list.insertBefore(...)` during `pointermove`; only the active element's
opacity is reduced. Siblings may change position abruptly.
If reproduction confirms a loss of tracking, consider transitioning siblings
from their visual position while keeping the active element attached to the
gesture and preserving the DOM-first approach. Do not add a general entrance
or stagger all modules. This opportunity is separate from fixing interruptions
in the existing FLIP.

## Next phase and planned verification

Initial recommendation: turn 1, 2, 3, and 4 into plans; review 6 with a
reproducible consecutive-reorder case before estimating its solution, and
scope 5 according to observed layout cost. Finding 1 excludes tooltips/mentions
if 3 removes their animation; 2 and 6 share the FLIP helper and must be coordinated.

Phase 3 of the skill requires selecting findings before drafting plans.
No numbered plans were created or changes marked as implemented.
Selected plans must include current code, exact targets, boundaries, and
independent mechanical and perceptual checks.

For later implementation: build CSS and the manager according to its
instructions; test overlays with keyboard/pointer, repeated opening/closing,
reorder before the previous animation ends, and reduced motion enabled before
and during the session. In DevTools Animations, review CSS at 10% speed;
check native scrolling separately. Profile the sidebar and reordering with
extensive content before claiming frame improvements. Preserve focus, selection,
form values, persistable order, and DOM/React synchronization.
