# Especificación técnica — Pabellón Lleno

Documentación para construir y validar el sistema: especificación funcional y técnica, diagramas, investigación de respaldo y los registros que sostienen cada decisión.

**Estado:** propuesta, por confirmar. Fecha: 2026-12-05. Nada de esto reemplaza la validación con personas de pabellón (ver `documentos/guia_entrevista.md`).

## Contenido

| Archivo | Qué es |
|---|---|
| [`especificacion_sistema.md`](especificacion_sistema.md) | Especificación completa: actores, flujo, reglas, requisitos funcionales y no funcionales, historias de usuario, arquitectura, modelo de datos, permisos, seguridad y despliegue. |
| `arquitectura.svg` / `.png` | Vista de arquitectura de software. |
| `flujo_definitivo.svg` / `.png` | Flujo operativo definitivo (etapas E0–E11 y estados). |
| `flujo_agentico.svg` / `.png` | Flujo de los agentes y las decisiones humanas. |
| [`registros/hipotesis.csv`](registros/hipotesis.csv) | Hipótesis refutables con criterio de rechazo. |
| [`registros/experimentos.csv`](registros/experimentos.csv) | Experimentos con umbral fijado antes de ejecutar. |
| [`registros/evidencias.csv`](registros/evidencias.csv) | Evidencia secundaria: afirmación, fuente, unidad, límite y estado. |
| [`registros/competencia.csv`](registros/competencia.csv) | Alternativas y competidores con su alcance documentado. |
| [`investigacion/`](investigacion/) | Fuentes primarias: orientaciones del Minsal y monografía de la Superintendencia de Salud. |
| [`documentos/guia_entrevista.md`](documentos/guia_entrevista.md) | Guion de entrevista de descubrimiento (Mom Test) y criterios de evidencia. |

## Cómo leerlo

1. `especificacion_sistema.md`, secciones 1–2: actores y flujo operativo.
2. Secciones 3–6: reglas, requisitos e historias de usuario.
3. Sección 7: arquitectura, datos, permisos y despliegue.
4. `registros/`: qué se sabe, qué no y cómo se comprueba.
5. `investigacion/`: fuente original de las reglas citadas (EV-).

## Convenciones

- **[D]** demo de la hackatón · **[P]** piloto en un hospital · **[H]** hoja de ruta.
- **EV-**, **R-**, **H-** y **EXP-** remiten a los archivos de `registros/`.
- Las metas numéricas son propuestas del equipo, no mediciones.
- Sin nombres, correos ni teléfonos de entrevistados; sin datos de pacientes.

## Documentos relacionados en el repositorio

- [`../problem-research.md`](../problem-research.md) — síntesis de la investigación del problema.
- [`../discovery/domain.md`](../discovery/domain.md) — proceso AS-IS, restricciones y normativa.
- [`../discovery/benchmark.md`](../discovery/benchmark.md) — competencia y diferenciación.
- [`../architecture.md`](../architecture.md) y [`../product.md`](../product.md) — resúmenes de arquitectura y producto.

## Fuera de este directorio

El pitch, el lean canvas y la lógica comercial no forman parte de esta carpeta; viven en los documentos de negocio del repositorio.
