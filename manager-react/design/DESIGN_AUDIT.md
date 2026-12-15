# DESIGN AUDIT RESULTS

Documento histórico de la revisión del 11 de diciembre de 2026. Los estados,
medidas y propuestas siguientes corresponden a esa revisión y no se mantienen
con cada ajuste de UI. La referencia actual de principios compartidos es
[DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md); comprobar los hallazgos contra el código
actual antes de tratarlos como tareas pendientes.

**Overall Assessment:** El manager comparte primitivas, pero cada pantalla decide su propia composición: la posición de las acciones, los títulos, los márgenes y la jerarquía cambian entre tareas equivalentes. La solución es documentar y aplicar patrones de pantalla sobre los componentes actuales; hay además problemas verificables de contraste, accesibilidad y adaptación móvil que deben resolverse primero.

Auditoría: 11 de diciembre de 2026. Estado: propuesta pendiente de aprobación; no se ha modificado la interfaz.

────────────────────────────────────────────

## PHASE 1 — Critical

Jerarquía, usabilidad, responsive y consistencia que afectan al uso.

- **P1.1 · Acciones de página:** Roles guarda antes del formulario y a la derecha; SEO y llms.txt guardan al final y a la izquierda; Cuenta integra Guardar en la fila de campos → utilizar un encabezado compartido con título a la izquierda y acción de página a la derecha; los formularios de un único recurso mantendrán esa acción visible mientras se desplazan los campos → el usuario debe encontrar la misma acción en el mismo sitio. En Cuenta, Guardar pertenece exclusivamente a Perfil: mantenerlo en la cabecera de esa sección, sin insinuar que guarda MFA o sesiones.
- **P1.2 · Acciones en listados:** Contenido mezcla pestañas, búsqueda y creación; Usuarios, Idiomas y Roles muestran un botón aislado; Redirecciones y Robots intercalan tarjeta descriptiva, botón y tabla; Paths alinea también la búsqueda al extremo derecho → cabecera común para título/acción, barra secundaria para filtros/búsqueda y pie común para paginación → evita aprender una composición distinta en cada listado. No añadir buscadores a pantallas que no los tienen.
- **P1.3 · Contraste del primario:** axe reproduce aproximadamente **2,49:1** para texto blanco sobre el verde principal, tanto en botones como en navegación activa clara → separar el verde de marca del color semántico de acción y exigir al menos 4,5:1 en texto normal, también en hover → el defecto está en un token compartido y se propaga por toda la aplicación. La propuesta de color y los ratios se detallan más abajo.
- **P1.4 · Explorador de API en móvil:** `ApiTest` utiliza `grid-cols-[20rem_minmax(0,1fr)]` sin adaptación; a 390 px la lista consume casi toda la pantalla y el detalle queda recortado → apilar lista y detalle por debajo del breakpoint de escritorio, con altura acotada para la lista y desplazamiento vertical para el detalle → ambas superficies deben poder leerse y operarse. Conservar selección, búsqueda y playground existentes.
- **P1.5 · Permisos en móvil:** `EditRole` mantiene cuatro columnas a cualquier ancho; la captura móvil muestra etiquetas de permisos que se comprimen y se solapan → una columna en móvil, dos en tablet y cuatro en escritorio, con cada checkbox y texto como unidad flexible → permite leer y activar permisos sin ambigüedad. No cambiar las dependencias entre permisos ni sus identificadores.
- **P1.6 · Semántica y teclado compartidos:** hay campos y switches sin nombre accesible, un botón de ojo sin nombre en Paths, enlaces dentro de botones y paginación basada en anchors sin `href` con clic en el `li` → asociar etiquetas y controles, dar nombre a todas las acciones y utilizar un único elemento interactivo enfocable por acción → el mismo diseño debe funcionar con teclado y lector de pantalla. axe confirma `label`, `button-name`, `link-name`, `nested-interactive` y referencias ARIA sin destino en la lista de contenido.
- **P1.7 · Jerarquía de navegación y acciones:** Ajustes presenta diez accesos de navegación como botones primarios verdes con iconos de 80 px; Depuración repite la receta → representar estos destinos como enlaces de navegación de peso neutro y reservar el primario para ejecutar la tarea principal → elegir una sección no debe competir visualmente con Guardar o Crear.
- **P1.8 · Cabecera del editor:** Guardar comparte la fila con estado colaborativo y tiene Descartar a su derecha; el encabezado global añade idioma, variante y presencia → mantener el contexto global arriba y una barra de documento debajo, con utilidades a la izquierda y Guardar/opciones de guardado como último grupo a la derecha → la acción principal debe conservar un ancla reconocible cuando la barra se envuelve en móvil. Preservar todas las opciones, confirmaciones, permisos y estados pendientes.

