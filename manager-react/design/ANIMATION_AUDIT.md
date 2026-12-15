# Auditoría de movimiento del manager

Documento histórico: las ubicaciones, medidas y propuestas siguientes describen
la revisión indicada, no una especificación que deba actualizarse con cada cambio.
Consultar [DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md) para los principios vigentes y
comprobar los hallazgos contra el código actual antes de aplicarlos.

13 de diciembre de 2026 · Commit `f1035f7` · Alcance estándar de
`improve-animations`: interfaz interactiva de `manager-react`.

Estado: auditoría terminada; selección de hallazgos pendiente. Este documento
contiene evidencia y propuestas, no cambios implementados ni planes de ejecución.
Se guarda en `manager-react/design/` por petición del usuario, junto a
[DESIGN_AUDIT.md](./DESIGN_AUDIT.md), [DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md) e
[IMPLEMENTATION.md](./IMPLEMENTATION.md).

## Base y límites

Revisión estática de componentes, pantallas, estilos, llamadas y dependencias
instaladas. No se han ejecutado instalaciones, builds, formatters, commits ni
mutaciones de datos. No se ha reproducido la interfaz ni medido frames: los
riesgos de continuidad y rendimiento se distinguen de los defectos comprobables
en código. Las capturas anteriores de diseño no demuestran calidad de movimiento.

En el momento de la revisión, la política compartida establecía 150/200 ms,
`ease-out` y eliminación de transiciones decorativas con movimiento reducido,
conservando foco y selección estáticos. No se propone sustituir esa curva por
otra ni introducir una librería de animación.

## Reconocimiento

- React, TypeScript y Tailwind 4; componentes Radix y utilidades de
  `tw-animate-css`. No aparece Motion, React Spring ni GSAP en el paquete.
- Vaul gestiona drawers; Sonner, toasts. `@dnd-kit` gestiona los sortables
  generales y el campo Menu. La navegación de módulos tiene su propio drag
  basado en eventos y cambios de orden DOM.
- CSS compartido: `src/styles/globals.css:106` define
  `--manager-motion-fast: 150ms`, `--manager-motion-normal: 200ms` y
  `--manager-motion-ease: ease-out`. La selección de preview usa estos tokens
  en `globals.css:269`. La política reducida está en `globals.css:468`.
- Movimiento local: clases Tailwind en `components/ui`, toolbars de selección,
  navegación del editor y picker de módulos. JavaScript: FLIP mediante
  `Element.animate()` y desplazamientos programáticos del editor.
- Personalidad: CMS denso y funcional; respuestas breves, orientación espacial
  y ausencia de animaciones decorativas en navegación repetitiva.

Frecuencias estimadas por tarea, sin telemetría:

| Superficie | Frecuencia | Implementación / criterio |
| --- | --- | --- |
| Hover/foco de botones, campos, badges, enlaces, filas y tabs | Alta, decenas o cientos por sesión | Color, sombra y opacidad; no añadir rebotes ni entradas por fila. |
| Tooltips del sidebar y toolbar de RichText | Alta | `ui/tooltip.tsx`; actualmente zoom y desplazamiento en cada apertura. |
| Sugerencias `@` de comentarios | Alta durante escritura | `ui/mention.tsx`, usado en `ContentCommentsDrawer.tsx:1118`; entrada animada por teclado. |
| Dropdowns, selects, popovers y context menus | Media/alta según edición | Entradas/salidas Radix con escala .95 y origen calculado. |
| Hover cards de relaciones y reacciones | Media | `ui/hover-card.tsx`; origen Radix, entrada/salida CSS. |
| Switches y chevrons de árboles, carpetas, módulos y Dynamic Data | Media/alta | Transiciones CSS reversibles; selección lógica inmediata. |
| Sidebar de escritorio y sidebar móvil | Media | Anchos/posición a 200 ms lineales en escritorio; Sheet a 500/300 ms en móvil. |
| Overlay de navegación del editor | Media | `edit.tsx:91`; transform/opacidad, 200 ms `ease-out`, permanece montado. |
| Reordenar arrays, Menu y módulos | Media; ráfagas durante composición | Dnd-kit y FLIP de tarjetas/navegación; no equiparar sincronización DOM con animación decorativa. |
| Seleccionar/navegar a módulos, selección desde preview y alta de módulo | Media/alta | Scroll suave y resaltado CSS; outline estático conservado en modo reducido. |
| Diálogos, confirmaciones, drawers y toasts | Ocasional | Radix/Vaul/Sonner; mantener gestión de foco y ciclos de presencia. |
| Selección múltiple de contenido y media | Media; ráfagas | Toolbar con entrada CSS de 200 ms; desmontaje inmediato al vaciar selección. |
| Media: dropzone, progreso, carga y previews | Ocasional, progreso repetido | Opacidad del dropzone, spin, transform/clip-path/stroke-dashoffset de progreso. |
| Skeletons y spinners de consultas/campos | Según latencia | Indicadores de espera, cubiertos por CSS reducido; no son decoración gratuita. |
| Picker de módulos con imagen | Ocasional | Zoom de hover 1.02 a 300 ms; Tailwind ya limita hover a dispositivos compatibles. |
| Tour | Rara | Overlay CSS y scroll; `tour.tsx:361` consulta movimiento reducido. |
| ScrollSpy | Según navegación | `scroll-spy.tsx:24` adapta el scroll a movimiento reducido. |
| OTP/cursor de autenticación | Ocasional | `ui/input-otp.tsx`; feedback de foco y parpadeo del cursor. |
| CommandDialog | Sin uso encontrado fuera de su definición/exportación interna | Hereda Dialog; no se atribuye al manager un command palette activo. |

