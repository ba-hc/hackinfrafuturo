# Pabellón Lleno — Problem Research

> **Nota de consolidación (2026-12-05):** este documento conserva la investigación inicial y los escenarios de impacto. Las cifras vigentes, el workflow y las hipótesis están en [domain.md](discovery/domain.md); la competencia y el posicionamiento, en [benchmark.md](discovery/benchmark.md). No usar este documento como fuente única.

**Fecha:** 2026-12-05 · **Estado:** investigación documental inicial consolidada; pendiente de validación en terreno. Síntesis del documento de respaldo original (13 páginas), con referencia a la actualización posterior del Domain Discovery.

## 1. Tesis y alcance

**No somos una startup que pretende solucionar todas las listas de espera. Somos una startup que pretende resolver uno de los factores que contribuyen a ellas:** la pérdida evitable de capacidad quirúrgica por fallas de preparación y coordinación.

El problema combina suspensiones de cirugías electivas, recursos que quedan ociosos y dificultades para recuperar cupos. Afecta a pacientes, equipos de coordinación prequirúrgica y establecimientos de salud. No toda suspensión es evitable ni todo cupo liberado es recuperable.

## 2. Magnitud del problema en Chile

| Indicador | Dato | Fuente |
|---|---:|---|
| Personas en espera quirúrgica no GES, junio 2026 | 412.834 | [1, 2] |
| Intervenciones en espera, junio 2026 | 475.553 | [1, 3] |
| Mediana de espera quirúrgica no GES | 277 días | [1] |
| Suspensiones electivas mayores, ene.–sep. 2025 | 24.440 (~90/día) | [4] |
| Utilización promedio histórica de pabellón público | 4,8 de 9 h diarias | [6] |
| Suspensiones consideradas evitables, 2017–2020 | 92–96% | [7] |
| Suspensiones consideradas evitables, Hospital Base Valdivia, 2014–2018 | 80,1% | [8] |
| Costo unitario histórico de cirugía pública | USD 3.000 (estudio de 2020) | [6] |

**Actualización posterior:** enero–junio 2026: 15.279 suspensiones de 231.263 cirugías mayores electivas programadas (6,61%). Ver [domain.md](discovery/domain.md), §5, para fuente oficial, clasificación actualizada y límites. No comparar directamente las categorías de 2025 y 2026 por reclasificación. Las cifras corresponden a la red pública, no a clínicas privadas.

## 3. Causas y consecuencias

En enero–septiembre de 2025, las principales causas registradas fueron administrativas (37,1%), equipo quirúrgico (34,0%), paciente (16,1%) y apoyo logístico (9,0%) [4]. La clasificación administrativa incluía falta de cama, documentación, preparación y consentimiento, entre otras causas. La distribución actualizada está en el Domain Discovery.

| Afectado | Dolor |
|---|---|
| Paciente | Retraso del tratamiento, repetición de exámenes, nueva coordinación familiar y laboral. |
| Equipo prequirúrgico | Contactabilidad, verificación de antecedentes y coordinación manual entre unidades. |
| Establecimiento | Capacidad ociosa, costos fijos comprometidos y menor producción quirúrgica. |

El BID identifica la contactabilidad como un nudo crítico [27]. La compra de capacidad privada tampoco garantiza ejecución: en una licitación histórica de Fonasa, 5.530 de 26.002 pacientes derivados fueron operados dentro del contrato [13].

## 4. Evidencia de intervención

| Experiencia | Resultado | Límite |
|---|---|---|
| Unidad prequirúrgica, Instituto Nacional del Cáncer [9] | Suspensiones por causa del paciente: 2,9% → 1,2% | Retrospectivo; tasa global sin cambio. |
| Llamadas de enfermería, centro ambulatorio EE. UU. [17] | 53% menos cancelaciones el día de cirugía | Un centro, antes/después. |
| Centro pediátrico EE. UU. [18] | 16,8% → 8,8% de cancelaciones | Un centro, antes/después. |
| AMBUPROG, ensayo aleatorizado multicéntrico [20] | 5,6% vs. 5,8%; sin efecto significativo | Checklist telefónico; 3.900 pacientes. |
| Hospital Eduardo Pereira, IA por WhatsApp [16] | Inasistencia a citas: 14,7% → 9,7% | Póster; citas, no cirugías. |
| Qventus [21] | Declara 20–35% menos cancelaciones | Dato comercial, no validación independiente. |

**Hipótesis:** preguntar y recordar no basta; el valor potencial está en actuar sobre los impedimentos detectados y verificar su resolución. La evidencia es heterogénea y no demuestra que nuestro producto funcione.

## 5. Impacto potencial (escenarios originales)

Base histórica: 24.440 suspensiones en nueve meses de 2025, anualizadas a ~32.600 [4]. Los porcentajes son supuestos ilustrativos de suspensiones evitadas que se traducirían en cirugías adicionales, no resultados ni pronósticos validados.

| Reducción hipotética | Cirugías adicionales/año | Valor productivo a USD 3.000/cirugía |
|---:|---:|---:|
| 20% | ~6.500 | ~USD 19,6 M |
| 35% | ~11.400 | ~USD 34,2 M |
| 50% | ~16.300 | ~USD 48,9 M |

