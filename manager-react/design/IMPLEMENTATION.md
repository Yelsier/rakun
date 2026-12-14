# Implementación de la auditoría del manager

13 de diciembre de 2026. La petición de implementación autoriza los tokens y
patrones de `DESIGN_AUDIT.md`. La referencia vigente es `DESIGN_SYSTEM.md` y los
valores viven en `src/styles/globals.css`.

## Cambios aplicados

| Auditoría | Implementación |
| --- | --- |
| P1.1–P1.2 | Recetas internas de página, cabecera, filtros y acciones. Migración de usuarios, idiomas, roles, contenido, rutas/paths, redirecciones, robots, SEO, llms.txt y diagnóstico. Guardar de Perfil, Home page y literal seleccionado conserva su ámbito. |
| P1.3 | Verde de marca separado del primario claro #166534; sidebar usa el par accesible de acción. El oscuro conserva verde con foreground oscuro. |
| P1.4–P1.5 | API apilada hasta escritorio, lista acotada y desplazable, detalle con ancho mínimo cero; árbol sin márgenes que excedan su columna. Permisos con una/dos/cuatro columnas. |
| P1.6 | Contexto interno de nombre, descripción y error de campos, incluido RichText; asociación de controles de formularios, selectores y switches. Enlaces sin botones anidados, paginación con botones y límites disabled, nombres de acciones y cabeceras de tabla. Se eliminan referencias ARIA a descripciones ausentes. |
| P1.7–P1.8 | Hubs con enlaces neutros. Toolbar del editor con contexto/utilidades al inicio, estado, Descartar y Guardar/opciones al final. Se conservan callbacks, confirmaciones, permisos y estados pendientes. |
| P2.1–P2.3 | Padding propiedad de la página, variantes list/form/workspace, títulos de ruta y secciones semánticas, Inter empaquetada para interfaz y encabezados. Breadcrumb con ancho limitado para títulos largos. |
| P2.4–P2.6 | Labels de campo diferenciados de secciones, Dynamic Data sin vínculo como control terciario visible con tooltip y nombre traducido; estados con pares de tokens por tema, tamaños comunes y disparador compartido de menús de fila. Media reserva el primario para Subir. Objetivos de 44px con puntero grueso. |
| P2.7–P2.8 | Tamaños de diálogo compartidos con insets y altura del viewport, scroll y pies de acciones visibles; ID monoespaciado terciario, cabeceras accesibles y paginación por cursor conservada en Logs. Políticas conserva su formulario inline y ordena Cancelar antes de la acción principal. |
| P3.1–P3.3 | PageState de carga, vacío, error y permiso; skeleton de página y carga compacta de campos, anuncio de espera, tokens de errores y vacíos compactos. Sin recuperación de red nueva. |
| P3.4–P3.5 | Tokens de estado para ambos temas, incluidos avisos; movimiento compartido y reducción de animaciones/transiciones con foco/selección estáticos. Devolución de foco para diálogos controlados abiertos sin DialogTrigger. |

Los componentes nuevos son internos. No se cambian operaciones API, contratos,
publicación, colaboración, dependencias de permisos, datos persistidos ni rutas.
No se añaden eventos de negocio: las acciones y sus registros existentes se
mantienen. El manual instalado del manager documenta la nueva composición.

## Verificación

- CSS y builds ESM/CJS del manager y del paquete de idiomas.
- TypeScript, lint del manager y sus 91 tests existentes (182 expectativas).
- Playwright con Chromium independiente contra `rakun_design_audit`: 29 rutas
  a 390×844, 834×1112, 1440×1000 y 320×760; capturas de contenido cargado,
  preservando el scroll horizontal deliberado de tablas.
- axe WCAG A/AA en las 29 rutas de escritorio; revisión adicional de diálogos
  de usuarios, idiomas, redirecciones y robots a 320/834/1440px.
- Teclado: entrada de foco, recorrido Tab dentro del diálogo, Escape (primero
  cierra el tooltip si está abierto) y devolución de foco; Crear desde listado,
  paginación y menú de guardado del documento existente. Sin guardar formularios.