## Hallazgos priorizados

Orden por alcance e impacto frente al coste. HIGH/MEDIUM son las severidades
de la skill; no implican fallos funcionales ni frames perdidos ya medidos.
Las rutas de esta tabla son relativas a `manager-react/src/`.

| # | Severidad | Categoría | Ubicación | Hallazgo | Propuesta |
| --- | --- | --- | --- | --- | --- |
| 1 | HIGH | Easing / cohesión | `components/ui/dialog.tsx:77`, `dropdown-menu.tsx:36`, `select.tsx:90`, `popover.tsx:29` | Las entradas y salidas no fijan easing y heredan `ease` de `tw-animate-css`, en vez del `ease-out` aprobado. | Aplicar los tokens existentes a los overlays ocasionales y sincronizar contenido/backdrop. |
| 2 | MEDIUM | Accesibilidad | `router/dashboard/[contentType]/[edit]/_components/module-reorder-animation.ts:47` y llamadas de scroll detalladas debajo | La reducción CSS no cubre `Element.animate()` ni el scroll suave solicitado explícitamente desde JS. | Consultar la preferencia al ejecutar; omitir FLIP y usar scroll `auto` cuando esté activa. |
| 3 | HIGH | Propósito / frecuencia / origen | `components/ui/tooltip.tsx:23`, `tooltip.tsx:45`, `mention.tsx:61` | Las ayudas frecuentes repiten zoom/desplazamiento, incluso al abrir sugerencias escribiendo `@`; cada Tooltip crea además su propio Provider. | Mostrar sugerencias inmediatamente y evitar movimiento repetido en tooltips; compartir el Provider para coordinación entre ayudas. |
| 4 | MEDIUM | Rendimiento / alcance | `components/ui/switch.tsx:17`, `tabs.tsx:67`, `input-otp.tsx:54` | `transition-all` deja animables propiedades ajenas al feedback previsto. | Enumerar colores/sombra; mantener el transform del thumb del switch separado. |
| 5 | MEDIUM | Easing / rendimiento / frecuencia | `components/ui/sidebar.tsx:210`, `sidebar.tsx:221`, `sidebar.tsx:390`, `sidebar.tsx:456` | La sidebar anima ancho/posición/margen y dimensiones de controles; las transiciones principales son lineales y el atajo de teclado usa el mismo recorrido. | Quitar movimiento del atajo y limitar el del puntero; evitar interpolación de dimensiones internas y usar la curva aprobada. |
| 6 | MEDIUM | Interrumpibilidad | `router/dashboard/[contentType]/[edit]/_components/module-reorder-animation.ts:41` | Cada FLIP crea otra animación sin retarget/cancelación explícitos; una segunda reordenación puede medir elementos aún transformados. | Conservar la posición visual antes de reemplazar el efecto y retargetear sin saltos; comprobar ráfagas antes de cerrar el hallazgo. |

### 1. Overlays fuera de la curva aprobada

La dependencia instalada define:

```css
--animate-in: enter var(--tw-animation-duration,var(--tw-duration,.15s))var(--tw-ease,ease) /* ... */;
```

La evidencia está en
`manager-react/node_modules/tw-animate-css/dist/tw-animate.css:1`;
el CSS empaquetado existente también muestra ese fallback en
`manager-react/dist/styles.css:1478`. Ambos se han leído, sin modificarlos.
`dialog.tsx:77` fija duración pero no `--tw-ease`; dropdown, select y popover
tampoco fijan la curva. El mismo patrón aparece en los submenús, context menu,
hover card y toolbars de selección. Sheet declara `ease-in-out` en
`sheet.tsx:57`, otra desviación de la base aprobada.