**Review:** Estas correcciones establecen la estructura y eliminan barreras comprobadas. Aprobar primero el contrato de acciones, el token de contraste y los dos cambios responsive; migrar después las pantallas a esa estructura, manteniendo sus operaciones actuales.

────────────────────────────────────────────

## PHASE 2 — Refinement

Espaciado, tipografía, alineación, iconografía y densidad.

- **P2.1 · Márgenes y anchuras:** predominan `container mx-auto ... py-10`, pero unas pantallas añaden `px-4`, otras no; Media y API parten de otro contenedor; el editor suma sus propios insets → utilizar una receta de página y variantes explícitas `list`, `form` y `workspace`, con un solo propietario del padding → alinear títulos, tablas y acciones sin márgenes dobles.
- **P2.2 · Títulos y encabezados:** Sistema, Logs y Políticas usan `h1`; otros títulos son `CardTitle`, que renderiza un `div`; Usuarios/Idiomas/Roles dependen del breadcrumb; el dashboard utiliza dos `h1` de sección → un título principal por ruta y secciones con nivel inferior, con escala tipográfica común → la jerarquía debe ser reconocible visualmente y en el árbol accesible. El breadcrumb sigue siendo navegación.
- **P2.3 · Tipografía:** se incluyen Inter y Space Grotesk, pero `--font-sans` declara Open Sans y no se define `--font-heading` → adoptar Inter empaquetada como familia de interfaz y definir explícitamente la familia de encabezados; reservar mono a código e identificadores → el resultado debe ser reproducible en hosts que no instalen fuentes adicionales.
- **P2.4 · Campos del editor y ajustes:** las etiquetas se presentan con peso de sección y cada campo incorpora metadatos/controles de Dynamic Data, incluido el estado repetido «Not linked» → distinguir título de sección, label de campo, ayuda y metadatos; convertir el estado sin vínculo en un control compacto de peso terciario, visible y enfocable → reducir repetición sin eliminar la capacidad de configurar vínculos. Conservar acceso táctil, tooltip y nombre accesible; no esconder la única entrada detrás de hover.
- **P2.5 · Colores semánticos:** editor, historial, errores y estados incorporan familias `blue`, `purple`, `emerald`, `amber`, `red` y opacidades locales → centralizar tokens de estado y pares foreground/background para claro y oscuro → un mismo estado debe tener el mismo aspecto sin depender de la pantalla. Conservar texto e icono además del color.
- **P2.6 · Botones, iconos y menús:** conviven alturas de control distintas y overrides como `h-8 w-8 p-0!`; Crear/Subir no comparten jerarquía y las acciones de fila varían → utilizar tamaños comunes y una receta de menú de fila; iconos Lucide con escala de acción y navegación definida → estabilizar alineación y densidad. Mantener el editor compacto y ampliar el área táctil en dispositivos de puntero grueso.
- **P2.7 · Diálogos:** Redirecciones, Robots y edición de imagen fuerzan `w-screen` y distintos `max-w-*!`; hay formularios con Cancelar y otros con cierre únicamente; Políticas presenta primero la acción principal y después Cancelar → definir tamaños de diálogo y un pie común que ordene las acciones existentes como secundaria y principal → el usuario debe reconocer la misma jerarquía. No introducir flujos nuevos: donde solo existe cierre, se conserva esa acción.
- **P2.8 · Tablas y datos secundarios:** el botón enmarcado para copiar cada ID tiene más peso visual que parte del contenido; las cabeceras de acciones están vacías y los listados de diagnóstico usan pies diferentes → presentar ID como acción terciaria monoespaciada, etiquetar cabeceras para lector y dar a los pies la misma alineación → priorizar el nombre del recurso y su acción. Conservar copia, redimensionado, scroll horizontal y paginación por cursor donde ya existan.