- Claro/oscuro: Ajustes, SEO, Contenido, Media, API y Cuenta. Autenticación:
  login, callback de error y desafío MFA de presentación.
- Puntero grueso a 320px en SEO, Media y Contenido; zoom al 200% en Roles;
  Guardar SEO permanece dentro del viewport al desplazar los campos.

Evidencia local ignorada por Git:
`.codex/design-audit/implementation-2026-12-13/`. Las capturas de Cuenta se
omiten para no almacenar identificadores de sesión. El estado de autenticación
de Playwright se mantiene fuera del repositorio.

## Límites de la validación

La biblioteca de prueba no contiene archivos reales. Recorte, poster de vídeo,
reimportación y reemplazo no se ejecutan para verificar presentación. Tampoco se
realizan enrolamiento MFA, publicación ni mutaciones destructivas. La preview
Express no tiene iframe web del editor: el split y overlay conservan su flujo,
pero no se afirma una comprobación visual integrada del iframe.

La matriz cubre los recorridos incorporados con los datos de prueba disponibles;
no equivale a conformidad completa de accesibilidad ni cubre todos los estados
de plugins, permisos, datos extensos, fallos de red o colaboración simultánea.
Estas limitaciones de fixtures siguen siendo tareas de verificación, no cambios
funcionales incluidos en esta implementación.

## Lecciones de la integración

- FormControl debe envolver el control enfocable, no el div que lo agrupa.
  Select propaga sus metadatos de formulario hasta SelectTrigger.
- ScrollArea es una superficie nativa con overflow; acotar su altura requiere
  conservar overflow-y-auto. El árbol de API indenta con padding, sin sumar
  margen a un botón de ancho completo.
- La preview importa el CSS empaquetado. Tras regenerarlo puede ser necesario
  reiniciar Vite para evitar que la revisión use una transformación cacheada.
- Las mediciones de overflow se interpretan junto a las capturas y al scroll
  intencional; un skeleton oculto tampoco indica una pantalla aún cargando.


## Visual page editor: 13 December 2026

The approved page-editor redesign adds an ordered structure tree, a real 1440px
or 390px preview fitted to the center canvas, and a persistent inspector. Module
portals retain their form owners, refs and pending state. Info/SEO, variants and
history reuse existing functions; shared template provenance remains explicit.
Route-layout documents and referenced shared modules have independent save scopes.

Playwright ran against a separate local MongoDB fixture database, including real
Bun preview iframes and an additional header/footer route layout. Evidence is in
`.codex/page-editor-2026-12-13/` (ignored by Git); browser authentication remains
outside the repository.

Verified behavior:

- Desktop iframe `innerWidth` 1440; mobile iframe `innerWidth` 390. Device changes,
  inspector switches, keyboard resizing and fullscreen retain the iframe element.
- Module/SEO switching retains pending values in multiple modules. Template aliases
  open their shared fields. Preview clicks select the corresponding module.
- 1920, 1440, 834, 390 and 320px layouts have no document horizontal overflow;
  tablet structure overlay and mobile Structure/Preview/Edit flows work.
- Separate shared header/footer drafts survive switching. Page Save leaves both
  documents unchanged; shared Save persists only its own document and refreshes
  the preview. Shared Discard restores the mounted inputs.
- Referenced saved content modules expose their shared document editor. Reordering
  retains pending values. Add selects the new module; Delete selects a survivor.
- Invalid required translated input blocks save and receives focus in the inspector.
- Coarse-pointer mobile controls expose 44px move targets without horizontal overflow.
- Template and page-owned preview indexes use independent source counters; clicks
  on the shared footer and on inline content open the exact inspector instance.
- Next bridge was exercised in Chromium with repeated module IDs, positional
  selection, layout targeting, foreign-window rejection and reduced motion.
