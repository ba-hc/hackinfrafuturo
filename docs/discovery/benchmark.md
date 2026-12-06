# Pabellón Lleno — Competitive Benchmarking

**Fecha:** 2026-12-05 · **Estado:** investigación documental consolidada; diferenciación pendiente de validación. **Uso:** interno y respaldo para preguntas del jurado.

## 1. Alcance

Preservar y recuperar capacidad quirúrgica mediante la automatización del workflow de coordinación prequirúrgica, desde la tabla programada hasta su confirmación o modificación autorizada. Segmento inicial: unidades de cirugía mayor ambulatoria (CMA) de alto volumen; comercialización en clínicas privadas y posterior expansión pública. Ver [domain.md](domain.md) para proceso, restricciones y reglas operacionales.

**Status quo:** gestores prequirúrgicos, llamadas, reuniones de tabla, planillas, sistemas hospitalarios y pacientes condicionales. Resuelven parte del problema; la oportunidad es reducir trabajo de coordinación y pérdidas de capacidad que persisten, no reemplazar indiscriminadamente esos mecanismos.

## 2. Mapa competitivo

Capacidades descritas en fuentes públicas, no verificadas mediante pruebas de producto. Los enlaces son las fuentes de cada fila.

| Solución | Alcance documentado | Relevancia |
|---|---|---|
| [SITGEQ](https://sitgeq.com/que-hace-sitgeq/) (Chile) | Gestión integral quirúrgica, programación con IA, recursos, documentación, alertas por WhatsApp e interoperabilidad. [Operación en Hospital de Quilpué](https://hospitaldequilpue.cl/hospital-de-quilpue-inicia-operaciones-con-sitgeq-sistema-territorial). | Directa; principal referente local. |
| [Qventus](https://www.qventus.com/solutions/perioperative-care-coordination/) (EE. UU.) | Detección de riesgos, preparación preoperatoria, coordinación de tareas y asistentes de comunicación. [Surgical Growth](https://www.qventus.com/solutions/operating-room-utilization/) optimiza capacidad y bloques. | Directa; referente de automatización preventiva. |
| [ManageCare](https://www.managecare.ai/use-cases/surgical) | Anuncia automatización de preparación, coordinación y recuperación de cancelaciones desde listas de pacientes preparados. | Directa; alto solapamiento conceptual. Despliegue y eficacia no corroborados independientemente. |
| [LeanTaaS iQueue](https://leantaas.com/products/operating-rooms/) | Optimización de bloques, recursos, preparación de casos y rendimiento quirúrgico. | Directa en gestión de capacidad. |
| [WiseMed / QxWise](https://www.wisemedchile.com/) (Chile) | Anuncia programación quirúrgica optimizada, reducción de suspensiones, reprogramación y tiempos muertos. | Directa; alcance operativo específico por confirmar. |
| [Motor de Ejecutabilidad](https://www.latribuna.cl/vivir-bien/2026/09/23/esperar-menos-para-vivir-mejor-tecnologia-creada-por-cabrerino-busca-aprovechar-los-cupos-disponibles-para-cirugias.html) (Chile) | Evalúa candidatos y restricciones ante cupos disponibles. | Directa parcial; referente técnico. |
| [Medinet](https://medinetapp.com/soluciones/gestion-quirofano) | Gestión quirúrgica integral: orden, presupuesto, admisión, tabla y chequeos. | Alternativa e integración potencial. |
| [Elipse Salud](https://elipse.ai/elipse-salud/) / [Cero.ai](https://cero.ai/) | Contactabilidad, confirmaciones, agendamiento y listas de espera. | Indirecta; sustitutos del componente de comunicación. |

## 3. Antecedente nacional: Motor de Ejecutabilidad

Prototipo de Matías Navarro, reconocido como Best AI Builder en Claude Impact Lab Longevidad (5–6 de agosto de 2026). Según la [entrevista del 23-09-2026](https://www.latribuna.cl/vivir-bien/2026/09/23/esperar-menos-para-vivir-mejor-tecnologia-creada-por-cabrerino-busca-aprovechar-los-cupos-disponibles-para-cirugias.html), operaba con datos sintéticos y aún no contaba con piloto real.

| Dimensión | Motor de Ejecutabilidad | Pabellón Lleno (propuesto) |
|---|---|---|
| Trigger | Cupo liberado | Cirugía programada |
| Prevención | Monitorización preventiva de la tabla no confirmada | Detección anticipada y gestión de riesgos |
| Incidencias | Identifica impedimentos, responsables y plazos | Ejecuta acciones autorizadas y verifica resolución |
| Recuperación | Ordenamiento determinista y verificación de candidatos | Compatibilidad, contacto y coordinación de reemplazos |
| Decisiones | Aprobación humana y auditoría | Aprobación humana y auditoría |

Su alcance documentado se centra en aprovechar cupos disponibles, aunque también identifica pendientes para futuras oportunidades. No reducirlo a un simple algoritmo de asignación. La diferencia candidata es temporal y operacional: preservar primero la cirugía original y recuperar capacidad como segunda línea. No implica reutilizar código o propiedad intelectual ajena.

## 4. Gap Analysis y posicionamiento

**No se identificó una brecha de mercado exclusiva.** Qventus, ManageCare y SITGEQ presentan solapamientos relevantes. IA, voz, reglas, interoperabilidad y reemplazo no son novedades por sí solos.

| Hipótesis diferencial | Evidencia necesaria |
|---|---|
| Prevención y recuperación en un ciclo continuo | Demostrar una incidencia resuelta y otra que termina en recuperación autorizada. |
| Ejecución agéntica, no solo alertas | Acciones mediante herramientas, seguimiento y verificación de resultados. |
| Adopción modular en CMA privadas sobre sistemas existentes | Piloto con datos accesibles, baja carga de integración y menor trabajo manual. |
| Adaptación al contexto chileno | Protocolos configurables, prioridad institucional, supervisión y trazabilidad. |

**Posicionamiento candidato:** capa agéntica que automatiza la coordinación prequirúrgica para preservar la capacidad programada y recuperar aquella que inevitablemente se libera, sin sustituir el software hospitalario.

Flujo de valor: **anticipar → resolver → preservar → recuperar cuando corresponda**. Respetar las restricciones de [domain.md](domain.md); la IA no decide aptitud ni prioridad clínica.

## 5. Decisiones y pendientes de alineación

- Mantener el problema y segmento acordados; no pivotar únicamente por la existencia de competidores.
- Contrastar el producto de Benja con el flujo diferencial y seleccionar qué capacidades serán realmente demostrables. Evitar anunciar integraciones o automatizaciones no implementadas.
- Medir valor incremental respecto al status quo: capacidad preservada/recuperada, cirugías efectivamente realizadas y tiempo administrativo. No confundir simulación con eficacia clínica.
- Pendiente: entrevistas con CMA privadas, demos de competidores, precios, costos de integración y validación de superioridad. No inferir ausencia de una funcionalidad porque no aparece en fuentes públicas.

## 6. Comunicación al jurado

El benchmarking es material interno y de respaldo. No dedicar el pitch principal al Motor de Ejecutabilidad; mencionarlo si preguntan por antecedentes similares. Mostrar diferenciación mediante el flujo funcional y no mediante afirmaciones de exclusividad.

**Respuesta ante preguntas:** existen soluciones de preparación y optimización quirúrgica, incluido un prototipo chileno centrado en cupos liberados. Nuestro enfoque busca automatizar la coordinación antes de la suspensión y recuperar capacidad cuando la prevención no basta. La mejora frente a otras soluciones es una hipótesis por validar.

**Regla narrativa:** no buscamos solamente rellenar pabellones vacíos; buscamos evitar que queden vacíos en primer lugar.