El costo unitario histórico no equivale a ahorro efectivo ni a ingresos del negocio. Parte de los cupos ya se recupera manualmente. La proporción realmente abordable, la adopción y la efectividad incremental deben medirse. No atribuir mortalidad en lista de espera a la demora sin evidencia causal ni prometer vidas salvadas.

## 6. Hipótesis de solución y encaje con el track

Automatizar la coordinación prequirúrgica mediante agentes que anticipen incidencias, ejecuten acciones autorizadas, verifiquen requisitos y recursos, preserven la cirugía original y faciliten la recuperación de capacidad liberada cuando corresponda. Decisiones clínicas y cambios de programación bajo autorización humana; datos sintéticos para la demo.

- **Impacto (35%):** más cirugías efectivamente realizadas con capacidad existente.
- **Creatividad (25%):** hipótesis de ejecución agéntica integral, pendiente de diferenciación demostrada.
- **Funcionalidad (25%):** ciclo completo de detección, coordinación, autorización y actualización.
- **Complejidad técnica (15%):** herramientas, restricciones, estados y trazabilidad.

Track Industrias Olvidadas: agentes de principio a fin, interacción sin teclado y cuellos de botella críticos en salud.

## 7. Validación pendiente y documentos relacionados

- Medir volumen, causas de suspensión, recuperación manual y tiempo administrativo en el primer establecimiento colaborador.
- Validar con coordinadores quirúrgicos la frecuencia del dolor, acceso a información y factibilidad de intervenir.
- Medir por separado prevención y recuperación; comparar cirugías realizadas contra una línea base.

Para workflow, actores, reglas y restricciones: [domain.md](discovery/domain.md). Para alternativas, competencia y diferenciación: [benchmark.md](discovery/benchmark.md). El alcance del MVP y la tesis comercial definitiva se consolidan tras la alineación negocio-producto.

## Fuentes

Referencias seleccionadas del documento original; se conserva su numeración. No constituyen una auditoría independiente de las publicaciones.

- [1] [MINSAL — Glosa 06, II trimestre 2026](https://www.ciperchile.cl/wp-content/uploads/Glosa-06-LE-II-trimestre-2026-1-final-IQ.pdf).
- [2] [CIPER — Listas de espera quirúrgicas no GES (2026)](https://www.ciperchile.cl/2026/09/29/informe-de-la-subsecretaria-de-redes-asistenciales-muestra-aumento-de-listas-de-espera-para-intervenciones-quirurgicas-no-ges/).
- [3] [The Clinic — Intervenciones quirúrgicas atrasadas (2026)](https://www.theclinic.cl/2026/08/31/la-primera-prueba-del-minsal-en-listas-de-espera-retrasos-ges-presentan-baja-inedita-pero-cirugias-atrasadas-aumentaron-y-ya-superan-las-475-mil/).
- [4] [MINSAL — Glosa 06, III trimestre 2025](https://www.minsal.cl/wp-content/uploads/2025/11/1764018133827_Glosa-06-LE-III-trimestre-2025.pdf).
- [6] [Comisión Nacional de Productividad — Uso eficiente de quirófanos (2020)](https://cnep.cl/wp-content/uploads/2025/05/Uso-eficiente-de-quirofanos-resumen-ejecutivo.pdf).
- [7] [Aguilar y Velasco / IPSUSS — Uso de pabellones quirúrgicos (2022)](https://www.ipsuss.cl/ipsuss/site/docs/20221125/20221125010103/uso_pabellones_en_chile__2022__aguilar__velasco__ipsuss_.pdf).
- [8] [Catalán et al. — Suspensión quirúrgica, Hospital Base Valdivia](https://www.revistacirugia.cl/index.php/revistacirugia/article/download/1352/589).
- [9] [Valls et al. — Unidad Pre-Quirúrgica, Instituto Nacional del Cáncer (2023)](https://revistachilenadeanestesia.cl/PII/revchilanestv52n8-19.pdf).
- [13] [El Mostrador — Cirugías licitadas por Fonasa (2024)](https://www.elmostrador.cl/noticias/2024/01/16/todo-igual-un-79-de-los-pacientes-en-lista-de-espera-licitados-a-clinicas-privadas-no-fue-atendido).
- [16] [Hospital Eduardo Pereira — IA y contactabilidad (2025)](https://congresospye.uv.cl/files/e-poster/dia1/CIAE_402/1584.pdf).
- [17] [HealthDay — Llamadas de enfermería y cancelaciones (2011)](https://www.healthday.com/healthpro-news/general-health/nurses-calls-decrease-day-of-surgery-cancellations-654555.html).
- [18] [HealthExec — Contacto preoperatorio y cancelaciones](https://healthexec.com/topics/healthcare-management/healthcare-economics/contacting-patients-surgery-cuts-cancellations).
- [20] [AMBUPROG — Ensayo aleatorizado de checklist telefónico (2016)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC4734771/).
- [21] [Qventus — Material comercial sobre cancelaciones (2026)](https://www.qventus.com/wp-content/uploads/2026/02/Qventus-eBook-35MProblem-SurgicalLeakage-1.pdf).
- [27] [BID — Cómo acortar las listas de espera: tres pilotos en Chile](https://publications.iadb.org/publications/spanish/document/Como-acortar-las-listas-de-espera-en-los-sistemas-publicos-de-salud-aprendizajes-de-tres-pilotos-implementados-en-Chile.pdf).