- Manager: 100 unit tests, including selection/deletion and translated-required
  validation. Lint passes. Monorepo build and subsequent affected package builds
  cover ESM/CJS, CSS, locales, Bun and Next.

Playwright exposed and guided fixes for an initial template-loading tree recursion,
invalid ARIA on the visual module heading, discard of unchanged saved snapshots,
metadata incorrectly satisfying translated required fields, and registering a new
module before selecting it. Selection/viewport changes do not create persistent
business events; API mutations and failures retain existing core event logging.

Limits: axe reports the Bun manager shell's existing missing document title and
HTML language. The editor's new ARIA issue is resolved. This fixture does not
establish full accessibility conformance, broad plugin coverage, every permission
combination, or simultaneous human collaboration. No production data was used.


### Field header wrapping follow-up

Removed the 16rem flex basis reserved for compact field actions in regular and
collapsible field headers. Actions now use intrinsic width and only wrap when
the actual label and controls cannot share a row.

Playwright verified Canonical Url at inspector widths 320, 360 and 560px: the
90px label and 54px actions remain aligned on one row. A long label does not
introduce overflow. Manager ESM/CJS/CSS build and lint pass. Evidence:
`.codex/field-header-results.json` and `.codex/field-header-320.png`.

This follow-up checks manager field geometry only. The isolated NODE_PATH test
harness displayed a React resolution error inside its web preview iframe; it
therefore does not provide additional validation of web-page rendering.

### SEO inspector spacing follow-up

Removed the workspace inset around SEO so its own tab bar and bodies provide a
single 12px horizontal margin. Metadata/Analysis now uses a compact 44px bar;
metadata fields and analysis content share its alignment.

Playwright checked both tabs at inspector widths 320, 360 and 560px: measured
12px body/tab padding, no nested workspace padding and no horizontal overflow.
Manager ESM/CJS/CSS build and lint pass. Evidence:
`.codex/seo-padding-results.json` and `.codex/seo-padding-320-metadata.png`.
This check stubs the web preview document and validates manager geometry only.

### SEO analysis section composition follow-up

The system permits Cards (History and Variants also use them), but SEO's
page-style Card padding and repeated frames were too heavy inside an inspector.
Replaced those wrappers with semantic sections, compact headings and two major
dividers. Checks and saved audits use rows; empty states are inline. Google and
social output retain a single preview frame. Status icons/text, existing report
generation, permissions and saved-report selection remain available.

Manager ESM/CJS/CSS build and lint pass. Playwright checks empty and saved-report
states at inspector widths 320/560px in light/dark themes, plus a preview timeout
and a legacy findings-only snapshot. Checks cover horizontal overflow, absence
of Card/section frames, keyboard audit selection/tab switching, returning to the
current report and JSON disclosure. Evidence: `.codex/seo-sections-results.json`
and `.codex/seo-sections-*.png`. The isolated fixture mocks saved audits and the
web iframe without persisting reports; it validates manager composition rather
than report generation or adapter rendering.

### Field label spacing follow-up

Regular ContentTypeEdit field headers now leave 8px before the control instead
of 16px, including headers with help descriptions. Inter-field gaps remain
independent. Manager ESM/CJS/CSS build and lint pass. Playwright measured the
8px header/control gap for SEO title, textarea description and Canonical Url
(with help text) at 320/560px in light/dark themes; no horizontal overflow or
browser errors, and input keyboard focus works. Evidence:
`.codex/field-spacing-results.json` and `.codex/field-spacing-320-dark.png`.
The fixture stubs the iframe and checks manager field geometry only.

### Single module inspector heading

Moved the selected module's existing icon and actions menu into the inspector
heading beside its title. The body hides its duplicate module heading while
keeping conditional badges, Global status, fields and shared Save/Discard.
Header slots use portals to retain the module's action handlers and permission
scope; field owners stay mounted. Nonvisual module cards retain their headings
and menus. Layout slot headings also defer to the visual inspector title.