**Review:** Aplicar después de estabilizar las estructuras evita pulir estilos que después se moverían. Priorizar componentes compartidos y migrar por familia de pantalla, sin una sustitución global indiscriminada de clases.

────────────────────────────────────────────

## PHASE 3 — Polish

Estados, modo oscuro y movimiento.

- **P3.1 · Carga:** conviven un skeleton de página completa, tablas con skeleton propio, texto «Loading…» y fallbacks detallados de arranque → emplear variantes de carga que mantengan las dimensiones de cabecera, filtros y contenido final, con `aria-busy` y estado anunciado → reducir saltos y explicar la espera. Reutilizar el buen patrón de tabla y el fallback del runtime.
- **P3.2 · Vacíos:** existen filas «No results», párrafos simples, tarjetas y un vacío SEO con borde discontinuo → compartir jerarquía de título, descripción y acción disponible, manteniendo compactos los vacíos de sección → ayudar al siguiente paso sin inflar la pantalla. No añadir CTA a usuarios sin permiso ni nuevas acciones a un vacío.
- **P3.3 · Errores y permisos:** `ErrorMessage` y `UnauthorizedMessage` comparten intención, pero emplean borde rojo literal y distinta densidad; algunas pantallas vuelven a Loading si no reciben datos → unificar la presentación de errores/permisos usando tokens y mensajes seguros → una misma incidencia debe ser identificable y legible. La recuperación de queries atascadas y cualquier cambio en payloads/error handling requieren trabajo funcional separado.
- **P3.4 · Oscuro:** hay tokens de tema y se comprobaron Ajustes, SEO, Contenido, Media y API en oscuro; eso no garantiza todos los componentes y estados → completar la matriz con menús, errores, selección, previews y estados semánticos → cerrar discrepancias que el tema global no resuelve por sí solo.
- **P3.5 · Movimiento y foco:** diálogos, overlays y selección de preview tienen transiciones propias; `tour` y `scroll-spy` ya contemplan reducción de movimiento, pero no existe una política global equivalente para todos los patrones → unificar duración/easing y añadir variantes reducidas a las animaciones afectadas, manteniendo indicadores estáticos de foco y selección → facilitar orientación sin movimiento innecesario.

**Review:** Son mejoras sobre una interfaz ya ordenada. Los fallos de accesibilidad detectados pertenecen a Fase 1; esta fase completa la consistencia de estados y la experiencia visual de detalle.

────────────────────────────────────────────

## DESIGN_SYSTEM UPDATES REQUIRED

No se han encontrado `DESIGN_SYSTEM.md`, `FRONTEND_GUIDELINES.md`, `APP_FLOW.md`, `PRD.md`, `TECH_STACK.md`, `progress.txt` o `LESSONS.md` en el repositorio. La referencia vigente es `AGENTS.md`, `manager-react/AGENTS.md`, los manuales de core/manager, el router y los componentes. No se presupone que los documentos ausentes existan.

Crear `manager-react/design/DESIGN_SYSTEM.md` **después de aprobar esta propuesta**, documentando tokens, recetas y excepciones. Mantener `globals.css` como fuente de valores y Tailwind/componentes como implementación. Las siguientes son propuestas, no cambios activos:

| Token o receta | Definición propuesta |
| --- | --- |
| `--manager-space-unit` | Alias de `--spacing`; conservar la base existente de 0,25 rem. |
| `--manager-page-inline` | 4 unidades en móvil y 6 desde `md`. Un único propietario del padding entre layout y página. |
| `--manager-page-block`, `--manager-section-gap` | 6 unidades. Sustituye la elección arbitraria entre `py-10`, `gap-4`, `gap-6` y padding duplicado a nivel de página. |
| `--manager-control-gap`, `--manager-field-gap` | 2 y 4 unidades, respectivamente. Las agrupaciones complejas conservan su propio espaciado de sección. |
| `--manager-content-max`, `--manager-form-max` | 80 rem para listados y 64 rem para formularios administrativos. `workspace` ocupa el espacio disponible. |
| `--manager-font-body`, `--manager-font-heading` | `'Inter Variable', ui-sans-serif, system-ui, sans-serif`. No introducir una segunda familia de encabezados en esta pasada. |
| `type.page`, `type.section`, `type.field`, `type.meta` | Página: 1,5 rem/2 rem, 600; sección: 1,125 rem/1,5 rem, 600; campo: 0,875 rem/1,25 rem, 500; metadatos: 0,75 rem/1 rem, 400. |
| `--manager-control-height`, `--manager-control-height-compact`, `--manager-touch-target` | 9, 8 y 11 unidades. Objetivo táctil de 44 px en controles accionables de pantallas/paneles, sin agrandar indiscriminadamente tablas de escritorio. |
| `--manager-icon-action`, `--manager-icon-navigation` | 4 y 5 unidades. Sustituir iconos de 80 px de los hubs por escala de navegación. |
| `--manager-radius-control`, `--manager-radius-surface` | Alias de los radios existentes `--radius-md` y `--radius-lg`. Reservar un único tratamiento para superficies equivalentes. |
| `--manager-brand` | Conservar el verde actual `#2abb67` para marca/decoración; no asumir que admite texto blanco pequeño. |
| `--primary`, claro | Propuesta `#166534` con `--primary-foreground: #fff`: contraste calculado 7,13:1; el hover actual con 90 % sobre blanco queda aproximadamente en 5,67:1. Verificar de nuevo sobre fondos reales antes de aceptar. |
| `--sidebar-primary`, `--sidebar-primary-foreground` | Usar el par de acción accesible también en la selección de navegación; validar el par específico en oscuro. |
| `status.{draft,hidden,published,success,warning,error,offline}` | Cada estado define foreground, background y border por tema, además de icono/texto. `error` puede reutilizar `destructive`; no crear nuevas paletas locales en las pantallas. |
| `motion.fast`, `motion.normal`, `motion.ease` | 150 ms, 200 ms y `ease-out`; reducción de movimiento elimina la transición decorativa, conserva cambios de estado/foco. |
| `PageHeader` | Un título principal, descripción opcional y slot de acciones; apilado en móvil; utilidades antes que acción principal. No colocar aquí guardados de otras secciones. |
| `ListToolbar` | Filtros/pestañas al inicio, búsqueda flexible; wrap controlado, sin mover Crear dentro de esta fila. Omitir slots inexistentes. |
| `FormActions` | Guardar al extremo final del encabezado de un formulario completo; para formularios independientes dentro de una página, cabecera de esa sección. Diálogos usan el pie común. |
| `WorkspaceToolbar` | Controles de contexto/visualización al inicio, estado secundario y acción principal al final. Incluye la variante de editor y Media. |
| `SettingsLink` | Un único enlace neutro por destino, icono de navegación, texto y señal de avance. Una columna móvil, dos tablet, tres escritorio. |
| `DialogLayout` | Tamaños `standard`, `wide`, `workspace`; ancho máximo limitado por viewport menos dos insets; altura limitada por viewport; cuerpo desplazable y acciones visibles en formularios largos. |
| `PageState` | Variantes de carga, vacío, error y permiso; reutiliza las acciones existentes y la traducción del manager. No añade comportamiento de red. |

Estos cambios deben aprobarse y documentarse en el sistema antes de implementarlos. Mantener los componentes nuevos internos en esta primera pasada; cualquier exportación pública posterior requiere revisar `package.json`, README y manual del paquete.

────────────────────────────────────────────

## IMPLEMENTATION NOTES FOR BUILD AGENT

### Contrato de acciones

| Familia | Acción principal | Acciones secundarias | Posición |
| --- | --- | --- | --- |
| Listado CRUD | Crear/Añadir existente | Filtros, búsqueda, selección | Crear en `PageHeader`; filtros en `ListToolbar`; selección en barra contextual. |
| Ajustes de un recurso | Guardar existente | Controles del formulario | `FormActions` en encabezado estable del recurso. |
| Cuenta | Guardar perfil | Cambiar contraseña, MFA y sesiones conservan su ámbito | Guardar en cabecera de Perfil; resto en su sección. |
| Contenido | Guardar y menú de guardado | Volver, estado, comentarios, traducción, descartar | `WorkspaceToolbar`; Descartar antes de Guardar, que cierra el grupo de acciones. |
| Media | Subir | Crear carpeta, optimización, vista, filtros | Variante `WorkspaceToolbar`; conservar la distinción entre biblioteca completa y picker modal. |
| Diagnóstico/SEO | La acción de tarea existente | Filtros, navegación de resultados, limpieza | Acción principal en cabecera; limpieza mantiene tratamiento destructivo y confirmación. |
| Hubs | Ninguna acción global | Enlaces a secciones | `SettingsLink`, sin una parrilla de botones primarios. |
| Diálogo | Confirmar/Guardar existente | Cancelar/cerrar existentes | Pie común. Orden DOM secundaria → principal; en móvil la receta existente puede mostrar primero la principal mediante apilado inverso. |

