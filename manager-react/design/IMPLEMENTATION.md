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
