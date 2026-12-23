# DESIGN AUDIT RESULTS

Historical document from the December 11, 2026 review. The states,
measurements, and proposals below reflect that review and are not maintained
with every UI adjustment. The current reference for shared principles is
[DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md); check findings against the current code
before treating them as outstanding tasks.

**Overall Assessment:** The manager shares primitives, but each screen chooses its own composition: action placement, titles, margins, and hierarchy vary between equivalent tasks. The solution is to document and apply screen patterns over existing components; there are also verifiable contrast, accessibility, and mobile-layout problems that should be resolved first.

Audit: December 11, 2026. Status: proposal pending approval; the interface has not been changed.

────────────────────────────────────────────

## PHASE 1 — Critical

Hierarchy, usability, responsive behavior, and consistency that affect usage.

- **P1.1 · Page actions:** Roles saves before the form on the right; SEO and llms.txt save at the bottom on the left; Account integrates Save into the field row → use a shared header with the title on the left and page action on the right; single-resource forms keep that action visible while fields scroll → users should find the same action in the same place. In Account, Save belongs exclusively to Profile: keep it in that section's header without suggesting it saves MFA or sessions.
- **P1.2 · List actions:** Content mixes tabs, search, and creation; Users, Languages, and Roles show an isolated button; Redirects and Robots interleave a descriptive card, button, and table; Paths also aligns search to the far right → use a shared title/action header, secondary filter/search toolbar, and common pagination footer → avoid learning a different composition for each list. Do not add search to screens that lack it.
- **P1.3 · Primary contrast:** axe reproduces approximately **2.49:1** for white text on the primary green, both on buttons and active navigation in light mode → separate brand green from the semantic action color and require at least 4.5:1 for normal text, including hover → the defect lies in a shared token and propagates throughout the application. The color proposal and ratios are detailed below.
- **P1.4 · Mobile API explorer:** `ApiTest` uses `grid-cols-[20rem_minmax(0,1fr)]` without adaptation; at 390 px the list consumes almost the entire screen and details are clipped → stack list and details below the desktop breakpoint, with bounded list height and vertical scrolling for details → both surfaces must be readable and operable. Preserve existing selection, search, and playground.
- **P1.5 · Mobile permissions:** `EditRole` keeps four columns at every width; the mobile screenshot shows compressed, overlapping permission labels → use one column on mobile, two on tablet, and four on desktop, with each checkbox and text forming a flexible unit → permissions should be readable and unambiguous to activate. Do not change permission dependencies or identifiers.
- **P1.6 · Shared semantics and keyboard:** some fields and switches lack accessible names, the eye button in Paths is unnamed, links sit inside buttons, and pagination uses anchors without `href` with clicks on the `li` → associate labels with controls, name every action, and use one focusable interactive element per action → the same design must work with keyboard and screen readers. axe confirms `label`, `button-name`, `link-name`, `nested-interactive`, and unresolved ARIA references in the content list.
- **P1.7 · Navigation and action hierarchy:** Settings presents ten navigation destinations as primary green buttons with 80 px icons; Debugging repeats the pattern → represent these destinations as neutral navigation links and reserve primary styling for the main task → choosing a section should not compete visually with Save or Create.
- **P1.8 · Editor header:** Save shares a row with collaboration status and has Discard to its right; the global header adds language, variant, and presence → keep global context above a document toolbar, with utilities on the left and Save/save options as the last group on the right → the primary action should retain a recognizable anchor when the toolbar wraps on mobile. Preserve all options, confirmations, permissions, and pending states.

**Review:** These corrections establish structure and remove confirmed barriers. Approve the action contract, contrast token, and two responsive changes first; then migrate screens to that structure while preserving current operations.

────────────────────────────────────────────

## PHASE 2 — Refinement

Spacing, typography, alignment, iconography, and density.

