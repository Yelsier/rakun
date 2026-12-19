# Rakun: transacciones, eventos, tareas y programaciones

Plan acordado durante el grilling. Las entregas 1, 2, 3, 4, 5 y 6 están implementadas;
los webhooks y los límites de backups pendientes se describen más abajo. Este
documento describe el objetivo completo, no solo las funcionalidades ya disponibles.

## Estado de implementación

- Entrega 1 completada: contrato portable `DBService.transaction`, implementación
  Mongo, propagación a operaciones y versiones, protecciones de uso y manuales.
- Verificación: 18 pruebas nuevas correctas (13 contra un replica set temporal),
  pruebas de tipos y build completo del monorepo correctos.
- Suite de core con aislamiento: 350 pruebas correctas y tres fallos existentes
  reproducidos también sobre `HEAD` anterior a los cambios (dos fixtures de
  relaciones y un caso de permisos de idiomas). La ejecución sin aislamiento
  además arrastra mocks entre archivos; estos problemas quedan fuera de esta
  entrega.
- Entrega 2 completada: registros tipados/versionados de eventos, suscripciones y
  tareas desde bootstrap y plugins; repositorio portable ligado a la transacción
  ORM; suscriptores transaccionales y entregas durables independientes; ejecutor
  con leases renovables, recuperación, confirmación por propietario, cinco
  intentos, backoff con jitter y errores permanentes.
- Incluye estados, resultados JSON explícitos, cancelación de pendientes,
  reintento manual conservando identidad, control de solapamiento, límites por
  invocación, clasificación de tareas persistentes y outbox de auditoría con
  proyección deduplicada. Activación explícita mediante `eventSystem.enabled`;
  exige Mongo transaccional. Inicialización, parada y rebootstrap gestionan el
  ciclo de vida del ejecutor según el perfil de plataforma configurado.
- Entrega 3 completada: comandos compartidos por APIs, aplicaciones y tareas;
  contenido, operaciones masivas, restauraciones históricas, idiomas, plantillas
  y layouts con preparación transaccional de rutas y redirects.
- Revalidación, notificaciones deduplicadas, invalidaciones realtime y limpieza
  de media y colaboración mediante consumidores durables independientes.
  Migración explícita de identidad de notificaciones, incluidos backups antiguos.
  Hechos seguros de inicio y resultado para backups, migraciones y seguridad.
  Sin `eventSystem.enabled`, los mismos eventos y suscripciones se ejecutan en
  línea: preparación seguida de una cola FIFO por invocación, esperada antes de
  responder. No hay cadena antigua paralela, transacción, jobs persistentes ni
  recuperación en este modo; un fallo posterior conserva las escrituras y se
  propaga después de terminar los consumidores independientes.
- Uso de la entrega 3: `core/docs/commands.md`. Webhooks pendientes; la entrega 6
  se detalla más abajo.
  Scheduling y calendario del manager no forman parte de esta entrega.
- Uso y garantías de la entrega 2: `core/docs/events.md`.
- Verificación de la entrega 2: 24 pruebas nuevas correctas (22 contra un replica
  set temporal), pruebas de tipos y build completo del monorepo correctos. Suite
  de core con aislamiento: 392 pruebas correctas y los mismos tres fallos previos,
  reproducidos sobre `a8923ba` en un checkout separado sin estos cambios.

- Verificación de la entrega 3: 22 pruebas nuevas correctas contra un replica
  set temporal, pruebas de tipos y build completo del monorepo correctos.
  Suite de core con aislamiento: 414 pruebas correctas y los mismos tres fallos
  previos documentados (dos fixtures de relaciones y permisos de idioma).

- Entrega 4 completada: programaciones persistentes únicas y cron con
  `cron-parser`, UTC y zonas IANA por proyecto/programación; ventanas de ejecución
  y solapamientos independientes; materialización transaccional, identidad por
  programación/fecha, edición con revisión, pausa y cancelación de pendientes.
- Tareas integradas de publicación, retirada selectiva por identidad de asignación
  y backup idempotente por trabajo en worker persistente. Ventanas vinculadas,
  permisos/aprobación vigentes y recibos transaccionales para recuperar comandos
  editoriales sin repetirlos. Confirmación `keep`/`cancel` al guardar contenido
  programado; el diálogo del manager está disponible desde la entrega 6.
- Uso de la entrega 4: `core/docs/schedules.md`. La coordinación global de
  restauraciones con workers y el respaldo de definiciones de programación siguen
  pendientes; los backups actuales conservan su política de snapshots de contenido.
