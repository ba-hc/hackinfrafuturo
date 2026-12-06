# Domain Discovery

**Fecha:** 2026-12-05 · **Estado:** síntesis documental; hipótesis y validación en terreno pendientes.

> **Resumen rápido:** Este documento recoge el contexto real de los pabellones en Chile (cómo operan hoy, qué falla en una tabla quirúrgica real y qué hipótesis faltan por validar en terreno). Si vienes a construir o ejecutar el MVP, ve directo a la **[Carpeta Maestro de Ejecución](../master/README.md)**.

## 1. Alcance y tesis

El problema es la pérdida de capacidad quirúrgica por fallas de coordinación entre pacientes, requisitos y recursos. No buscamos resolver todas las listas de espera ni sustituir el software hospitalario.

El modelo AS-IS y la especificación se basan en el hospital público chileno, pero el equipo cerró la tensión de segmento con una estrategia por etapas: **Núcleo Común → Piloto CMA Privada → Escala Hospital Público**. El piloto inicial en CMA privada valida la operación real del contacto por voz, la prevención prequirúrgica y el control de insumos/prestaciones con menor fricción de integración y decisión, sin extrapolar automáticamente las reglas de lista única pública ni el límite de condicionales. Ver [product.md](../product.md#1-producto-y-límites). El volumen y la frecuencia de incidencias recuperables deben justificar el piloto.

## 2. Workflow actual (AS-IS)

Modelo de referencia público chileno [1, 2, 3]; no presupone que todas las instituciones privadas lo reproduzcan.

```mermaid
flowchart TD
    A[Indicación quirúrgica y priorización] --> B[Entrevista y preparación prequirúrgica]
    B --> C[Paciente programable]
    C --> D[Tabla semanal y recursos]
    D --> E[Revisión diaria y confirmación]
    E --> F{Incidencia?}
    F -->|No| G[Ingreso e intervención]
    F -->|Sí| H[Gestión por equipo responsable]
    H -->|Resuelta| E
    H -->|Cambio autorizado| I[Reprogramación o suplencia]
    I --> E
    G --> J[Recuperación y alta]
```

| Etapa | Responsable principal | Resultado |
|---|---|---|
| Indicación | Especialista | Caso y prioridad clínica |
| Preparación | Unidad de Paciente Prequirúrgico (UPPQ) | Paciente preparado según protocolo local |
| Tabla semanal | Jefatura de pabellón | Programación y asignación de recursos |
| Tabla diaria | Jefatura y coordinación de pabellón, UPPQ | Programación definitiva; revisión idealmente 24–48 h antes |
| Ejecución | Equipo quirúrgico | Intervención o suspensión registrada |

La UPPQ coordina requisitos, contactos y propuestas de sustitución con las jefaturas. Anestesia y tratantes validan las condiciones clínicas; esterilización, abastecimiento y recuperación confirman recursos de su competencia. En CMA, admisión, cirugía, recuperación y alta ocurren en menos de 24 h [2].

El flujo MVP `[D0]` se representa en [mvp-workflow.svg](../diagrams/mvp-workflow.svg) y el flujo TO-BE completo E0–E11 en [surgical-coordination-workflow.svg](../diagrams/surgical-coordination-workflow.svg) (ver el índice de [architecture.md](../architecture.md#diagramas-de-referencia)). El diagrama AS-IS de esta sección es independiente.

## 3. Restricciones operacionales

- **Programable:** preparado para entrar a tabla. **Programado:** asignado a una intervención. **Condicional:** suplente previsto. **Agregado:** caso incorporado por necesidad clínica con autorización de jefatura [1, 2].
- La preparación depende de protocolos institucionales y características individuales, no de un checklist clínico universal [1].
- En el modelo público, los condicionales tienen un máximo del 10% de la programación y exclusiones clínicas/sociales; los no intervenidos se priorizan la semana siguiente [1, 2]. La norma define la figura (EV-022), pero no prueba que existan pacientes listos ni que se puedan identificar con los datos disponibles: eso es H-003 y se prueba con EXP-003. No extrapolar automáticamente estas reglas al sector privado.
- Una cirugía requiere coincidencia temporal de paciente, quirófano, equipo, anestesia, instrumental, insumos y capacidad de recuperación. En cirugía hospitalizada se agrega la cama de salida. Considerar preparación y recambio, no solo duración de intervención.
- En clínicas privadas también pueden intervenir presupuesto aceptado, cobertura, documentación y preadmisión [5, 6].

## 4. Sistemas e información actuales

| Fuente de información | Datos relevantes para el producto |
|---|---|
| Ficha clínica / registro prequirúrgico | Caso, procedimiento, requisitos y validaciones autorizadas |
| Agenda / tabla quirúrgica | Bloques, asignaciones, horarios, cambios y prioridades |
| Registros de unidades de apoyo | Disponibilidad de equipos, instrumental, insumos y recuperación |
| Contacto telefónico / canales digitales | Disponibilidad, incidencias declaradas y confirmaciones |
| Registros administrativos | Admisión, presupuesto y cobertura cuando corresponda |

El proyecto PUCV–Hospital Eduardo Pereira documenta digitalización limitada, datos poco estandarizados y coordinación deficiente; desarrolló una solución Google Sheets/Apps Script con alertas de vigencia y seguimiento, además de una heurística de programación. Otro trabajo aborda restricciones de recursos e instrumental [4]. Es evidencia de un establecimiento, no un diagnóstico universal.

La guía MINSAL de interoperabilidad quirúrgica No GES (FHIR 4.0.1, borrador v0.1.2-ballot) modela eventos de indicación, entrevista, agendamiento, cirugía y cierre. Usa `ServiceRequest` con `IdQuirurgica` como referencia transversal; `Appointment`, `Encounter` y `Procedure` representan otros hitos [3]. Sirve de referencia semántica, no acredita acceso a APIs hospitalarias.

**Análisis estructural de tabla real anonimizada (`EV-036`, [tabla_quirurgica_demo.json](../data/tabla_quirurgica_demo.json)):** sobre una tabla diaria de 6 quirófanos y 21 cirugías emitida a las `12:08`, se observó que las fallas críticas de coordinación ya vienen codificadas antes de llamar al paciente: 13/21 casos `HOSPITALIZADO` (3 sin `SALA-CAMA` asignada), 8/21 `L.E.Q.` (4 `CMA`, 4 `CMH`), 13/21 con requerimientos de implantes externos, 14/21 con fluoroscopía, 1 lateralidad cruzada, 3 alergias/RAM en texto libre dentro del diagnóstico, 1 aislamiento en primer turno, 1 paciente menor de 18 años (16 años, requiere representante), cambio de anestesista a las `12:00` y 1 cirugía marcada `Fuera de tabla`.

**Implicación propuesta:** partir con datos sintéticos basados en esta estructura real, Constructor de Tabla + Pre-flight Linter (`RF-01b`) e importación estructurada (CSV/JSON), adaptadores por fuente y trazabilidad de origen/fecha. No sustituir sistemas existentes ni asumir que todos interoperan.

## 5. Incidencias y recuperación

En la red pública, enero–junio de 2026: **15.279 suspensiones / 231.263 cirugías mayores electivas programadas (6,61%)**. Apoyo logístico (37,31%), paciente (30,28%) y administración (20,53%) concentran el 88,12% de las causas clasificadas (15.263 registros preliminares). Hubo reclasificación en enero de 2026 [7, tablas 47–48]. No equivale a porcentaje evitable ni a tasa privada.

El Minsal no publica el desglose numérico dentro de «administrativas». H-006 sigue abierta: no se sabe qué parte de esas causas puede tocar un contacto anticipado con el paciente. EV-004 describe una mejora en la reprogramación del suspendido, no en el relleno del cupo.

**Lógica operacional propuesta:**

0. **Auditoría Pre-flight de la tabla (`EV-036`):** antes de disparar contactos, detectar faltantes e inconsistencias operativas (como `SALA-CAMA` vacía en hospitalizados, alergias/RAM en texto libre, lateralidad cruzada, aislamiento, fluoroscopía, implantes externos y ruteo diferenciado `HOSPITALIZADO` vs `L.E.Q.`).
1. Detectar incidencia, fuente, responsable y plazo.
2. Intentar conservar la cirugía original mediante coordinación autorizada y verificar resolución.
3. Si persiste, escalar para decisión humana; no suspender automáticamente.
4. Si se libera capacidad, verificar disponibilidad real y buscar suplentes habilitados según prioridad y política institucional.
5. Verificar compatibilidad de recursos, tiempo total, preparación, disponibilidad y aceptación del candidato. Si falta información, no confirmar.
6. Obtener aprobación autorizada, actualizar la tabla y comunicar cambios. Mantener seguimiento del caso original.

Un cupo libre no implica capacidad recuperable. Ausencia de personal, instrumental o recuperación puede impedir cualquier reemplazo. No localizar al paciente tampoco equivale a rechazo ni autoriza eliminarlo de la lista.

## 6. Implicaciones para producto y agentes

- **Núcleo candidato:** coordinación continua entre tabla semanal y diaria; anticipar, resolver y recuperar capacidad. No construir una agenda integral ni optimizar toda la lista de espera.
- **Entidades conceptuales:** paciente, caso, procedimiento, cupo, asignación, requisito/evidencia, protocolo, recurso, incidencia, contacto y aprobación. Caso, paciente y cupo son independientes.
- **Estados:** diferenciar declarado por paciente, documentado y validado; distinguir desconocido, pendiente y confirmado. Una afirmación verbal no concede aptitud clínica.
- **Autoridad:** agentes recopilan, consultan, comunican y coordinan tareas autorizadas; profesionales determinan aptitud, tratamientos, prioridades, suspensiones y reemplazos. Las instrucciones clínicas solo reproducen indicaciones autorizadas; ante dudas, escalar.
- **Anticipación con acción:** H-004 no está validada. EV-007 muestra que un checklist telefónico aislado no redujo suspensiones; EV-008 muestra reducción de suspensiones por causa del paciente cuando una unidad con personas actúa, sin cambio en la tasa global. Avisar antes solo sirve si existe capacidad para corregir y alguien decide.
- **Invariantes propuestos:** reglas deterministas de compatibilidad, prioridad institucional, revalidación antes de confirmar, prevención de asignaciones duplicadas y auditoría de acciones. Demo con datos ficticios.
- **Métricas:** separar suspensiones evitadas (paciente original operado) de cupos recuperados (otro paciente operado). Medir cirugías adicionales realizadas respecto de línea base, utilización y tiempo administrativo. Un cupo reasignado no acredita una cirugía realizada ni ahorro efectivo.

## 7. Hipótesis operacionales y regulatorias pendientes

Síntesis de `hipotesis.csv`. Ninguna está validada. H-007 y H-008 se convierten en criterios de aceptación técnica en [product.md](../product.md#61-criterios-de-aceptación-técnica-del-mvp-demo-d); H-009 se sintetiza en [benchmark.md](benchmark.md#41-hipótesis-competitiva-pendiente); H-005 tiene una dimensión estratégica que se retoma en el Lean Canvas v1.0. No presentar estas hipótesis como hallazgos.

| ID | Hipótesis | Evidencia actual | Se refuta si | Próximo paso |
|---|---|---|---|---|
| H-001 | En el último mes, al menos una suspensión de cirugía electiva en pabellón público fue por una causa que se podía saber 72 h antes (no se presenta, ayuno, anticoagulante, examen vencido, falta de cama). | Secundaria: EV-001, EV-002, EV-003, EV-006. Cero conversaciones. | Menos de 2 de 3 personas de pabellón relatan un caso concreto del último mes, o los casos son del equipo quirúrgico o de la tabla y no se podían anticipar. | EXP-001. |
| H-002 | Cuando un cupo se cae con menos de 72 h, la mayoría de las veces queda vacío. | Ninguna; el documento de respaldo lo marcaba como «no sabemos». EV-004 habla de reprogramar al suspendido, no de rellenar el cupo. | 2 o más de 3 personas dicen que casi siempre lo rellenan (lista de llamado rápido, pacientes hospitalizados, adelantar la tabla). | EXP-002. |
| H-003 | Existe un grupo de pacientes «listos» (exámenes y evaluación preanestésica vigentes) que puede aceptar una cirugía con 24 a 48 h de aviso. | Ninguna; supuesto de diseño. EV-022 define condicionales, pero no prueba disponibilidad ni identificabilidad. | Dicen que nadie entra a tabla sin repetir el preoperatorio, o que el grupo no existe o no se puede identificar con los datos disponibles. | EXP-003. |
| H-004 | Saber el problema 72 h antes permite corregirlo (reagendar examen, conseguir cama, reemplazar al paciente), no solo enterarse antes. | Mixta: EV-007 en contra (checklist aislado sin efecto), EV-008 a favor (unidad prequirúrgica con personas que actúan; bajó la causa del paciente, no la tasa global). | Las personas de pabellón dicen que aun sabiéndolo 72 h antes no podrían corregirlo (sin horas de laboratorio, sin camas, sin quien decida). | Sin experimento asignado; contrastar en entrevistas. |
| H-005 | La coordinación recae hoy en gestión de casos o enfermería de pabellón; la jefatura de pabellón o la subdirección médica puede autorizar una prueba. | Ninguna; rol autorizador sin verificar. | Ninguna conversación nombra un rol concreto con autoridad para autorizar una prueba, o derivan a Servicio de Salud, Minsal o informática. | EXP-006. Dimensión comercial/estratégica al Lean Canvas v1.0. |
| H-006 | En un hospital concreto, las suspensiones que un contacto anticipado puede tocar (no se presenta, ayuno, atraso, rechazo, anticoagulante, estudios incompletos) son al menos un tercio del total. | Secundaria: EV-002, EV-003, EV-005, EV-035 y EV-036. El Minsal no publica el desglose dentro de «administrativas». | En el registro del hospital (REM A21) o en el relato de 3 personas, esas causas suman menos de 20% y dominan las del equipo quirúrgico y las camas. | Sin experimento asignado; revisar REM A21. |
| H-010 | El uso previsto (preguntar y transmitir el protocolo escrito del hospital, sin decidir) puede operar sin registro de dispositivo médico, con los datos de salud bajo responsabilidad del prestador, verificando la identidad antes de hablar de la cirugía. | Orientación de la skill (EV-018); sin revisión legal. | Un abogado de salud o el hospital indica que requiere registro, autorización o un consentimiento que no se puede obtener por teléfono. | Revisión jurídica pendiente. |
| H-011 | Ofrecer un cupo caído a pacientes compatibles en el orden oficial de prioridad, con aprobación humana y registro, es aceptable para quien gestiona la lista de espera y no se considera saltarse la fila. | Ninguna. El antecedente de Contraloría en Ovalle (EV-029) es contexto de riesgo, no evidencia de aceptabilidad. | Quien gestiona la lista dice que la norma no permite llamar por compatibilidad si hay personas con más prioridad. | Validar con gestión de lista; depende de H-003. |

**Contexto regulatorio:** la orientación de contactabilidad del Minsal admite el llamado automatizado con guion, trazabilidad y resguardo de grabaciones (EV-023), pero no lo habilita para egreso, excepción o cierre de garantía GES (EV-026). El agente puede confirmar o liberar una hora; no puede sacar a alguien de la lista. H-010 y H-011 siguen necesitando revisión legal.

## 8. Validación en terreno

### 8.1 Entrevistas EXP-001, EXP-002, EXP-003 y EXP-006

Población: 3 a 5 personas que trabajaron con la tabla quirúrgica de un hospital público en el último mes (enfermería de pabellón, gestión de casos o lista de espera, anestesia, cirugía, jefatura). Una clínica privada sirve de contraste y se registra aparte. No cuentan personas sin contacto con pabellón ni otros participantes del evento. Duración: 15 a 20 minutos. Ventana original: 2026-12-05 y 2026-12-06, antes de las 10:00 del domingo.

| Exp | Hipótesis | Qué cuenta | Umbral | Si no se cumple |
|---|---|---|---|---|
| EXP-001 | H-001 | Relata una suspensión concreta del último mes por una causa que se podía saber 72 h antes. | Al menos 2 de 3, 3 de 4 o 3 de 5. | El problema en terreno es otro (equipo quirúrgico, tabla): se replantea el foco. |
| EXP-002 | H-002 | Dice que el último cupo caído quedó vacío. | Al menos 2 de 3, 3 de 4 o 3 de 5. | Se revisa el alcance de la función de reemplazo. |
| EXP-003 | H-003 | Confirma que hay pacientes con preoperatorio vigente a quienes se podría llamar con 24 a 48 h de aviso. | Al menos 2 de 3, 3 de 4 o 3 de 5. | El reemplazo se presenta como hipótesis, no como promesa. |
| EXP-006 | H-005 | Nombra un rol concreto que autorizó la última herramienta o cambio de proceso en su pabellón. | Al menos 1 de las personas entrevistadas. | No hay a quién pedirle la prueba: primero hay que encontrar al sponsor. |

No se cambia el umbral después de ver las respuestas. Lo desfavorable también se registra. No cuentan las opiniones sobre la idea ni las personas fuera de pabellón; sin nombres ni datos de pacientes.

### 8.2 Preguntas de entrevista pendientes

Estas preguntas vienen de la guía original y se conservan aquí; no repiten las de §9. Las de frecuencia y decisión piden un caso concreto del último mes. Sirven para las entrevistas de EXP-001, EXP-002, EXP-003 y EXP-006.

- **Tabla y roles:** ¿cómo se arma y se confirma la tabla de una semana normal? ¿Dónde vive: sistema, planilla o pizarra? ¿Quién participa? ¿Cuántos días antes quedó publicada la tabla de esta semana?
- **Última suspensión:** ¿qué pasó, paso a paso, en la última cirugía suspendida? ¿Cuándo se supo? ¿Había algún registro o aviso anterior? ¿Dónde estaba?
- **El cupo:** ¿qué pasó con ese cupo? ¿Entró otra persona? ¿Quién la eligió y cómo?
- **El reemplazo:** la última vez que sí se rellenó un cupo, ¿de dónde salió el paciente y qué tenía listo (exámenes, evaluación de anestesia)? ¿Tienen lista de reserva o de llamado rápido? ¿Quién la arma y cómo eligen hoy a quién llamar?
- **Contacto actual:** ¿quién llama a los pacientes antes de operar, cuántos días antes y qué les pregunta? ¿Cuánto tiempo le tomó la semana pasada?
- **Frecuencia:** la semana pasada, ¿cuántas cirugías se cayeron en el pabellón y por qué?
- **Reprogramación:** a la persona de la última suspensión, ¿cuándo se la reprogramó?
- **Intentos previos:** ¿han probado recordatorios, WhatsApp, call center o unidad prequirúrgica? ¿Qué pasó?
- **Decisión:** la última vez que cambió una herramienta o un proceso en pabellón, ¿qué rol lo aprobó?
- **Cierre:** ¿con quién más debería hablar? ¿Podría mostrar la tabla de una semana con los datos tapados?
- **Sobre la tabla real anonimizada (`EV-036`):**
  1. ¿Qué significan operativamente las marcas rojas y la letra `C` anotadas en la tabla impresa?
  2. En Q06, ¿qué originó que una cirugía quedara marcada como `Fuera de tabla` y quién la autoriza o reincorpora?
  3. Cuando la tabla se emite a las `12:08`, ¿de dónde obtienen y validan los teléfonos para los pacientes `L.E.Q.` (`CMA`/`CMH`)?
  4. Ante una caída de último minuto, ¿en qué casos reemplazan con un paciente hospitalizado versus citar a un paciente desde su domicilio?

Antes del cierre, evitar «¿usarías…?», «¿te serviría…?» y «¿confiarías en un asistente que…?». Si se hacen, van después del cierre y se registran como opinión, no como evidencia.

### 8.3 Registro y límites

- Una fila por persona; consentimiento explícito; sin nombre, teléfono, RUT, nombre del hospital ni datos de pacientes.
- Hechos con número y denominador («3 de 12 la semana pasada»), no impresiones. Citas de 15 palabras o menos.
- Registrar contradicciones entre personas o entre lo que dicen y las cifras del Minsal.
- `evidencias.csv` es el registro de respaldo independiente; cada hallazgo se vincula a su EV y a la hipótesis correspondiente.
- El resultado de cada experimento se actualiza en `experimentos.csv`, junto a `evidencias.csv`; no se reescribe el umbral.

## 9. Decisiones y preguntas abiertas

- **Segmento de entrada (resuelto):** estrategia **Núcleo Común → Piloto CMA Privada → Escala Hospital Público**. El piloto en CMA privada valida voz saliente real, prevención prequirúrgica y control de insumos/prestaciones sin extrapolar reglas de lista única pública ni esperar integraciones hospitalarias complejas.
- ¿Cómo se gestionan las cancelaciones y suplencias en una CMA privada? ¿Quién autoriza cada cambio?
- ¿Qué volumen, tasa de suspensión y recuperación manual tiene el establecimiento? ¿Cuántos casos son realmente abordables?
- ¿Dónde se registra cada dato, con qué actualización y qué acceso autorizado es posible?
- ¿Qué flujo mínimo demuestra valor sin depender de integraciones reales?
- ¿Quién es el sponsor que puede autorizar una prueba (H-005)? ¿Qué rol firma en el sector privado?
- ¿H-010 y H-011 resisten una revisión legal y una conversación con gestión de lista de espera?
- ¿Qué hipótesis se elevan al Lean Canvas v1.0? El Canvas no se consolida en este documento.

No hay entrevistas directas ni validación de eficacia. Las reglas de producto son propuestas para contrastar con Benja y mentores; no sustituyen protocolos institucionales. Benchmarking competitivo, Canvas y arquitectura quedan en sus respectivos documentos.

## Fuentes

1. [MINSAL — Orientaciones Técnicas para fortalecer el Proceso Quirúrgico (2023), §§6–8](https://www.minsal.cl/wp-content/uploads/2024/01/2023.10.25_OT-PROCESO-QUIRURGICOf61123.pdf).
2. [MINSAL — COMGES 2026, pp. 25–26](https://www.minsal.cl/wp-content/uploads/2026/03/Orientaciones-Tecnicas-COMGES-2026-Version-1.1-FINAL-Marzo-2026.pdf).
3. MINSAL — Lista de Espera Quirúrgica Interoperable: [flujo](https://interoperabilidad.minsal.cl/fhir/ig/quirurgico/0.1.2-ballot/workflow.html), [transacciones](https://interoperabilidad.minsal.cl/fhir/ig/quirurgico/0.1.2-ballot/spec-transactions.html).
4. [PUCV SChain-Lab — Programación de cirugías en Hospital Eduardo Pereira](https://www.lab-sscs.cl/proyectos/proyectos-i-d-con-la-industria/programaci%C3%B3n-de-cirug%C3%ADas-en-hospital).
5. [UC CHRISTUS — Acceso Dedicado](https://www.ucchristus.cl/informacion-al-paciente/acceso-dedicado).
6. [Clínica Santa María — Tu cirugía](https://www.clinicasantamaria.cl/informacion-general/tu-cirugia-en-clinica-santa-maria).
7. [MINSAL — Glosa 06, segundo trimestre 2026, pp. 71–72](https://www.minsal.cl/wp-content/uploads/2026/08/Glosa-06-LE-II-trimestre.pdf).
8. [MINSAL — Orientación Técnica para la gestión de la contactabilidad (Res. Ex. 437)](https://www.minsal.cl/wp-content/uploads/2026/01/OT-CONTACTABILIDAD-USUARIOS-EN-ESTABLECIMIENTOS-DE-SALUD.pdf).
9. [Contraloría — Listas de espera, funcionarios o sus familiares (2024)](https://contraloria.cl/web/cgr/-/listas-de-espera-funcionarios-o-sus-familiares).

## Trazabilidad

| Prefijo | Dónde se consulta |
|---|---|
| EV- | `evidencias.csv`, registro de respaldo independiente. Las citas de este documento, benchmark, product y architecture remiten a ese archivo. |
| H- | §7 de este documento; H-009 en benchmark §4.1; H-007 y H-008 en product §6.1. |
| EXP- | EXP-001, EXP-002, EXP-003 y EXP-006 en §8; EXP-004 y EXP-005 en product §6.1. |
| RF-, RNF-, HU- | [product.md](../product.md) §4–5 y [architecture.md](../architecture.md) §9. Los identificadores se conservan de la especificación v2. |
| Diagramas | [architecture.md](../architecture.md#diagramas-de-referencia). |