- **P2.1 · Margins and widths:** `container mx-auto ... py-10` predominates, but some screens add `px-4` and others do not; Media and API start from another container; the editor adds its own insets → use one page recipe and explicit `list`, `form`, and `workspace` variants, with a single padding owner → align titles, tables, and actions without doubled margins.
- **P2.2 · Titles and headings:** System, Logs, and Policies use `h1`; other titles are `CardTitle`, which renders a `div`; Users/Languages/Roles rely on the breadcrumb; the dashboard uses two section `h1`s → use one main title per route and lower-level section headings with a shared type scale → hierarchy should be recognizable visually and in the accessibility tree. The breadcrumb remains navigation.
- **P2.3 · Typography:** Inter and Space Grotesk are bundled, but `--font-sans` declares Open Sans and `--font-heading` is undefined → adopt bundled Inter for interface text and explicitly define the heading family; reserve monospace for code and identifiers → results should be reproducible on hosts without extra fonts installed.
- **P2.4 · Editor and settings fields:** labels carry section-level weight, and each field includes Dynamic Data metadata/controls, including repeated “Not linked” status → distinguish section titles, field labels, help, and metadata; make unlinked status a compact tertiary control that remains visible and focusable → reduce repetition without removing link configuration. Preserve touch access, tooltip, and accessible name; do not hide the only entry point behind hover.
- **P2.5 · Semantic colors:** editor, history, errors, and states use `blue`, `purple`, `emerald`, `amber`, `red`, and local opacity values → centralize status tokens and light/dark foreground/background pairs → the same state should look the same across screens. Preserve text and icons alongside color.
- **P2.6 · Buttons, icons, and menus:** control heights vary, with overrides such as `h-8 w-8 p-0!`; Create/Upload do not share hierarchy and row actions vary → use shared sizes and a row-menu recipe; Lucide icons with defined action and navigation scales → stabilize alignment and density. Keep the editor compact and enlarge touch targets on coarse-pointer devices.
- **P2.7 · Dialogs:** Redirects, Robots, and image editing force `w-screen` and different `max-w-*!` values; some forms have Cancel while others only close; Policies places the primary action before Cancel → define dialog sizes and a common footer that orders existing actions as secondary then primary → users should recognize the same hierarchy. Do not introduce new flows: where only close exists, retain it.
- **P2.8 · Tables and secondary data:** the framed copy button for every ID carries more visual weight than some content; action headers are empty and diagnostic lists use different footers → present IDs as tertiary monospace actions, label headers for screen readers, and align footers consistently → prioritize the resource name and its action. Preserve copying, resizing, horizontal scrolling, and cursor pagination where present.

**Review:** Applying this after structure stabilizes avoids polishing styles that will later move. Prioritize shared components and migrate by screen family, without indiscriminate global class replacement.

────────────────────────────────────────────

## PHASE 3 — Polish

States, dark mode, and motion.

- **P3.1 · Loading:** full-page skeletons, table-specific skeletons, “Loading…” text, and detailed startup fallbacks coexist → use loading variants that preserve final header, filter, and content dimensions, with `aria-busy` and announced status → reduce jumps and explain the wait. Reuse the good table pattern and runtime fallback.
- **P3.2 · Empty states:** “No results” rows, plain paragraphs, cards, and a dashed-border SEO empty state coexist → share title, description, and available-action hierarchy, keeping section empty states compact → support the next step without inflating the screen. Do not add CTAs for users without permission or new actions to an empty state.
- **P3.3 · Errors and permissions:** `ErrorMessage` and `UnauthorizedMessage` share intent but use literal red borders and different density; some screens return to Loading when no data arrives → unify error/permission presentation using tokens and safe messages → the same issue should be recognizable and readable. Recovering stuck queries and any payload/error-handling changes require separate functional work.
- **P3.4 · Dark mode:** theme tokens exist, and Settings, SEO, Content, Media, and API were checked in dark mode; that does not cover every component and state → complete the matrix with menus, errors, selection, previews, and semantic states → close discrepancies the global theme does not resolve alone.
- **P3.5 · Motion and focus:** dialogs, overlays, and preview selection have their own transitions; `tour` and `scroll-spy` already account for reduced motion, but there is no equivalent global policy for every pattern → unify duration/easing and add reduced-motion variants to affected animations, retaining static focus and selection indicators → support orientation without unnecessary motion.