- Verificación de la entrega 4: 26 pruebas nuevas correctas (22 contra un replica
  set temporal), 90 casos de regresión de eventos/comandos/scheduling correctos,
  pruebas de tipos y build completo del monorepo correctos. Suite de core con
  aislamiento: 459 pruebas correctas y los mismos tres fallos previos documentados;
  se añadió después un caso adicional correcto de recuperación/restauración de backups.

- Entrega 5 completada: Bun conserva su ciclo periódico y cierre ordenado;
  Express ofrece bootstrap propio e inicialización antes de escuchar peticiones,
  con parada mediante `shutdownRakun()`. Next aplica su perfil serverless por
  defecto y expone ticks y salud protegidos por Bearer, tanto en el catch-all
  como en una ruta independiente, con presupuesto y lote configurables.
  Los perfiles explícitos y los transportes realtime conservan su configuración.
- Las activaciones externas/persistentes, fallos y antigüedad de trabajo vencido
  se consultan entre procesos, incluyendo programaciones aún sin materializar y
  leases abandonados. Uso, cron/CI y worker separado: `core/docs/execution.md`.
- Verificación de la entrega 5: 18 pruebas nuevas correctas (17 contra un replica
  set temporal); 99 pruebas de regresión de core, 33 de Next, 7 de Express y una
  del ejecutor Bun correctas. Pruebas de tipos y build completo del monorepo
  correctos. No se ha repetido la suite completa de core en esta entrega.

- Entrega 6 completada: página de Programaciones con calendario mensual y
  timeline/agenda, previsiones de cron calculadas en servidor y ejecuciones reales
  con zona, fechas, retraso, intentos, omisiones y resultados seguros. Filtros,
  páginas acotadas explícitas y navegación a contenido, trabajo y auditoría.
- Operaciones compartidas para consultar, crear/editar acciones integradas, pausar,
  reanudar, cancelar pendientes y reintentar fallos; permisos específicos de
  programaciones y trabajos además de los permisos sobre los recursos. Las tareas
  personalizadas se muestran sin exponer sus inputs privados ni permitir su
  creación/reemplazo desde los formularios integrados.
- Programación desde el editor y confirmación de mantener/cancelar fechas al
  guardar contenido normal o colaborativo y restaurar versiones. Ventanas
  vinculadas con correlación común; los cambios de sus fechas requieren cancelar
  ambas acciones y crear una nueva pareja. Inglés y español actualizados.
- Uso de la entrega 6: `core/docs/schedules.md` y `manager-react/docs/index.md`.
- Ajuste posterior de UX: el calendario queda para consulta y cancelación. La
  creación se realiza con formularios contextuales en el editor de contenido y
  junto a los backups en Sistema; las operaciones conservan su gestión avanzada.
- Corrección posterior: el calendario muestra exclusivamente definiciones y sus
  fechas, sin jobs de suscriptores ni efectos secundarios. Debug → Eventos separa
  los eventos de dominio de sus ejecuciones, con estados, intentos y resultados
  seguros. La despublicación del editor pasa el documento/variante completo a
  borrador, con protección frente a publicaciones reasignadas posteriores.
- Verificación de la entrega 6: 20 pruebas nuevas correctas (18 contra un replica
  set temporal), 95 casos distintos de eventos/comandos/scheduling/manager
  verificados entre las ejecuciones, pruebas de tipos y build completo correctos.
  Playwright sobre un host aislado con fixtures: calendario, agenda, formularios,
  reintentos, enlaces con basePath, confirmación keep/cancel/dismiss, estados de
  vacío/error/permisos, 360 px y tema oscuro. Axe sin infracciones en la pantalla
  comprobada. La prueba visual usa datos simulados; los contratos y permisos se
  verifican además contra Mongo real. No se repitió la suite completa de core.

## Resumen

Construir un sistema integrado y extensible donde las operaciones de negocio
emitan eventos y sus consumidores ejecuten las reacciones correspondientes.
Compartirá identidad y trazabilidad entre eventos, auditoría, notificaciones,
tareas y programaciones.

La implementación comienza por las transacciones del ORM. Después incorpora el
motor de eventos, migra las cadenas actuales y añade scheduling y su interfaz en
el manager.

Core definirá las garantías y la lógica común. Los adapters integrarán cómo se
ejecuta y despierta el motor según el despliegue. Mongo será la primera
implementación de persistencia, mediante contratos preparados para futuros
motores SQL.

## Arquitectura y contratos públicos