Propuesta: 150 ms para ayudas pequeñas que sigan animándose, 200 ms para
selects/popovers/diálogos y `var(--manager-motion-ease)` en el easing real de
la animación. Revisar también el overlay de cada contenedor. No normalizar a
ciegas Vaul, Sonner, progreso o spinners: son patrones distintos. Resolver el
hallazgo 3 antes de añadir timing a ayudas que dejarán de animarse.

### 2. Movimiento reducido incompleto en JavaScript

FLIP llama a `el.animate()` sin consultar `matchMedia`, con 220 ms de duración.
La regla `animation-duration: 0.01ms !important` actúa sobre CSS animations;
no modifica la duración del objeto Animation creado por Web Animations.

Desplazamientos explícitos sin consulta local ni en sus llamadas:

- `router/dashboard/[contentType]/[edit]/_context/EditPageContext.tsx:202`:
  `scrollContainer.scrollTo({ top, behavior: 'smooth' })`.
- `router/dashboard/[contentType]/[edit]/_components/ModuleNavigation.tsx:160`:
  la misma llamada al revelar un módulo.
- `router/dashboard/[contentType]/[edit]/_fields/ListField/ListUI.tsx:336`:
  `viewport.scrollTo({ top, behavior: 'smooth' })` al añadir un módulo.
- `router/dashboard/[contentType]/[edit]/_components/ContentCommentsDrawer.tsx:667`:
  `scrollMessagesToEnd` tiene `smooth` por defecto; el envío lo llama sin
  argumento en la línea 842. Las llamadas de apertura/no leídos ya usan `auto`.

Propuesta: consultar `(prefers-reduced-motion: reduce)` al iniciar cada acción,
preservar orden DOM/estado, foco, outline, marcador de no leídos y scroll final.
Usar como referencia las consultas existentes de Tour y ScrollSpy. No eliminar
la política global aprobada. No cambiar los timers de commit del reorder sin
revisar su función de sincronización.

### 3. Ayudas frecuentes con movimiento reiterado

`TooltipProvider` tiene `delayDuration = 0`, pero eso solo elimina la espera:
`TooltipContent` sigue ejecutando `animate-in fade-in-0 zoom-in-95` y slides
en cada apertura. El Provider local de cada `Tooltip` separa la coordinación
del Provider externo del sidebar/RichText. No hay un retraso inicial de 700 ms
en este wrapper; ese posible hallazgo se descarta.

`MentionContent` combina zoom/slides sin origen explícito y se usa en el
compositor de comentarios. Quitar la animación de esa superficie de escritura
resuelve también el origen sin introducir otro mecanismo de posicionamiento.
No se propone eliminar las entradas de diálogos ocasionales abiertos con teclado.

Propuesta: apertura/cierre inmediatos en menciones; tooltips sin movimiento
espacial y con aparición inmediata en navegación continuada y foco de teclado.
Preservar contenido, posicionamiento, Escape, ARIA, filtrado y selección.

### 4. Transiciones demasiado amplias

Los tres controles usan literalmente `transition-all`. Switch ya separa el
movimiento del thumb en `switch.tsx:25`, por lo que su raíz no necesita animar
dimensiones. Tabs y OTP necesitan feedback de estado/foco, no interpolación
abierta de cualquier propiedad. `SidebarRail` también tiene `transition-all`
en `sidebar.tsx:282`, pero no se encontró montado en `AppSidebar`; no se usa
para aumentar el impacto de este hallazgo.

Propuesta: listar las propiedades realmente usadas para color y sombra,
conservar indicadores de foco estáticos y no añadir transform a cada pulsación.
No hay mediciones que demuestren jank actual; el defecto verificado es el
alcance indiscriminado de la transición.

### 5. Sidebar: movimiento de layout y curva lineal

Se anima `width` en el hueco, `left,right,width` en el contenedor,
`margin,opacity` en etiquetas y `width,height,padding` en los botones internos.
La sidebar real se monta en `components/app-sidebar.tsx:298` con `variant="inset"`;
el efecto puede afectar al espacio disponible para la pantalla/editor.
El listener de teclado de `sidebar.tsx:86` llama al mismo `toggleSidebar`.

Propuesta: hacer inmediato el atajo; para puntero, preferir una respuesta breve
con los tokens actuales y evitar animar tamaños internos. La interpolación del
ancho del workspace requiere una decisión explícita entre mantener continuidad
de layout o cambiar su reserva de espacio inmediatamente. No imponer un FLIP
de toda la página ni afirmar una caída de frames sin perfilado. Los 500 ms de
la Sheet móvil no constituyen por sí mismos una infracción del presupuesto.

### 6. FLIP sin gestión de interrupciones