**Review:** These improvements build on an already organized interface. Detected accessibility failures belong to Phase 1; this phase completes state consistency and visual detail.

────────────────────────────────────────────

## DESIGN_SYSTEM UPDATES REQUIRED

No `DESIGN_SYSTEM.md`, `FRONTEND_GUIDELINES.md`, `APP_FLOW.md`, `PRD.md`, `TECH_STACK.md`, `progress.txt`, or `LESSONS.md` were found in the repository. The current references are `AGENTS.md`, `manager-react/AGENTS.md`, core/manager manuals, the router, and components. Missing documents are not assumed to exist.

Create `manager-react/design/DESIGN_SYSTEM.md` **after this proposal is approved**, documenting tokens, recipes, and exceptions. Keep `globals.css` as the value source and Tailwind/components as the implementation. The following are proposals, not active changes:

| Token or recipe | Proposed definition |
| --- | --- |
| `--manager-space-unit` | Alias of `--spacing`; preserve the existing 0.25 rem base. |
| `--manager-page-inline` | 4 units on mobile and 6 from `md`. A single padding owner between layout and page. |
| `--manager-page-block`, `--manager-section-gap` | 6 units. Replaces arbitrary choices between `py-10`, `gap-4`, `gap-6`, and duplicated page-level padding. |
| `--manager-control-gap`, `--manager-field-gap` | 2 and 4 units respectively. Complex groups retain their own section spacing. |
| `--manager-content-max`, `--manager-form-max` | 80 rem for lists and 64 rem for administrative forms. `workspace` fills available space. |
| `--manager-font-body`, `--manager-font-heading` | `'Inter Variable', ui-sans-serif, system-ui, sans-serif`. Do not introduce a second heading family in this pass. |
| `type.page`, `type.section`, `type.field`, `type.meta` | Page: 1.5 rem/2 rem, 600; section: 1.125 rem/1.5 rem, 600; field: 0.875 rem/1.25 rem, 500; metadata: 0.75 rem/1 rem, 400. |
| `--manager-control-height`, `--manager-control-height-compact`, `--manager-touch-target` | 9, 8, and 11 units. A 44 px touch target for actionable screen/panel controls, without indiscriminately enlarging desktop tables. |
| `--manager-icon-action`, `--manager-icon-navigation` | 4 and 5 units. Replace 80 px hub icons with the navigation scale. |
| `--manager-radius-control`, `--manager-radius-surface` | Aliases of existing `--radius-md` and `--radius-lg`. Use one treatment for equivalent surfaces. |
| `--manager-brand` | Preserve current green `#2abb67` for branding/decoration; do not assume it supports small white text. |
| `--primary`, light | Proposed `#166534` with `--primary-foreground: #fff`: calculated contrast 7.13:1; current 90% hover over white is approximately 5.67:1. Recheck against actual backgrounds before acceptance. |
| `--sidebar-primary`, `--sidebar-primary-foreground` | Use the accessible action pair for navigation selection too; validate the specific dark-mode pair. |
| `status.{draft,hidden,published,success,warning,error,offline}` | Each state defines foreground, background, and border per theme, plus icon/text. `error` may reuse `destructive`; do not create new screen-local palettes. |
| `motion.fast`, `motion.normal`, `motion.ease` | 150 ms, 200 ms, and `ease-out`; reduced motion removes decorative transitions and preserves state/focus changes. |
| `PageHeader` | One main title, optional description, and action slot; stacked on mobile; utilities before the primary action. Do not place other sections' save actions here. |
| `ListToolbar` | Filters/tabs at the start, flexible search; controlled wrapping, without moving Create into this row. Omit nonexistent slots. |
| `FormActions` | Save at the end of a full form's header; for independent forms within a page, use that section's header. Dialogs use the common footer. |
| `WorkspaceToolbar` | Context/view controls at the start, secondary status and primary action at the end. Includes editor and Media variants. |
| `SettingsLink` | One neutral link per destination, navigation icon, text, and forward cue. One mobile column, two on tablet, three on desktop. |
| `DialogLayout` | `standard`, `wide`, and `workspace` sizes; maximum width bounded by viewport minus two insets; viewport-bounded height; scrollable body and visible actions in long forms. |
| `PageState` | Loading, empty, error, and permission variants; reuses existing actions and manager translations. Adds no network behavior. |

