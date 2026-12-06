# Pabellón Lleno — Competitive Benchmarking

**Fecha:** 2026-12-05 · **Estado:** investigación documental consolidada; diferenciación y H-009 pendientes de validación. **Uso:** interno y respaldo para preguntas del jurado.

## 1. Alcance y segmento

Preservar y recuperar capacidad quirúrgica mediante la automatización del workflow de coordinación prequirúrgica, desde la construcción y auditoría Pre-flight de la tabla programada hasta su confirmación por voz o modificación autorizada. La especificación operativa base modela el hospital público chileno, pero se resolvió la estrategia de entrada: **Núcleo Común → Piloto CMA Privada → Escala Hospital Público**. El piloto inicial en CMA privada valida el contacto telefónico real, la prevención prequirúrgica y el control de insumos/prestaciones sin extrapolar las reglas de lista única pública. Ver [product.md](../product.md#1-producto-y-límites).

**Status quo:** gestores prequirúrgicos, llamadas, reuniones de tabla, planillas, sistemas hospitalarios y pacientes condicionales. Resuelven parte del problema; la oportunidad es reducir trabajo de coordinación y pérdidas de capacidad que persisten, no reemplazar indiscriminadamente esos mecanismos.

## 2. Mapa competitivo

Capacidades descritas en fuentes públicas, no verificadas mediante pruebas de producto. La ausencia de una función en la fuente no prueba que no exista. Los enlaces son las fuentes de cada fila.

| Solución | Alcance documentado | Relevancia | Límite de la fuente |
|---|---|---|---|
| [SITGEQ](https://sitgeq.com/que-hace-sitgeq/) (Chile) | Gestión integral quirúrgica, programación con IA, recursos, documentación, alertas por WhatsApp e interoperabilidad. [Operación en Hospital de Quilpué](https://hospitaldequilpue.cl/hospital-de-quilpu-inicia-operaciones-con-sitgeq-sistema-territorial). | Directa; principal referente local. | Anuncio con metas, sin resultados medidos. La nota no describe contacto con pacientes ni relleno de cupos (EV-011). |
| [Qventus](https://www.qventus.com/solutions/perioperative-care-coordination/) (EE. UU.) | Detección de riesgos, preparación preoperatoria, coordinación de tareas y asistentes de comunicación; declara 20–35% menos cancelaciones. [Surgical Growth](https://www.qventus.com/solutions/operating-room-utilization/) optimiza capacidad y bloques. | Directa; referente de automatización preventiva. | Cifras del proveedor, sin estudio independiente; requiere ficha clínica electrónica integrada; sin señales de presencia en Chile en lo leído (EV-009). |
| [ManageCare](https://www.managecare.ai/use-cases/surgical) | Anuncia automatización de preparación, coordinación y recuperación de cancelaciones desde listas de pacientes preparados. | Directa; alto solapamiento conceptual. | Despliegue y eficacia no corroborados independientemente. |
| [LeanTaaS iQueue](https://leantaas.com/products/operating-rooms/) | Optimización de bloques, recursos, preparación de casos y rendimiento quirúrgico. | Directa en gestión de capacidad. | Alcance revisado en gestión de capacidad; contacto prequirúrgico y reemplazo de cupos no verificados en la fuente. |
| [WiseMed / QxWise](https://www.wisemedchile.com/) (Chile) | Anuncia programación quirúrgica optimizada, reducción de suspensiones, reprogramación y tiempos muertos; pilotea gestión de camas. | Directa; alcance operativo específico por confirmar. | Nota de prensa; no describe contacto prequirúrgico con protocolo ni relleno de cupos (COMP-008). |
| ENIAX PatricIA | Gestión de citas por varios canales, incluido el teléfono. | Adyacente; ya opera el canal telefónico y la relación con prestadores. | Notas de prensa de 2019 y 2025 leídas por un asistente de búsqueda; no describen cirugía, contacto prequirúrgico con protocolo ni relleno de cupos. Sin EV asignado; registro COMP-008, con URL truncada en el CSV. |
| [Keirón](https://www.df.cl/df-lab/innovacion-y-startups/startup-keiron-inicia-piloto-de-su-plataforma-de-gestion-y-acompanamiento) (Chile) | Gestión y acompañamiento prequirúrgico por WhatsApp: recordatorios, validación de exámenes y presupuestos. Piloto de tres meses en el Hospital del Trabajador ACHS. Empresa de 2019; premio MedTech Challenge Chile 2025. | Directa en gestión prequirúrgica; solapamiento con el contacto, no con el reemplazo de cupos. | Nota de prensa del 2025-11-12 leída por un asistente de búsqueda; no menciona voz, suspensiones ni relleno de cupos. Producto y precio no probados (EV-010). |
| [Motor de Ejecutabilidad](https://www.latribuna.cl/vivir-bien/2026/09/23/esperar-menos-para-vivir-mejor-tecnologia-creada-por-cabrerino-busca-aprovechar-los-cupos-disponibles-para-cirugias.html) (Chile) | Evalúa candidatos y restricciones ante cupos disponibles. | Directa parcial; referente técnico. | Datos sintéticos y sin piloto real al momento de la entrevista (2026-09-23). |
| [Medinet](https://medinetapp.com/soluciones/gestion-quirofano) | Gestión quirúrgica integral: orden, presupuesto, admisión, tabla y chequeos. | Alternativa e integración potencial. | Sin evaluación de producto en este benchmark. |
| [Cero](https://www.ycombinator.com/companies/cero) (Chile y Latam) | Confirmación y cancelación de citas por WhatsApp a escala; cobra por comunicación efectiva; clientes en Chile, México y Colombia. | Indirecta; ya tiene canal, clientes y modelo de cobro. Puede extenderse a cirugía. | Ficha de 2021; no menciona cirugías, pabellón ni lista de espera quirúrgica (EV-012). |
| [Elipse Salud](https://elipse.ai/elipse-salud/) | Contactabilidad, confirmaciones, agendamiento y listas de espera. | Indirecta; sustituto del componente de comunicación. | No revisado en detalle para este benchmark. |

**Hallazgos nuevos (2026-12-05):**

- **Keirón** ya hace gestión prequirúrgica por WhatsApp en un piloto chileno. Impide afirmar que nadie hace contacto prequirúrgico en Chile. No hay evidencia de voz saliente, detección de suspensiones ni relleno de cupos.
- **ENIAX PatricIA** gestiona citas por varios canales, incluido el teléfono. El canal telefónico no es diferencial por sí solo. No hay evidencia de workflow quirúrgico.
- **Cero** tiene escala, canal y cobro por comunicación efectiva; su ficha no menciona cirugía.
- **SITGEQ** construye desde el sector público y cubre suspensiones y recursos, pero la fuente son metas anunciadas, no resultados.

La diferenciación no puede apoyarse en usar WhatsApp, usar voz o gestionar citas. Debe demostrarse desde el **Constructor y Auditoría Pre-flight de la tabla** (`EV-035`, `EV-036`, consistente con `EV-007`: preguntar por teléfono no basta sin detectar ni corregir impedimentos) seguido del ciclo **llamada telefónica real → corrección → recuperación compatible aprobada**, con trazabilidad.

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

## 4. Gap analysis y posicionamiento

**No se identificó una brecha de mercado exclusiva.** Qventus, ManageCare y SITGEQ presentan solapamientos relevantes. IA, voz, reglas, interoperabilidad y reemplazo no son novedades por sí solos.

| Hipótesis diferencial | Evidencia necesaria |
|---|---|
| Auditoría Pre-flight de tabla + prevención y recuperación en un ciclo continuo | Demostrar detección previa de riesgos en tabla (insumos, cama, alergias, lateralidad; `EV-036`), una incidencia resuelta por llamada telefónica real y otra que termina en recuperación compatible autorizada (`EV-007`, `EV-035`). |
| Ejecución agéntica, no solo alertas | Acciones mediante herramientas, seguimiento y verificación de resultados. |
| Adopción modular en CMA privadas sobre sistemas existentes | Piloto con datos accesibles, baja carga de integración y menor trabajo manual. |
| Adaptación al contexto chileno | Protocolos configurables, prioridad institucional, supervisión y trazabilidad. |

**Posicionamiento candidato:** capa agéntica que arranca con el **Constructor/Auditoría Pre-flight de la tabla** y automatiza la coordinación prequirúrgica con llamadas telefónicas reales para preservar la capacidad programada y recuperar aquella que inevitablemente se libera mediante reemplazo compatible, sin sustituir el software hospitalario.

Flujo de valor: **auditar tabla (Pre-flight) → contactar por voz → resolver → preservar → recuperar compatiblemente cuando corresponda**. Respetar las restricciones de [domain.md](domain.md); la IA no decide aptitud ni prioridad clínica.

### 4.1 Hipótesis competitiva pendiente

| ID | Hipótesis | Evidencia actual | Se refuta si | Estado |
|---|---|---|---|---|
| H-009 | Ninguna solución en uso en hospitales públicos chilenos rellena cupos quirúrgicos caídos llamando a la lista de espera. | Notas y fichas leídas el 2026-12-05 (EV-009 a EV-012 y COMP-008). Ninguna lo describe; es ausencia de mención, no prueba. | Una persona de pabellón nombra un sistema que ya lo hace, o Keirón, Cero, SITGEQ o WiseMed lo publican. | No validada. |

**Matiz obligatorio:** la norma MINSAL ya asigna a la UPPQ coordinar el reemplazo cuando alguien no confirma (EV-021) y define pacientes condicionales en suplencia (EV-022). La hipótesis no es que el reemplazo manual no exista, sino que no hay una solución en uso que lo automatice llamando a la lista de espera. No convertir H-009 en una afirmación de mercado.

**Hipótesis comercial:** el registro no contiene una hipótesis formal de precio ni disposición a pagar. H-005 (rol que autoriza una prueba) es la más cercana a adopción y se sintetiza en [domain.md](domain.md#7-hipótesis-operacionales-y-regulatorias-pendientes). Segmento de entrada, precio y modelo de adopción se retoman en el Lean Canvas v1.0; no se consolidan aquí.

## 5. Decisiones y pendientes de alineación

- **Segmento de entrada (resuelto):** estrategia **Núcleo Común → Piloto CMA Privada → Escala Hospital Público**. El piloto en CMA privada valida voz, prevención prequirúrgica y control de insumos sin extrapolar las reglas de lista única pública. No presentar reglas públicas como si rigieran automáticamente en CMA privada.
- Mantener el problema y el segmento acordados; no pivotar únicamente por la existencia de competidores.
- Contrastar el producto de Benja con el flujo diferencial y seleccionar qué capacidades serán realmente demostrables. Evitar anunciar integraciones o automatizaciones no implementadas.
- Medir valor incremental respecto al status quo: capacidad preservada/recuperada, cirugías efectivamente realizadas y tiempo administrativo. No confundir simulación con eficacia clínica.
- No afirmar exclusividad local ni ausencia de una función porque no aparezca en fuentes públicas. Keirón y ENIAX PatricIA son el contraejemplo documentado.
- Pendiente: entrevistas con CMA privadas, demos de competidores, precios, costos de integración y validación de superioridad.

## 6. Comunicación al jurado

El benchmarking es material interno y de respaldo. No dedicar el pitch principal al Motor de Ejecutabilidad; mencionarlo si preguntan por antecedentes similares. Mostrar diferenciación mediante el flujo funcional y no mediante afirmaciones de exclusividad.

**Respuesta ante preguntas:** existen soluciones de preparación y optimización quirúrgica, un prototipo chileno centrado en cupos liberados, gestión prequirúrgica por WhatsApp (Keirón) y gestión de citas multicanal (ENIAX PatricIA). Nuestro enfoque arranca antes: audita la tabla quirúrgica en busca de riesgos operativos (Pre-flight), ejecuta llamadas telefónicas reales para confirmar y detectar impedimentos a tiempo, y coordina el reemplazo compatible aprobado cuando la prevención no basta. La mejora frente a otras soluciones es una hipótesis por validar.

**Regla narrativa:** no buscamos solamente rellenar pabellones vacíos; buscamos evitar que queden vacíos desde que se arma la tabla y recuperar capacidad compatible cuando igual se liberan.