`capturePositions` recoge rectángulos visuales. `playFlip` lee otro rectángulo
y llama a `el.animate()` dentro de un bucle; no guarda el Animation retornado,
no cancela efectos anteriores ni separa las lecturas finales de las escrituras.
`ModuleNavigation.tsx:602` y `ListUI.tsx:453` permiten iniciar nuevos recorridos;
sus timers de 220 ms posponen la reconciliación de React, no cancelan efectos.

Esto demuestra que falta una política explícita para efectos solapados; el salto
visible es un riesgo pendiente de reproducción, no una observación de navegador.
Propuesta: capturar posición visual, retirar el efecto anterior sin perder esa
posición y animar hacia la posición final, agrupando mediciones antes de crear
efectos. Mantener el enfoque DOM-first documentado y la sincronización entre
tarjetas y navegación. No convertir la operación en un bloqueo de interacción.
El valor 220 ms y su easing local se anotan como excepción existente; no son
un hallazgo independiente ni justifican cambiar el commit diferido a 200 ms.

## Cobertura de las ocho categorías

| Categoría | Resultado |
| --- | --- |
| Propósito y frecuencia | Hallazgos 3 y 5. Sin entradas decorativas por ruta/lista que requieran eliminación general. |
| Easing y duración | Hallazgos 1 y 5. Sin `ease-in` puro ni duraciones de UI fuera de presupuesto confirmadas. |
| Física y origen | Menciones incluidas en 3. Popover, select, context/dropdown menu, hover card y tooltip usan origen Radix; .95 es adecuado. Modal centrado correcto. Sin `scale(0)` en código propio. |
| Interrumpibilidad | Hallazgo 6. Overlay del editor y thumb de switch ya usan transiciones reversibles. No se reescriben los gestos de Vaul sin evidencia. |
| Rendimiento | Hallazgos 4 y 5; agrupación de mediciones incluida en 6. Sin loops rAF continuos ni transform de hijos dirigido por variable del padre encontrados. Progreso con transform/clip-path permitido; no se equipara el stroke SVG con animar layout de la página. |
| Accesibilidad | Hallazgo 2. Política CSS reducida existente y deliberada. Tailwind 4 genera `@media (hover: hover)` para los group-hover revisados; no se informa falsamente de hover táctil sin protección. |
| Cohesión y tokens | Hallazgos 1 y 5. Conservar tokens existentes, sin nueva escala ni curva paralela. |
| Oportunidades | Una candidata espacial detallada debajo; requiere comprobación visual. |

Excepciones y descartes: Sonner usa sus transiciones de 400 ms; Vaul usa
500 ms y `cubic-bezier(0.32, 0.72, 0, 1)`. Ambos encajan en las excepciones
del catálogo. No se solicita reducirlos solo por superar 300 ms. La eliminación
global de transiciones decorativas en modo reducido es una decisión aprobada,
no un defecto que esta auditoría reabra.

## Oportunidad adicional

Al arrastrar en el árbol de módulos, `ModuleNavigation.tsx:311` cambia hermanos
con `list.insertBefore(...)` durante `pointermove`; solo se reduce la opacidad
del elemento activo. Los hermanos pueden cambiar de posición bruscamente.
Si una reproducción confirma pérdida de seguimiento, valorar una transición
de los hermanos desde su posición visual, conservando el elemento activo
pegado al gesto y el enfoque DOM-first. No añadir una entrada general ni
stagger de todos los módulos. Es una oportunidad separada de corregir las
interrupciones del FLIP ya existente.

## Siguiente fase y verificación prevista

Recomendación inicial: convertir 1, 2, 3 y 4 en planes; revisar 6 con un caso
reproducible de reordenaciones consecutivas antes de estimar su solución, y
acotar 5 según el coste de layout observado. 1 excluye tooltips/menciones si
3 elimina su animación; 2 y 6 comparten el helper FLIP y deben coordinarse.

La fase 3 de la skill exige seleccionar hallazgos antes de redactar planes.
No se han creado planes numerados ni se han marcado cambios como implementados.
Los planes seleccionados deberán incluir código actual, objetivos exactos,
límites y comprobaciones mecánicas y perceptivas independientes.

Para implementación posterior: build CSS y build del manager según sus
instrucciones; prueba de overlays con teclado/puntero, apertura/cierre repetidos,
reorder antes de terminar el anterior y movimiento reducido activado antes y
durante la sesión. En Animations de DevTools, revisar CSS al 10% de velocidad;
el scroll nativo se comprueba por separado. Perfilar sidebar y reorder con
contenido extenso antes de afirmar mejoras de frames. Preservar foco, selección,
valores de formulario, orden persistible y sincronización DOM/React.