Manager ESM/CJS/CSS build and lint pass. Playwright checked local, referenced
global and template modules, one visible title/icon/menu, keyboard menu opening
and focus return, the visibility dialog, switching through SEO, retained field
DOM instances, shared controls at 320/560px and a 320px mobile viewport. No
horizontal overflow or browser errors. Evidence:
`.codex/module-header-results.json` and `.codex/module-header-shared-320.png`.
The iframe is stubbed, no content is saved, and this fixture currently has no
layout slots; the layout-heading conditional is covered by build/static review
rather than a browser fixture. Read-only permission combinations and nonvisual
cards were reviewed in code, not exercised with separate browser users/routes.

### Shared module action layout

Separated shared-document status from its action row. Discard/Save now fill the
available width with an 8px gap, stacking below 384px container content width
and using equal columns above it. Labels may wrap without overflowing.

Manager ESM/CJS/CSS build and lint pass. Playwright checked 320/360/560px
inspectors in light/dark themes, a 320px mobile viewport, longer action labels,
equal button widths and keyboard opening/cancelling of the discard dialog.
No horizontal overflow or browser errors. Evidence:
`.codex/shared-actions-results.json` and `.codex/shared-actions-320-dark.png`.
The iframe is stubbed; no document was saved or discarded. This follow-up checks
layout and dialog access rather than changing the existing mutation lifecycle.

### Module tree context menu and promotion

Removed inline up/down buttons. Each module row now opens sibling movement,
Content-to-Template promotion (eligible root modules only) and confirmed removal
through right-click, Shift+F10 or touch long-press. Drag handles and Alt+Up/Down
remain available. Template deletion resolves the page alias to its real owner,
requires template update permission and explains the shared effect. Referenced
documents are never deleted by removing their module placement.

Promotion reads live field states, retains references/conditions, generates a
fresh shared identity and updates page anchors to preserve the rendered position.
The tree reads live template membership so additions/removals appear before Save.
Template keys use stable module identities, including legacy initial modules;
inserting before an existing module no longer borrows that module's identity.
Page/template Save and Discard retain their existing resource scopes. No new API
operation or persistent business event is introduced: draft field edits use the
existing collaboration lifecycle and Save operations retain their event logging.

Playwright uncovered deletion-only Yjs updates that did not advance state vectors
and could be skipped by template Save/Discard. Manager field writes now advance
private CRDT bookkeeping for those edits. This metadata stays outside content
snapshots; collaborative text/array types and the existing sync contract remain.

Validation: manager ESM/CJS/CSS and locale builds, manager lint, and 105 tests
(214 expectations), including promotion anchors and deletion-only sync regressions.
Playwright verified keyboard/right-click/touch menus, boundaries, reorder data,
delete confirmation/cancellation, live promotion values/position/selection,
Save/reload, template removal, Discard restoration, deletion-only Save/reload,
global-reference promotion and a read-only template response. No browser errors.
Evidence: `.codex/tree-menu-results.json`, `.codex/tree-menu-keyboard.png`,
`.codex/tree-menu-promoted.png` and `.codex/tree-menu-mobile.png`.

The browser fixture uses copied scratch databases, a stubbed web iframe and a
mocked read-only template response; it does not establish web-rendering behavior,
simultaneous-editor coverage or server-side role authorization. Browser checks use
Counter and saved PageSection modules; nested-module promotion is deliberately
unavailable. The base fixture/user preview was not modified by these tests.

### Alt+Up/Down focus follow-up

Reproduced Alt+Up doing nothing after clicking a module label: only the drag
handle had the key handler. Movement now belongs to the whole module row;
its main button advertises the shortcuts. The same shortcuts in an open context
menu activate its existing move command and close through the normal menu flow.
Keyboard events are consumed once, with existing boundaries and read-only checks.

Manager ESM/CJS/CSS build and lint pass. Playwright verifies both directions from
the label, exactly one move from the handle, repeated movement at both boundaries,
menu command/focus return, context-menu deletion cancellation, and retained field
values/DOM. Utility and inspector focus do not reorder modules. Evidence:
`.codex/tree-shortcuts-before.json` and `.codex/tree-shortcuts-results.json`.
This uses a copied scratch database and stubbed iframe; it checks tree keyboard
interaction, without saving content or validating web rendering.

