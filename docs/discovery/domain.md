# Domain Discovery

**Fecha:** 2026-12-05 · **Estado:** síntesis documental, pendiente de validación en terreno.

## 1. Alcance y tesis

El problema es la pérdida de capacidad quirúrgica por fallas de coordinación entre pacientes, requisitos y recursos. No buscamos resolver todas las listas de espera ni sustituir el software hospitalario.

Segmento acordado: establecimientos con alto volumen de cirugía electiva. Validación inicial en unidades de cirugía mayor ambulatoria (CMA); comercialización en clínicas privadas y posterior expansión a hospitales. El volumen y la frecuencia de incidencias recuperables deben justificar el piloto.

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

## 3. Restricciones operacionales

- **Programable:** preparado para entrar a tabla. **Programado:** asignado a una intervención. **Condicional:** suplente previsto. **Agregado:** caso incorporado por necesidad clínica con autorización de jefatura [1, 2].
- La preparación depende de protocolos institucionales y características individuales, no de un checklist clínico universal [1].
- En el modelo público, los condicionales tienen un máximo del 10% de la programación y exclusiones clínicas/sociales; los no intervenidos se priorizan la semana siguiente [1, 2]. No extrapolar automáticamente estas reglas al sector privado.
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

**Implicación propuesta:** partir con datos sintéticos e importación estructurada (p. ej. CSV), adaptadores por fuente y trazabilidad de origen/fecha. No sustituir sistemas existentes ni asumir que todos interoperan.

## 5. Incidencias y recuperación

En la red pública, enero–junio de 2026: **15.279 suspensiones / 231.263 cirugías mayores electivas programadas (6,61%)**. Apoyo logístico (37,31%), paciente (30,28%) y administración (20,53%) concentran el 88,12% de las causas clasificadas (15.263 registros preliminares). Hubo reclasificación en enero de 2026 [7, tablas 47–48]. No equivale a porcentaje evitable ni a tasa privada.

**Lógica operacional propuesta:**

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
- **Invariantes propuestos:** reglas deterministas de compatibilidad, prioridad institucional, revalidación antes de confirmar, prevención de asignaciones duplicadas y auditoría de acciones. Demo con datos ficticios.
- **Métricas:** separar suspensiones evitadas (paciente original operado) de cupos recuperados (otro paciente operado). Medir cirugías adicionales realizadas respecto de línea base, utilización y tiempo administrativo. Un cupo reasignado no acredita una cirugía realizada ni ahorro efectivo.

## 7. Pendientes para validación y alineación

- ¿Cómo se gestionan las cancelaciones y suplencias en una CMA privada? ¿Quién autoriza cada cambio?
- ¿Qué volumen, tasa de suspensión y recuperación manual tiene el establecimiento? ¿Cuántos casos son realmente abordables?
- ¿Dónde se registra cada dato, con qué actualización y qué acceso autorizado es posible?
- ¿Qué flujo mínimo demuestra valor sin depender de integraciones reales?

No hay entrevistas directas ni validación de eficacia. Las reglas de producto son propuestas para contrastar con Benja y mentores; no sustituyen protocolos institucionales. Benchmarking competitivo, Canvas consolidado y arquitectura quedan en sus respectivos documentos.

## Fuentes

1. [MINSAL — Orientaciones Técnicas para fortalecer el Proceso Quirúrgico (2023), §§6–8](https://www.minsal.cl/wp-content/uploads/2024/01/2023.10.25_OT-PROCESO-QUIRURGICOf61123.pdf).
2. [MINSAL — COMGES 2026, pp. 25–26](https://www.minsal.cl/wp-content/uploads/2026/03/Orientaciones-Tecnicas-COMGES-2026-Version-1.1-FINAL-Marzo-2026.pdf).
3. MINSAL — Lista de Espera Quirúrgica Interoperable: [flujo](https://interoperabilidad.minsal.cl/fhir/ig/quirurgico/0.1.2-ballot/workflow.html), [transacciones](https://interoperabilidad.minsal.cl/fhir/ig/quirurgico/0.1.2-ballot/spec-transactions.html).
4. [PUCV SChain-Lab — Programación de cirugías en Hospital Eduardo Pereira](https://www.lab-sscs.cl/proyectos/proyectos-i-d-con-la-industria/programaci%C3%B3n-de-cirug%C3%ADas-en-hospital).
5. [UC CHRISTUS — Acceso Dedicado](https://www.ucchristus.cl/informacion-al-paciente/acceso-dedicado).
6. [Clínica Santa María — Tu cirugía](https://www.clinicasantamaria.cl/informacion-general/tu-cirugia-en-clinica-santa-maria).
7. [MINSAL — Glosa 06, segundo trimestre 2026, pp. 71–72](https://www.minsal.cl/wp-content/uploads/2026/08/Glosa-06-LE-II-trimestre.pdf).