### Cambios precisos por archivo

Todas las recetas y tokens siguientes deben proceder del `DESIGN_SYSTEM.md` aprobado; no copiar valores sueltos en cada pantalla.

| Archivo/componente | Cambio ejecutable |
| --- | --- |
| `src/styles/globals.css` | Registrar los tokens aprobados; cambiar el par claro de acción y sidebar; sustituir Open Sans por `--manager-font-body` y definir `--font-heading` desde `--manager-font-heading`. Conservar los pares oscuros que ya pasan contraste. |
| `src/components/ui/button.tsx` | Mapear tamaños a tokens de control y objetivo táctil; mantener variantes, `asChild`, `loading`, tipos y eventos. Validar default/hover/focus/disabled/loading por tema. |
| `src/layouts.tsx` | Fijar responsabilidad del padding y la receta `workspace`; evitar que layout y pantalla sumen el mismo inset. Mantener el scroll interno del editor y los slots públicos. |
| `src/components/manager-page.tsx` (nuevo, interno) | Implementar composición `PageHeader`, `ListToolbar`, `FormActions` y variantes de contenedor sobre primitivas existentes. No incluir consultas, permisos o mutaciones en estas piezas. |
| `src/router/dashboard/users/screen.tsx`, `settings/languages/screen.tsx`, `settings/user-roles/screen.tsx` | Wrapper local y botón `self-end` → receta `list` + `PageHeader`. Conservar tablas, datos, diálogos y permisos actuales. |
| `src/router/dashboard/[contentType]/(list)/list.tsx` | Sacar Crear de `ContentListToolbar` y colocarlo en el encabezado. Mantener Active/Trash y búsqueda en `ListToolbar`; no modificar el estado de selección o filtros. |
| `src/router/dashboard/settings/redirects/screen.tsx`, `settings/robots/screen.tsx` | Tarjeta descriptiva superior y fila aparte de botón → `PageHeader` con descripción y acción. Conservar tabla/paginación y todos los campos del diálogo. |
| `src/router/dashboard/settings/routes/screen.tsx`, `routes/paths/screen.tsx` | Adoptar cabecera común. Guardar Home page sigue siendo una acción de sección; Paths conserva Regenerate como acción de página. Search utiliza el slot de búsqueda de la barra secundaria. |
| `src/router/dashboard/settings/seo/screen.tsx`, `settings/llms/screen.tsx` | Botón `w-fit` al final de `CardContent` → `FormActions` del recurso; conservar `formRef`, `saveSettings`, loading, validación y permisos. |
| `src/router/dashboard/settings/user-roles/edit.tsx` | Botón suelto antes de los campos → `FormActions`; `grid-cols-4` → columnas de la receta responsive aprobada; cada permiso usa label flexible asociado al checkbox. Mantener todos los handlers actuales. |
| `src/router/dashboard/account/screen.tsx` | Guardar actualmente dentro de la fila de campos → acción de la cabecera de Perfil. Cambio de contraseña pasa a peso secundario. No trasladar un Guardar global por encima de MFA/sesiones. |
| `src/router/dashboard/settings/review-policies/screen.tsx` | Adoptar cabecera/espaciado; ordenar Cancelar antes de Crear/Actualizar cuando Cancelar exista. Sustituir textos UI literales ingleses por claves estáticas en catálogo y packs completos. No convertir el formulario inline en modal. |
| `src/router/dashboard/settings/screen.tsx`, `debugging/screen.tsx` | Tarjeta con icono de 80 px y botón primario → `SettingsLink`, con la misma ruta y permiso; aplicar columnas de la receta. No eliminar destinos. |
| `src/router/dashboard/debugging/api-routes/ApiTest.tsx` | Grid fijo de dos columnas → receta apilada hasta el breakpoint de escritorio; lista con altura máxima y detalle con anchura mínima cero. Conservar `selectedName` y el árbol completo. |
| `src/router/dashboard/[contentType]/[edit]/_components/EditToolbar.tsx` | Reordenar JSX del grupo derecho: estado → Descartar → grupo Guardar/opciones. Aplicar `WorkspaceToolbar`; mantener `data-tour`, callbacks, loading, tooltips y condiciones. |
| `src/router/dashboard/[contentType]/[edit]/ContentTypeEdit.tsx` y `_fields/*` | `FieldLabel` visual no debe sustituir el label del control: proporcionar identificadores estables y asociación label/control/help/error a través del contrato interno existente; propagar a inputs, switches, selects y RichText. Conservar valores, validación y bindings. |
| `src/router/dashboard/[contentType]/(list)/columns.tsx` | `Button` que contiene `ManagerLink` → `Button asChild` que estiliza ese mismo enlace; revisar también Crear en la lista y ojo en Paths para que haya un solo elemento enfocable. |
| `src/components/PaginationController.tsx`, `ui/pagination.tsx` | Clic en `PaginationItem` con anchors sin href → botones semánticos con los mismos callbacks; estado disabled en límites, `aria-current` en página actual y labels traducidos en selector. Conservar cálculo, número de filas y cambios de página. |
| `src/components/LanguageSelector.tsx`, `router/dashboard/settings/routes/paths/columns.tsx`, `ui/data-table.tsx` | Nombrar controles de idioma, vista y paginación; cabeceras vacías de acciones/selección reciben texto solo para lector. No añadir texto visible innecesario a iconos compactos. |
| `src/components/boolean-indicator.tsx` y metadatos de campo | `aria-label` en `span` genérico → texto accesible real y icono decorativo, o rol apropiado cuando corresponda. Traducir Yes/No mediante catálogo; no alterar el booleano. |
| `src/components/media/previews/toolbar/PreviewsToolbar.tsx` | Aplicar variante `WorkspaceToolbar`; Subir toma jerarquía primaria, Optimización/Vista peso secundario. Mantener los controles actuales en biblioteca y selector. |
| `src/components/ui/dialog.tsx` y diálogos de usuarios/idiomas/redirects/robots/media | Centralizar tamaño, insets, scroll del cuerpo y pie. Retirar overrides `w-screen/max-w-*!` cuando la variante compartida los sustituya; no cambiar el contenido o las condiciones de cierre. |
| `src/router/dashboard/screen.tsx`, `settings/literals/screen.tsx`, `seo/screen.tsx`, `debugging/{logs,security}/screen.tsx`, `settings/system/screen.tsx` | Aplicar títulos y recetas de página/sección; mantener favoritos/notificaciones y formularios/resultados existentes. Literals conserva el guardado del literal seleccionado; no convertirlo en guardado global del catálogo. Logs conserva paginación por cursor. |
| `src/components/{loading,error,unauthorized}.tsx`, `manager-loading-fallback.tsx` | Aplicar variantes de `PageState` y tokens. No mostrar detalles técnicos nuevos ni introducir reintentos inexistentes. |