These changes must be approved and documented in the system before implementation. Keep new components internal in this first pass; any later public export requires reviewing `package.json`, README, and the package manual.

────────────────────────────────────────────

## IMPLEMENTATION NOTES FOR BUILD AGENT

### Action contract

| Family | Primary action | Secondary actions | Position |
| --- | --- | --- | --- |
| CRUD list | Existing Create/Add | Filters, search, selection | Create in `PageHeader`; filters in `ListToolbar`; selection in a contextual bar. |
| Single-resource settings | Existing Save | Form controls | `FormActions` in a stable resource header. |
| Account | Save profile | Change password, MFA, and sessions retain their scope | Save in the Profile header; other actions in their own section. |
| Content | Save and save menu | Back, status, comments, translation, discard | `WorkspaceToolbar`; Discard before Save, which closes the action group. |
| Media | Upload | Create folder, optimization, view, filters | `WorkspaceToolbar` variant; preserve the distinction between the full library and modal picker. |
| Diagnostics/SEO | Existing task action | Filters, result navigation, cleanup | Primary action in the header; cleanup retains destructive treatment and confirmation. |
| Hubs | No global action | Section links | `SettingsLink`, without a grid of primary buttons. |
| Dialog | Existing Confirm/Save | Existing Cancel/close | Common footer. Secondary → primary DOM order; on mobile, the existing recipe may show primary first through reverse stacking. |

### Precise changes by file

All recipes and tokens below must come from the approved `DESIGN_SYSTEM.md`; do not copy isolated values into each screen.

