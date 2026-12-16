# Diagnóstico de arquitectura de Rakun — 16 de diciembre de 2026

[Abrir el informe visual completo](./architecture-review-2026-12-16.html).

El informe contiene seis oportunidades de refactor con archivos y líneas,
ejemplos de fricción, diagramas antes/después, beneficios, alcance, riesgos y
deletion test. Distingue problemas demostrables, hipótesis y decisiones
razonables que conviene conservar. Es un diagnóstico histórico, no una
especificación ni un plan de implementación aprobado.

## Alcance y referencia

- Referencia final: `3da36fc7514a222e92244853834159ef437e7106`.
- Historial: 150 commits sin merges, entre el 29 de julio y el 16 de diciembre
  de 2026; rutas históricas de adapters agrupadas bajo sus nombres actuales.
- Áreas: core, manager, adapters, contratos, media, colaboración y pruebas.
- Documentación: AGENTS, manuales y README relevantes, arquitectura del editor
  y [plan de transacciones y eventos](../plans/event-system.md).
- El diagnóstico original fue de solo lectura y se generó fuera del
  repositorio. Este archivo y el HTML se añadieron después para archivarlo.
- No se implementaron refactors.

## Cinco hallazgos principales

| Prioridad | Hallazgo | Evidencia y fricción | Alcance y riesgo |
| --- | --- | --- | --- |
| 1 | Lectura de media incompatible con URLs relativas | `reimportMedia.ts:144–148` utiliza una URL válida para el navegador en `fetch` del servidor, que la rechaza. | Core y storage; riesgo medio al revisar el contrato de lectura. |
| 2 | Upload materializado antes de autorizar | `adapters/next/src/index.ts:53–59` y `adapters/bun/src/api.ts:149–153` consumen el cuerpo antes de la sesión, token y límite firmado de core. | Core, Next y Bun; riesgo medio en streams y cancelación. |
| 3 | Ejecución de operaciones duplicada | Express, Next y Bun repiten autenticación, validación, hooks y errores. Un error de validación de salida se clasifica como 400 del cliente. | Core y tres adapters; riesgo medio/alto por el ciclo completo. |
| 4 | Los editores conocen el protocolo de guardado colaborativo | Página, template y shared layout coordinan `flush`, mutación, revisión y vector guardado. La duplicación es demostrable; no se demostró pérdida de datos. | Manager inicialmente; riesgo medio por concurrencia y modo offline. |
| 5 | Storage local con reglas y comportamientos divergentes | Tres implementaciones, diferencias en rangos y caché, y Next conoce configuración privada de Express. | Tres adapters; riesgo medio/alto por compatibilidad de tokens y rutas. |

El sexto candidato es concentrar la compensación del reemplazo de media,
coordinándolo con el plan de eventos existente. El informe también justifica
conservar la separación de contratos e implementación, los adapters de
framework, las capacidades de plataforma y las pruebas útiles de colaboración.

## Recomendación inicial

Empezar por caracterizar la reimportación con URL relativa y almacenamiento
privado. Después, explorar cómo concentrar la lectura de origen en el módulo
de media. Tiene un fallo concreto y un alcance más acotado que unificar toda
la ejecución de operaciones. Todavía no se ha elegido una interfaz nueva.

## Verificación realizada

Pasaron 18 pruebas focalizadas:

- Manager: `yDocument.test.ts` e `indexedDbPersistence.test.ts` — 5 correctas.
- Core: `collaboration/service.test.ts`, `media/reimportMedia.test.ts` y
  `media/replaceMedia.test.ts` — 13 correctas.

La comprobación mínima de `fetch('/api/media/example')` en Bun 1.4 devolvió
`TypeError: fetch() URL is invalid`.

No se ejecutaron build, suite global, Mongo real, servidores de preview ni
vídeo real. Estas pruebas no cubren todos los recorridos completos señalados.
El HTML incluye los comandos ejecutados y los límites de cada conclusión.

## Lectura del HTML

Abrir el HTML en un navegador. Incluye CSS propio y seis diagramas antes/después
que siguen disponibles sin conexión. Tailwind y el gráfico Mermaid de
dependencias se cargan mediante CDN y requieren conexión.