### Context menu label copy

Removed the shortcut suffix from the English/Spanish movement labels. Shortcuts
remain active. Playwright opened the menu from a focused module using both
Shift+F10 and the ContextMenu key and confirmed the plain labels. Manager and
locale builds and manager lint pass. Evidence: `.codex/tree-menu-copy-results.json`.
The check uses a copied scratch database and stubbed iframe without editing fields.

### Temporary preview selection outline

Bun and Next preview bridges now clear tree-selection highlighting after 1.5
seconds. New focus messages restart the interval; expired selections do not
reappear on scroll/resize or a delayed animation frame. Explicit inspection hover
continues until the pointer leaves. Next hides the overlay directly on expiry
rather than animating it offscreen. Bun unmount and Next pagehide clear timers.
The manager inspector retains its selection; no persistent event is created.

Bun and Next package builds pass. Playwright runs the actual Bun bridge bundle
and emitted Next bridge script in standalone iframe fixtures, in normal/reduced
motion. It verifies expiry, quick reselection, repeated module IDs, layout focus,
hover persistence/leave, delayed frames, scroll/resize and cleanup. No browser
errors. Evidence: `.codex/preview-outline-results.json` and paired
`.codex/preview-outline-*-active.png` / `*-expired.png` screenshots. These checks
cover bridge behavior rather than full Bun/Next application rendering.

### Compact module origin badges

Replaced Content/Template tree tags with translated C/T badges: blue for Content
and violet for Template, using dedicated source tokens in both themes. Full names
remain in accessible row labels and hover/focus tooltips. Badge buttons sit beside
the module button and select the same module. The visible badge remains 20px while
coarse-pointer targets expand to 44px. Layout labels retain their existing form.

Manager ESM/CJS/CSS and locale builds and manager lint pass. Playwright verifies
letters, colors, hover/focus labels, badge selection and the context menu in
light/dark themes, plus a 320px touch viewport without overflow. Text contrast
measures 8.01:1 to 11.02:1. Scoped axe checks for nested controls, button names and
contrast report no violations. Evidence: `.codex/source-badges-results.json`,
`.codex/source-badges-dark.png` and `.codex/source-badges-mobile.png`.
The iframe is stubbed and the fixture database is a scratch copy; no application
data was edited. This is targeted tree validation, not full accessibility coverage.

### Unified Add module picker

The root structure tree now has one Add module button. Its modal defaults to
Content and offers the existing shared-template label as a checkbox for users
allowed to edit the template. Checked scope uses the template's actual allowed
fields and inserts directly into its draft; inline and saved referenced modules
use the existing selection, editing and Save lifecycle. A short description
explains that the template is shared. Closing the modal resets the checkbox.
Nested pickers keep their containing module's scope. No public API/configuration,
business event or save scope changes.

The picker uses a bounded 85vh flex layout: title, search, checkbox and filters
remain visible while only the catalogue scrolls. Its label has a 44px coarse
pointer target. This prevents the extra shared-scope description from clipping
the final catalogue options or displacing the header on narrow screens.

Validation: manager ESM/CJS/CSS and locale builds, manager lint and eight existing
picker/store tests pass. Playwright checks one tree action, default/reset scope,
keyboard checkbox operation, Content versus Template insertion, referenced shared
modules, Save/reload without duplication and a mocked read-only template state.
Scoped axe label/button/nesting checks pass. Separate desktop and 320px touch
checks scroll to the final card while keeping the title/search visible, including
dark mode; no browser errors. Evidence: `.codex/unified-add-results.json`,
`.codex/unified-add-layout-results.json` and
`.codex/unified-add-layout-mobile.png`. Fixtures use copied scratch databases and
a stubbed web iframe; they do not establish adapter rendering or server role
authorization. The base fixture and user application data remain unchanged.