| File/component | Actionable change |
| --- | --- |
| `src/styles/globals.css` | Register approved tokens; change the light action and sidebar pair; replace Open Sans with `--manager-font-body` and define `--font-heading` from `--manager-font-heading`. Preserve dark pairs that already pass contrast. |
| `src/components/ui/button.tsx` | Map sizes to control and touch-target tokens; preserve variants, `asChild`, `loading`, types, and events. Validate default/hover/focus/disabled/loading per theme. |
| `src/layouts.tsx` | Establish padding ownership and the `workspace` recipe; prevent layout and screen from adding the same inset. Preserve editor internal scrolling and public slots. |
| `src/components/manager-page.tsx` (new, internal) | Implement `PageHeader`, `ListToolbar`, `FormActions`, and container-variant composition over existing primitives. Do not include queries, permissions, or mutations in these pieces. |
| `src/router/dashboard/users/screen.tsx`, `settings/languages/screen.tsx`, `settings/user-roles/screen.tsx` | Local wrapper and `self-end` button → `list` recipe + `PageHeader`. Preserve current tables, data, dialogs, and permissions. |
| `src/router/dashboard/[contentType]/(list)/list.tsx` | Move Create from `ContentListToolbar` to the header. Keep Active/Trash and search in `ListToolbar`; do not change selection or filter state. |
| `src/router/dashboard/settings/redirects/screen.tsx`, `settings/robots/screen.tsx` | Top descriptive card and separate button row → `PageHeader` with description and action. Preserve table/pagination and every dialog field. |
| `src/router/dashboard/settings/routes/screen.tsx`, `routes/paths/screen.tsx` | Adopt the common header. Saving Home page remains a section action; Paths keeps Regenerate as a page action. Search uses the secondary toolbar's search slot. |
| `src/router/dashboard/settings/seo/screen.tsx`, `settings/llms/screen.tsx` | `w-fit` button at the bottom of `CardContent` → resource `FormActions`; preserve `formRef`, `saveSettings`, loading, validation, and permissions. |
| `src/router/dashboard/settings/user-roles/edit.tsx` | Isolated button before fields → `FormActions`; `grid-cols-4` → approved responsive recipe columns; each permission uses a flexible label associated with its checkbox. Preserve all current handlers. |
| `src/router/dashboard/account/screen.tsx` | Save currently within the field row → Profile header action. Change password becomes secondary. Do not move a global Save above MFA/sessions. |
| `src/router/dashboard/settings/review-policies/screen.tsx` | Adopt header/spacing; place Cancel before Create/Update when Cancel exists. Replace hardcoded English UI copy with static catalog and complete-locale-pack keys. Do not turn the inline form into a modal. |
| `src/router/dashboard/settings/screen.tsx`, `debugging/screen.tsx` | Card with 80 px icon and primary button → `SettingsLink`, with the same route and permission; apply recipe columns. Do not remove destinations. |
| `src/router/dashboard/debugging/api-routes/ApiTest.tsx` | Fixed two-column grid → stacked recipe until the desktop breakpoint; list with maximum height and details with zero minimum width. Preserve `selectedName` and the full tree. |
| `src/router/dashboard/[contentType]/[edit]/_components/EditToolbar.tsx` | Reorder right-group JSX: status → Discard → Save/options group. Apply `WorkspaceToolbar`; preserve `data-tour`, callbacks, loading, tooltips, and conditions. |
| `src/router/dashboard/[contentType]/[edit]/ContentTypeEdit.tsx` and `_fields/*` | Visual `FieldLabel` must not replace the control label: provide stable identifiers and label/control/help/error associations through the existing internal contract; propagate to inputs, switches, selects, and RichText. Preserve values, validation, and bindings. |
| `src/router/dashboard/[contentType]/(list)/columns.tsx` | `Button` containing `ManagerLink` → `Button asChild` styling that same link; also review Create in the list and the eye in Paths so each action has only one focusable element. |
| `src/components/PaginationController.tsx`, `ui/pagination.tsx` | Click on `PaginationItem` with anchors without href → semantic buttons with the same callbacks; disabled state at boundaries, `aria-current` on the current page, and translated selector labels. Preserve calculations, row counts, and page changes. |
| `src/components/LanguageSelector.tsx`, `router/dashboard/settings/routes/paths/columns.tsx`, `ui/data-table.tsx` | Name language, view, and pagination controls; empty action/selection headers receive screen-reader-only text. Do not add unnecessary visible text to compact icons. |
| `src/components/boolean-indicator.tsx` and field metadata | `aria-label` on a generic `span` → actual accessible text and decorative icon, or an appropriate role where applicable. Translate Yes/No through the catalog; do not alter the boolean. |
| `src/components/media/previews/toolbar/PreviewsToolbar.tsx` | Apply `WorkspaceToolbar` variant; Upload receives primary hierarchy, Optimization/View secondary weight. Preserve current library and picker controls. |
| `src/components/ui/dialog.tsx` and user/language/redirect/robot/media dialogs | Centralize size, insets, body scrolling, and footer. Remove `w-screen/max-w-*!` overrides when the shared variant replaces them; do not change content or closing conditions. |
| `src/router/dashboard/screen.tsx`, `settings/literals/screen.tsx`, `seo/screen.tsx`, `debugging/{logs,security}/screen.tsx`, `settings/system/screen.tsx` | Apply page/section titles and recipes; preserve existing favorites/notifications and forms/results. Literals retains saving of the selected literal; do not turn it into global catalog saving. Logs retains cursor pagination. |
| `src/components/{loading,error,unauthorized}.tsx`, `manager-loading-fallback.tsx` | Apply `PageState` variants and tokens. Do not show new technical details or introduce nonexistent retries. |

### Screen coverage and evidence limitations