### Cobertura de pantallas y límites de la evidencia

Se revisaron router, componentes y los recorridos locales de la preview Express. La captura automatizada utiliza Chromium headless con perfil independiente, sin controlar ratón/teclado de escritorio ni usar la sesión personal de Opera. Las dependencias de auditoría están fuera del repositorio. La base Mongo de prueba es `rakun_design_audit`; no se reseteó la base habitual de desarrollo.

Se registraron 87 recorridos correspondientes a 29 rutas de prueba, a 390 × 844, 834 × 1112 y 1440 × 1000, además de capturas de diálogos, pestañas, autenticación y cinco superficies en oscuro. Las capturas son de viewport; los formularios largos también se revisaron en código, y el botón Guardar inferior de SEO/llms.txt se verificó en su JSX. Un contador de elementos que exceden el viewport **no prueba por sí solo un fallo responsive**: las tablas permiten scroll horizontal deliberadamente. El recorte de API y el solapamiento de permisos se comprobaron visualmente. Los identificadores de sesión de la cuenta de prueba se sustituyen en la evidencia guardada; esto no modifica el producto.

| Ruta/superficie | Revisión | Resultado y fase |
| --- | --- | --- |
| `/` dashboard | Visual + código | Dos títulos de sección al mismo nivel principal; mantener vacíos compactos. P2.2/P3.2. |
| `/settings` | Visual + código | Hubs con muchas acciones verdes equivalentes e iconos grandes. P1.7. |
| `/debugging` | Visual + código | Mismo patrón de navegación sobredimensionada. P1.7. |
| `/users`, crear/editar usuario | Visual de listado/crear + código | Cabecera ausente, tabla común, formulario modal con Save; alinear receta y semántica. P1.2/P1.6/P2.7. |
| `/settings/languages`, crear/editar idioma | Visual de listado/crear + código | Mismo patrón de listado; unificar pie, labels y estados. P1.2/P1.6. |
| `/settings/user-roles` | Visual + código | Botón sin encabezado; edición está en menú. P1.2. |
| `/settings/user-roles/create`, `/settings/user-roles/:id` | Visual + código | Guardar superior; permisos a cuatro columnas. La edición comparte `EditRole`. P1.1/P1.5. |
| `/settings/routes` y módulos de layout | Visual de página + código de diálogo | Acción global Paths y guardado independiente Home page; no fusionar sus ámbitos. P1.2/P2.7. |
| `/settings/routes/paths` | Visual + código | Búsqueda y Regenerate a la derecha; ojo sin nombre accesible. P1.2/P1.6. |
| `/settings/redirects` y crear regla | Visual + código | Descripción en tarjeta, botón en otra fila, diálogo ancho. P1.2/P2.7. |
| `/settings/robots` y crear regla | Visual + código | Mismo patrón con otro tamaño de diálogo. P1.2/P2.7. |
| `/settings/seo` | Visual + código + axe claro/oscuro | Guardado inferior izquierdo, metadatos de campo repetidos y controles sin labels. P1.1/P1.6/P2.4. |
| `/settings/llms` | Visual + código | Mismo guardado inferior; preservar edición de secciones y enlaces. P1.1/P2.4. |
| `/settings/literals` | Visual del estado sin literales + código completo | Toolbar en tarjeta, namespaces en otra, lista y detalle; guardado por literal. P2.1/P2.4/P3.2. |
| `/settings/system` | Visual + código | `h1` y acción alineada: referencia parcial útil para la cabecera; conservar confirmación de restauración. P2.1/P2.2. |
| `/settings/review-policies` | Visual + código | Formulario inline y listado; orden de acciones y textos ingleses locales. P2.7. |
| `/seo` | Visual del vacío/historial + código | Acción en CardHeader: otro patrón para cabecera; buen vacío reutilizable. P1.2/P3.2. |
| `/debugging/logs` | Visual + código | Filtros, detalles en drawer y cursor; unificar espaciado sin sustituir el modelo de paginación. P2.1/P2.8. |
| `/debugging/security` | Visual + código | Dos secciones de diagnóstico; conservar jerarquía local y acciones de desbloqueo. P2.2/P3.2. |
| `/debugging/api-routes` | Visual + código + axe oscuro | Recorte confirmado en móvil; label ausente en textarea del playground. P1.4/P1.6. |
| `/account` | Visual + código | Perfil con acción mezclada con campos; MFA/sesiones son tareas independientes. P1.1/P2.2. |
| `/media` | Visual del vacío + código + axe oscuro | Workspace ya diferenciado; toolbar muy fragmentada. P2.6/P3.2. |
| `/:contentType` | Visual con Page/Article + código compartido | Barra Active/Trash/búsqueda/Crear y acciones masivas; semántica interactiva anidada. P1.2/P1.6. |
| `/:contentType/create` | Visual con Page/Article/ConditionalDemo + código | Editor compartido, campos largos/condicionales, RichText y relaciones. P1.6/P2.4. |
| `/:contentType/:id` | Visual con Page/Article + código | Barra superior, pestañas Info/Content/Template/SEO/Variantes y layout; conservar workspace y colaboración. P1.8/P2.4. |
| `/login` | Visual + código | Mantener frame compacto y primario a todo el ancho; corregir token de contraste. P1.3/P3.1. |
| `/login/callback` | Visual del estado de error + código | Mantener retorno a login y estilo del frame de autenticación. P3.3. |
| `/mfa` | Visual de TOTP y desafío expirado con parámetros de prueba + código | No se completó un MFA real ni se cambiaron credenciales; revisar también recuperación/WebAuthn por código. P3.1/P3.3. |
| `/forgot-password`, `/reset-password` | Código; preview redirige a login al estar desactivada recuperación | No se afirma validación visual de estos formularios. Frame, campos, éxito, token inválido y footer revisados en origen. |
| Comentarios/revisiones, historial, Dynamic Data, módulos y pickers | Código; algunas pestañas del editor capturadas | Mantener flujos; aplicar recetas compartidas, jerarquía de acciones, tokens y accesibilidad. Estados con datos complejos pendientes de fixture específica. |
| Media con archivos, recorte, poster de vídeo, mover/eliminar/reimportar | Código; biblioteca local vacía | No se subieron ni modificaron archivos para producir estos estados. Validación visual con fixtures pendiente. |