| Pieza | Contrato y responsabilidad |
| --- | --- |
| Transacciones | `db.transaction(async tx => …)`: operaciones ORM y repositorios participantes comparten commit o rollback. |
| Eventos | Definiciones tipadas y versionadas; emisión persistente dentro de una transacción. |
| Suscripciones | Consumidores identificados de forma estable, registrados desde core, aplicaciones o plugins. |
| Auditoría | Historial inmutable y seguro de hechos y resultados; conserva las APIs actuales de consulta. |
| Tareas | Definiciones tipadas y trabajos persistentes con ejecución, intentos, resultado y recuperación. |
| Programaciones | Creación y gestión de ejecuciones únicas o recurrentes, independientes del mecanismo que despierta al ejecutor. |
| Ejecución | Motor común para procesar trabajo pendiente, con integración persistente o mediante invocaciones externas. |

- Añadir registros públicos de eventos, suscripciones y tipos de tarea mediante
  bootstrap y plugins. Validar identificadores duplicados y esquemas
  incompatibles durante la inicialización.
- Los eventos incluirán identificador, tipo, versión, fecha, actor, recurso,
  correlación y causalidad. Sus datos serán explícitos y serializables; nunca
  contendrán contextos de petición, credenciales o documentos completos por
  defecto.
- Separar el registro operativo de eventos, los estados de ejecución y el
  historial de auditoría. Limpiar auditoría no podrá eliminar trabajo pendiente.
- Mantener `recordEvent()` como API de auditoría. La emisión de eventos de dominio
  será una operación distinta, con persistencia transaccional.
- Incorporar suscriptores transaccionales para cambios que deban quedar
  preparados antes de confirmar la operación, y suscriptores durables para
  reacciones independientes posteriores al commit.
- Cada consumidor durable tendrá su propia tarea y seguimiento. Un fallo de
  revalidación no repetirá una notificación ya completada.
- La entrega será «al menos una vez»: identificadores estables, consumidores
  idempotentes y deduplicación. Los efectos externos requerirán idempotencia
  propia o del receptor.

## Implementación por entregas

### 1. Transacciones portables en el ORM

- Definir `DBTransaction` sin tipos de sesión ni opciones específicas de Mongo.
- Propagar el contexto transaccional por lecturas, CRUD, unicidad, `upsert`,
  operaciones masivas, dependencias e historial de versiones, incluida su
  limpieza y restauración.
- Los hooks recibirán un `context.db` ligado a la misma transacción.
- Restringir el handle al callback: inicialmente sin transacciones anidadas,
  operaciones paralelas ni acceso directo a `rawDB`, backups o migraciones.
- Un error en una operación transaccional marcará la transacción para rollback,
  aunque el callback capture ese error.
- Usar las sesiones y reintentos del driver de Mongo; documentar que el callback
  puede repetirse y debe limitarse a trabajo transaccional.
- Detectar configuraciones sin soporte antes del callback. Nunca degradar
  silenciosamente a escrituras independientes.
- Revisar los cambios parciales anteriores contra este contrato; no
  considerarlos una implementación validada hasta superar las comprobaciones.

### 2. Persistencia de eventos y ejecutor de tareas

- Guardar el cambio de negocio, sus eventos y las entregas pendientes en la misma
  transacción.
- Ejecutar consumidores transaccionales antes del commit. Sus fallos revierten
  la operación completa.
- Activar consumidores durables únicamente después del commit. La recuperación
  dependerá del trabajo persistido, no de una señal en memoria.
- Implementar reclamación exclusiva, vencimiento y renovación de ejecución,
  recuperación tras caída y confirmación condicionada al propietario vigente.
- Incorporar estados consultables: pendiente, ejecutando, completado, fallido,
  cancelado y omitido; conservar intentos y resultados seguros.
- Aplicar cinco intentos por defecto, con espera exponencial y jitter,
  configurables por tipo de tarea. Los errores permanentes no se reintentan
  automáticamente.
- Las suscripciones nuevas recibirán eventos nuevos. Reintentar una entrega
  fallida conservará su identidad; no habrá reproducción automática de todo el
  historial.
- Permitir declarar tareas cortas y tareas que requieren un ejecutor persistente.

### 3. Migración de las cadenas actuales a suscripciones

Extraer comandos de dominio compartidos por APIs, tareas y aplicaciones. Las
reacciones dejarán de invocarse manualmente desde cada endpoint.