The router, components, and local Express preview flows were reviewed. Automated capture uses headless Chromium with an independent profile, without controlling desktop mouse/keyboard or using the personal Opera session. Audit dependencies are outside the repository. The test Mongo database is `rakun_design_audit`; the regular development database was not reset.

87 flows across 29 test routes were recorded at 390 × 844, 834 × 1112, and 1440 × 1000, plus screenshots of dialogs, tabs, authentication, and five dark-mode surfaces. Screenshots cover the viewport; long forms were also reviewed in code, and the bottom Save button in SEO/llms.txt was verified in JSX. Counting elements that exceed the viewport **does not alone prove a responsive defect**: tables deliberately allow horizontal scrolling. API clipping and permission overlap were visually verified. Test-account session identifiers are replaced in saved evidence; this does not change the product.

| Route/surface | Review | Result and phase |
| --- | --- | --- |
| `/` dashboard | Visual + code | Two section titles at the main heading level; keep empty states compact. P2.2/P3.2. |
| `/settings` | Visual + code | Hubs with many equivalent green actions and large icons. P1.7. |
| `/debugging` | Visual + code | Same oversized navigation pattern. P1.7. |
| `/users`, create/edit user | List/create visuals + code | Missing header, shared table, modal form with Save; align recipe and semantics. P1.2/P1.6/P2.7. |
| `/settings/languages`, create/edit language | List/create visuals + code | Same list pattern; unify footer, labels, and states. P1.2/P1.6. |
| `/settings/user-roles` | Visual + code | Button without a header; editing is in a menu. P1.2. |
| `/settings/user-roles/create`, `/settings/user-roles/:id` | Visual + code | Top Save; four-column permissions. Editing shares `EditRole`. P1.1/P1.5. |
| `/settings/routes` and layout modules | Page visuals + dialog code | Global Paths action and independent Home page saving; do not merge their scopes. P1.2/P2.7. |
| `/settings/routes/paths` | Visual + code | Search and Regenerate on the right; unnamed eye action. P1.2/P1.6. |
| `/settings/redirects` and rule creation | Visual + code | Description in a card, button in another row, wide dialog. P1.2/P2.7. |
| `/settings/robots` and rule creation | Visual + code | Same pattern with another dialog size. P1.2/P2.7. |
| `/settings/seo` | Visual + code + light/dark axe | Bottom-left save, repeated field metadata, and unlabeled controls. P1.1/P1.6/P2.4. |
| `/settings/llms` | Visual + code | Same bottom save; preserve section and link editing. P1.1/P2.4. |
| `/settings/literals` | No-literals state visuals + full code | Toolbar in a card, namespaces in another, list and details; per-literal saving. P2.1/P2.4/P3.2. |
| `/settings/system` | Visual + code | Aligned `h1` and action: useful partial header reference; retain restore confirmation. P2.1/P2.2. |
| `/settings/review-policies` | Visual + code | Inline form and list; action order and local English text. P2.7. |
| `/seo` | Empty/history visuals + code | Action in CardHeader: another header pattern; useful reusable empty state. P1.2/P3.2. |
| `/debugging/logs` | Visual + code | Filters, drawer details, and cursor; unify spacing without replacing the pagination model. P2.1/P2.8. |
| `/debugging/security` | Visual + code | Two diagnostic sections; preserve local hierarchy and unlock actions. P2.2/P3.2. |
| `/debugging/api-routes` | Visual + code + dark axe | Confirmed mobile clipping; playground textarea lacks a label. P1.4/P1.6. |
| `/account` | Visual + code | Profile action mixed with fields; MFA/sessions are independent tasks. P1.1/P2.2. |
| `/media` | Empty-state visuals + code + dark axe | Already a distinct workspace; very fragmented toolbar. P2.6/P3.2. |
| `/:contentType` | Page/Article visuals + shared code | Active/Trash/search/Create toolbar and bulk actions; nested interactive semantics. P1.2/P1.6. |
| `/:contentType/create` | Page/Article/ConditionalDemo visuals + code | Shared editor, long/conditional fields, RichText, and relations. P1.6/P2.4. |
| `/:contentType/:id` | Page/Article visuals + code | Top toolbar, Info/Content/Template/SEO/Variants tabs, and layout; preserve workspace and collaboration. P1.8/P2.4. |
| `/login` | Visual + code | Keep compact frame and full-width primary action; fix the contrast token. P1.3/P3.1. |
| `/login/callback` | Error-state visuals + code | Preserve return to login and authentication-frame styling. P3.3. |
| `/mfa` | TOTP and expired-challenge visuals with test parameters + code | No real MFA was completed or credentials changed; also review recovery/WebAuthn in code. P3.1/P3.3. |
| `/forgot-password`, `/reset-password` | Code; preview redirects to login because recovery is disabled | No visual validation is claimed for these forms. Frame, fields, success, invalid token, and footer reviewed in source. |
| Comments/reviews, history, Dynamic Data, modules, and pickers | Code; some editor tabs captured | Preserve flows; apply shared recipes, action hierarchy, tokens, and accessibility. Complex-data states await a dedicated fixture. |
| Media with files, crop, video poster, move/delete/reimport | Code; local library empty | No files were uploaded or modified to produce these states. Visual validation with fixtures pending. |