Los aliases `/api-routes`, `/settings/logs` y `/settings/security` apuntan a las mismas pantallas y no necesitan recetas distintas. Rutas aportadas por plugins y composiciones particulares del host no forman parte del inventario incorporado.

La preview Express no configura el iframe de previsualización web del editor. La composición con preview, el split de escritorio y el overlay de tablet se revisaron en `edit.tsx` y en el manual del paquete; su comprobación visual en un host con preview habilitada queda pendiente. Tampoco se verificaron todas las combinaciones de permisos, datos extensos, fallos de red o publicación. Estos límites no impiden corregir los patrones estructurales confirmados, pero deben cerrarse antes de dar por terminada una implementación de todas las fases.

### Validación y secuencia de ejecución

- La auditoría ejecutó capturas con Playwright y análisis axe sobre pantallas de escritorio y cinco superficies en oscuro. Un pase automático no equivale a conformidad completa con WCAG, revisión de lector real o prueba de toda combinación de estados.
- Antes de implementar: aprobar los tokens y patrones; documentarlos en `DESIGN_SYSTEM.md`; reflejar en `manager-react/AGENTS.md` dónde vive esa referencia. No inventar `PRD` o flujos para justificar cambios.
- Fase 1: primitives/acciones accesibles y contraste → API/permisos responsive → cabeceras/listados/formularios → barra del editor. Revisar resultados antes de pasar a Fase 2.
- Fase 2: tipografía/espaciado → hubs/campos/tablas → Media/diálogos. Revisar resultados antes de pasar a Fase 3.
- Fase 3: estados/movimiento/oscuro y matriz pendiente. Registrar los cambios realizados y las lecciones, sin dar por implementadas fases posteriores.
- Comprobar tamaños móvil/tablet/escritorio y un ancho móvil estrecho; verificar zoom, texto largo y que Guardar no quede recortado. Mantener scroll horizontal de tablas, contenido interno del editor y visibilidad del foco.
- Probar teclado en Crear/Guardar, pestañas, paginación, menús y diálogos: foco de entrada, orden Tab, Enter/Espacio, Escape y devolución de foco al disparador. No ejecutar mutaciones de negocio para probar solo presentación.
- Tras cambios de CSS ejecutar `bun run -F @rakun-kit/manager-react build:css` y el build del paquete. Si se añaden exports, tipos compartidos o contratos, aplicar la validación ampliada exigida por AGENTS. No se requiere build del producto para este documento de auditoría.
- Actualizar `manager-react/docs/index.md` en la misma implementación cuando cambie la forma de configurar, componer u operar el paquete publicado; README/exports si corresponde. Este documento no modifica APIs ni comportamiento del producto.
- Cualquier modificación de recuperación de queries, operaciones API, colaboración, publicación, permisos o datos pertenece al trabajo funcional. Esta propuesta preserva esos comportamientos; las correcciones de semántica accesible sí están dentro del alcance visual/interactivo.

Evidencia local y capturas: `.codex/design-audit/manager-2026-12-11/` en la raíz del workspace (directorio ignorado por Git; no contiene credenciales ni el estado de autenticación del navegador). El informe es el entregable versionable; las capturas quedan como soporte local de revisión.

## Seguimiento de movimiento · 13 de diciembre de 2026

[ANIMATION_AUDIT.md](./ANIMATION_AUDIT.md) revisa el movimiento tras la
implementación de diseño: conserva los tokens aprobados, detalla seis hallazgos
y una oportunidad adicional. Es una auditoría estática con selección de planes
pendiente; no acredita correcciones ni validación visual de animaciones.