| Origen | Migración |
| --- | --- |
| Guardar, crear, restaurar, publicar, retirar o borrar contenido | Emitir eventos de dominio desde el flujo compartido, cubriendo también operaciones masivas. |
| Cambios de contenido y asignaciones de idioma | Suscriptores transaccionales actualizan rutas y redirects; después emiten `routes.changed`. |
| `routes.changed` | Consumidor durable solicita invalidación o regeneración al adapter correspondiente. |
| Comentarios y revisiones | Consumidores crean notificaciones idempotentes por evento, destinatario y tipo. |
| Cambios en notificaciones | Publicar invalidaciones de bandeja y contadores mediante el realtime existente. |
| Reemplazo o eliminación de media | Conservar el orden correcto de persistencia y ejecutar limpieza posterior y revalidación como trabajos recuperables. |
| Backups, restauraciones, migraciones y acciones relevantes de seguridad | Emitir hechos de inicio y resultado para auditoría, observación y futuras integraciones. |

- Capturar en los eventos los datos necesarios que después desaparecen: URLs
  anteriores, destinatarios determinados por la revisión vigente y claves
  antiguas de almacenamiento para limpieza privada.
- Mantener permisos, validación, reglas editoriales, decisiones de revisión y
  conflictos de URL dentro del comando correspondiente.
- Al confirmar una publicación, sus rutas y redirects deben estar preparados.
  Revalidación externa, notificaciones y futuros webhooks tendrán ejecución
  independiente.
- Los cambios Yjs sin guardar seguirán perteneciendo al estado de colaboración;
  no emitirán eventos de contenido guardado o publicado.
- Usar los mismos eventos y suscripciones en ambos modos. Sin persistencia,
  ejecutar la preparación y después las reacciones acumuladas en orden dentro de
  la misma llamada. `eventSystem.enabled` activa las garantías transaccionales y
  la entrega durable, no una segunda implementación del flujo de negocio.
- Preservar el registro automático de errores API y mutaciones exitosas,
  correlacionándolo con los eventos de dominio. Los errores se registrarán fuera
  de una transacción abortada.
- Mantener compatibles las notificaciones existentes mediante una migración
  explícita de su identidad de origen y deduplicación.
- Autenticación, emisión de credenciales y traducción interactiva conservarán sus
  contratos actuales; sus hechos y alertas secundarias podrán integrarse con
  eventos.

### 4. Scheduling y acciones integradas

- Soportar fechas únicas, recurrencias cron y varias programaciones sobre el mismo
  recurso.
- Guardar instantes en UTC, con zona IANA configurable por proyecto —UTC por
  defecto— y posibilidad de sobrescribirla por programación.