The `/api-routes`, `/settings/logs`, and `/settings/security` aliases point to the same screens and do not need separate recipes. Plugin-provided routes and host-specific compositions are outside the built-in inventory.

The Express preview does not configure the editor's web-preview iframe. Preview composition, desktop split, and tablet overlay were reviewed in `edit.tsx` and the package manual; visual verification on a preview-enabled host remains pending. Not every combination of permissions, extensive data, network failures, or publication was verified. These limitations do not prevent fixing confirmed structural patterns, but must be addressed before declaring every implementation phase complete.

### Validation and execution sequence

- The audit captured screenshots with Playwright and ran axe on desktop screens and five dark-mode surfaces. An automated pass does not imply full WCAG compliance, actual screen-reader review, or testing of every state combination.
- Before implementation: approve tokens and patterns; document them in `DESIGN_SYSTEM.md`; record that reference's location in `manager-react/AGENTS.md`. Do not invent a `PRD` or flows to justify changes.
- Phase 1: primitives/accessible actions and contrast → responsive API/permissions → headers/lists/forms → editor toolbar. Review results before Phase 2.
- Phase 2: typography/spacing → hubs/fields/tables → Media/dialogs. Review results before Phase 3.
- Phase 3: states/motion/dark mode and the remaining matrix. Record implemented changes and lessons without claiming later phases are complete.
- Check mobile/tablet/desktop sizes and a narrow mobile width; verify zoom, long text, and that Save is not clipped. Preserve horizontal table scrolling, editor internal content, and focus visibility.
- Test keyboard interaction for Create/Save, tabs, pagination, menus, and dialogs: initial focus, Tab order, Enter/Space, Escape, and focus return to the trigger. Do not run business mutations solely to test presentation.
- After CSS changes, run `bun run -F @rakun-kit/manager-react build:css` and the package build. If exports, shared types, or contracts are added, apply the broader validation required by AGENTS. No product build is required for this audit document.
- Update `manager-react/docs/index.md` in the same implementation when published-package configuration, composition, or operation changes; update README/exports where applicable. This document changes no APIs or product behavior.
- Any changes to query recovery, API operations, collaboration, publication, permissions, or data belong to functional work. This proposal preserves those behaviors; accessible-semantic corrections are within its visual/interaction scope.

Local evidence and screenshots: `.codex/design-audit/manager-2026-12-11/` at the workspace root (Git-ignored directory; contains no credentials or browser authentication state). The report is the versionable deliverable; screenshots remain local review evidence.

## Motion follow-up · December 13, 2026

[ANIMATION_AUDIT.md](./ANIMATION_AUDIT.md) reviews motion after design
implementation: it preserves approved tokens and details six findings and
one additional opportunity. It is a static audit with plan selection pending;
it does not certify fixes or visual animation validation.