- Usar [cron-parser](https://github.com/harrisiirak/cron-parser) para calcular
  recurrencias y cubrir los cambios de horario con pruebas explícitas.
- Distinguir dos políticas: ventana de ejecución, tras la que la ocurrencia se
  omite; y a partir de, que permite ejecutarla con retraso.
- Mantener separada la política de solapamiento: omitir o esperar cuando ya
  exista una ejecución del mismo grupo.
- Deduplicar cada ocurrencia por programación y fecha prevista. Evitar que
  múltiples ejecutores creen el mismo trabajo.
- Cancelar trabajos pendientes; una ejecución ya iniciada no se presentará como
  cancelada ni se deshará automáticamente.
- Incorporar tareas integradas de publicación, retirada de contenido y creación
  de backups. Las aplicaciones y plugins podrán registrar otras tareas.
- Permitir ventanas de publicación mediante acciones vinculadas de publicar y
  retirar. Una publicación atrasada nunca se ejecutará después del final de su
  ventana.
- La retirada afectará únicamente a la variante y asignaciones programadas; se
  omitirá si otra variante las ha sustituido.
- Al guardar contenido programado, exigir confirmación para mantener las fechas
  incluyendo los cambios, o permitir cancelar la programación. Una variante
  permite preparar contenido independiente.
- Ejecutar sobre el último contenido guardado, respetando permisos y aprobación
  editorial vigentes. Los conflictos quedarán visibles y requerirán intervención.
- Hacer los backups idempotentes por trabajo y ejecutarlos en un worker
  persistente cuando su duración no sea compatible con serverless.

### 5. Integración con los adapters

- Core expondrá procesamiento acotado de trabajo pendiente y controles de inicio,
  parada y activación del ejecutor.
- Bun integrará el ciclo periódico con su servidor y cierre ordenado.
- Express ofrecerá integración con el ciclo de vida del host y `shutdownRakun()`.
- Next serverless expondrá un endpoint protegido y neutral para invocaciones
  externas, con presupuesto de tiempo y tamaño de lote configurables.
- Añadir ejemplos de configuración de schedulers externos, sin SDK obligatorio
  de Vercel ni Redis.
- Los avisos tras el commit podrán acelerar la ejecución; los ticks externos o
  persistentes garantizarán que el trabajo pendiente vuelva a encontrarse.
- Permitir un worker persistente separado que utilice el mismo bootstrap y base
  de datos para tareas largas.
- Aplicar correctamente los perfiles de plataforma por defecto de cada adapter,
  respetando las configuraciones explícitas.
- Conservar polling para serverless y la configuración actual de SSE. Realtime
  seguirá siendo un canal de refresco de UI, independiente del transporte durable.
- Exponer última activación, antigüedad del trabajo pendiente y fallos para
  detectar un scheduler externo ausente o detenido.

### 6. Manager: calendario, timeline y operación

- Crear una página de Programaciones con calendario mensual y timeline/agenda.
- Mostrar tanto ocurrencias previstas como ejecuciones reales: hora prevista,
  zona, inicio, final, retraso, omisión y resultado.
- Añadir filtros por recurso, acción, estado y rango temporal, con navegación a
  contenido, tarea y auditoría correlacionada.
- El calendario y la agenda sirven para consultar o cancelar programaciones y
  trabajos pendientes, sin creación, edición, pausa/reanudación ni reintentos.
- Crear las programaciones desde su recurso: backups en Sistema, junto a los
  backups; publicar/despublicar en el editor del propio contenido. Formularios
  contextuales sencillos, sin introducir IDs ni políticas técnicas. Las APIs
  conservan las opciones avanzadas de gestión.
- Ofrecer publicación y retirada programadas desde el editor, incluyendo los
  avisos al modificar contenido programado.
- Mostrar las tareas personalizadas aunque su creación se configure desde el
  servidor.
- Incorporar permisos específicos para consultar y gestionar programaciones y
  trabajos, además de los permisos sobre los recursos afectados.
- Usar los componentes existentes, contratos compartidos, traducciones estáticas
  y estados accesibles de carga, error y vacío.

## Verificación y criterios de aceptación

- Transacciones: commit, rollback, versiones, hooks, lectura de cambios propios,
  concurrencia, reintentos, liberación de sesiones y rechazo de usos inválidos.
  Mongo real mediante una instancia temporal con replica set.
- Eventos y tareas: caída antes/después del commit, entrega repetida, consumidores
  independientes, recuperación de ejecuciones, ejecutores competidores y
  deduplicación de notificaciones, auditoría y backups.
- Contenido y rutas: conflictos de URL, redirects antiguos/nuevos, publicación con
  aprobación vigente, locales, restauraciones, media y ausencia de revalidaciones
  por cambios Yjs sin guardar.
- Scheduling: fechas únicas, recurrencias, zonas y cambios horarios, retrasos,
  ventanas vencidas, ausencia de solapamientos, edición/cancelación y
  publicación/retirada de variantes sustituidas.
- Adapters: ejecución persistente, ticks serverless repetidos o concurrentes,
  autenticación, límites por invocación, cierre ordenado y worker separado.
- Manager: permisos, calendario/timeline, recurrencias futuras, estados reales,
  avisos de edición y trazabilidad completa.
- Actualizar los manuales de core, manager, adapters y paquetes afectados en cada
  entrega. Ejecutar las pruebas pertinentes y el build completo al modificar
  exports o contratos compartidos.

## Compatibilidad y límites acordados

- Mongo transaccional será requisito al activar los flujos durables; el primer
  hito mantendrá disponibles las operaciones normales sin transacción. La
  configuración requiere replica set o clúster compatible.
  [Requisitos de MongoDB](https://www.mongodb.com/docs/manual/data-modeling/enforce-consistency/transactions/).
- Los contratos nuevos serán portables; el adapter SQL queda como implementación
  futura.
- Los webhooks quedan previstos mediante eventos versionados, identidad estable,
  suscripciones y entregas independientes. Su configuración y envío HTTP se
  implementarán en una entrega posterior.
- Las notificaciones iniciales serán las del manager. Correo, push y usuarios de
  la web serán canales posteriores.
- El objetivo de puntualidad será aproximadamente un minuto con un disparador
  adecuado; la frecuencia y disponibilidad de ese disparador condicionan el
  retraso real.
- La purga automática estará desactivada por defecto. Ninguna limpieza podrá
  eliminar trabajo pendiente o información necesaria para recuperarlo.
- Los backups separarán definiciones de programación de estados operativos. Una
  restauración pausará la ejecución, invalidará trabajos obsoletos y recuperará
  las programaciones pendientes de revisión, sin reproducir entregas antiguas.
- El despliegue se realizará por entregas verificables. Cada flujo migrado tendrá
  un único camino de reacción por suscripciones, evitando ejecutar simultáneamente
  la cadena antigua y la nueva.
