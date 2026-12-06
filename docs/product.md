# Pabellón Lleno — Producto

**Estado:** propuesta por confirmar · 2026-12-05. Derivado de la especificación del sistema v2 ([origen inmutable](https://github.com/ba-hc/hackinfrafuturo/blob/36a6215deb087cfa4587a9e19131ac4252cbc2fb/docs/spec/especificacion_sistema.md)).

**Alcance:** [D] demo de hackatón · [P] piloto · [H] hoja de ruta. Son capacidades propuestas, no implementadas ni validadas. Ver [architecture.md](architecture.md) para implementación, estados, permisos y contratos; [domain.md](discovery/domain.md) para contexto AS-IS, restricciones e hipótesis.

**Diagramas:** el flujo E0–E11 corresponde a `docs/diagrams/surgical-coordination-workflow.svg` y la vista de componentes a `docs/diagrams/system-architecture.svg`; las copias definitivas ya están creadas y los originales se conservan en `docs/spec/flujo_definitivo.svg` y `docs/spec/arquitectura.svg`. `docs/diagrams/legacy-agent-workflow.svg` es histórico y no debe usarse como especificación. Ver el índice en [architecture.md](architecture.md#diagramas-de-referencia).

## 1. Producto y límites

Agentes de voz que confirman cirugías programadas, detectan impedimentos, derivan alertas a sus responsables y coordinan reemplazos preparados cuando existe un cupo en riesgo. El objetivo es preservar la programación y recuperar capacidad cuando la prevención no basta. El modelo público chileno es la referencia operacional; para CMA privada se deben validar horarios, roles y reglas locales. No se presupone una integración directa con sistemas hospitalarios durante el piloto.

**Decisión pendiente de segmento:** la especificación y el flujo E0–E11 se modelan sobre hospital público. El benchmark y el discovery proponen CMA privada como entrada comercial. No está resuelto; cambiar de segmento cambia ventanas, roles, prioridad y reglas locales. No presentar un segmento como si fuera el otro.

**Dependencias regulatorias:** H-010 (que el uso previsto no requiera registro de dispositivo médico) y H-011 (que ofrecer cupos en el orden oficial con aprobación humana sea aceptable) son hipótesis, no supuestos validados. Ver [domain.md](discovery/domain.md#7-hipótesis-operacionales-y-regulatorias-pendientes). RNF-20 es orientación general, no asesoría legal.

Supuestos pendientes: reuniones semanal y diaria (EV-021), tabla y lista de preparados importables, protocolo preoperatorio escrito y aprobado por anestesia, prioridad institucional expresable como regla y suficientes candidatos preparados (H-003).

**Fuera de alcance de la especificación original:** decidir tratamientos, síntomas o aptitud; egresar pacientes o cerrar garantías; cambiar la tabla sin aprobación; gestionar camas, esterilización o insumos; reducir suspensiones atribuibles al equipo quirúrgico o a prolongación de cirugías. El descubrimiento plantea coordinación de recursos como visión más amplia; su incorporación debe acordarse, no se asume implementada aquí.

## 2. Actores y autoridad

| Actor | Responsabilidad |
|---|---|
| Paciente / representante registrado | Confirma, posterga, comunica problemas; puede devolver llamada. |
| Tercero no autorizado | No recibe información ni modifica el caso. |
| Jefatura de pabellón | Aprueba tablas, reemplazos y suplentes; segunda firma en salto de orden. |
| Jefatura de especialidad | Propone casos y reemplazos; primera firma en salto de orden; propuestas tardías. |
| Enfermería prequirúrgica | Prepara tabla, resuelve alertas asignadas y realiza llamadas reservadas a personas. |
| Anestesia | Decide alertas clínicas y aprueba protocolo. |
| Supervisora de pabellón | Avisos de primera cirugía y respaldo manual ante caídas. |
| Gestión de lista de espera | Revisa respaldo y firma salidas. |
| Subdirección médica | Aprobación adicional por conflicto de interés (propuesta). |
| Administrador / auditor | Operación sin acceso a datos de pacientes / auditoría de solo lectura, según permisos. |
| Agente de voz | Conversa según guion, propone resultados y solicita acciones acotadas. |
| Orquestador / verificador | Código aplica reglas y estados; segundo modelo revisa llamadas posteriormente. |

Sistemas externos: telefonía, proveedor de voz, modelo de lenguaje, mensajería, sistema del hospital (tabla y lista) y Registro Civil (futuro).

Las decisiones clínicas, los actos que afectan derechos (rechazo, advertencia formal, salida de lista y garantías GES) y la aprobación de tablas y reemplazos corresponden a personas autorizadas. Saltar el orden exige motivo y firmas. El agente no decide aptitud, prioridad ni suspensión.

## 3. Workflow TO-BE

Horarios del modelo público de referencia, sujetos a política institucional. E3 y E7 representan reuniones simuladas en la demo. El flujo completo se representa en `docs/diagrams/surgical-coordination-workflow.svg` (origen: `docs/spec/flujo_definitivo.svg`); `docs/diagrams/legacy-agent-workflow.svg` es histórico y no rige.

| Etapa | Momento | Acción | Alcance |
|---|---|---|---|
| E0 | Continuo | Actualizar contactabilidad, estado vital, necesidad de cirugía y disponibilidad de aviso corto/tarde/sábado. | [H] |
| E1 | 30–60 días antes | Avisar preparación o evaluaciones pendientes o por vencer. | [H] |
| E2 | 8–12 días antes | Sondear disponibilidad, exámenes, medicamentos, acompañante y traslado; derivar pendientes con margen suficiente según protocolo. | [P] |
| E3 | Jueves | Jefatura aprueba tabla semanal, reserva (máx. 10% en referencia pública), protocolo y guiones. | [D] |
| E4 | Jueves/viernes | Comunicar fecha, lugar, hora e indicaciones autorizadas; pedir repetición de indicación clave y aceptación de reserva. Unir E5 si cirugía dentro de 72 h hábiles. | [D] |
| E5 | 24–72 h hábiles antes, previo a reunión diaria | Confirmar y clasificar respuesta; reintentar o derivar cuando corresponda. | [D] |
| E6 | Cupo en riesgo hasta reunión diaria | Ordenar candidatos elegibles y sondear disponibilidad condicionada, sin prometer cupo ni indicar ayuno. | [D] |
| E7 | Reunión diaria, 24–48 h antes | Revisar confirmados, intentos, alertas y candidatos; jefatura decide mantener o reemplazar y aprueba suplentes. | [D] |
| E8 | Después de reunión | Citar al aprobado; si no contesta, siguiente suplente aprobado. Ratificar tabla definitiva y llamar a quienes cambiaron o salieron. | [D] |
| E9 | Hasta cirugía | Ante caída tardía, usar suplentes aprobados y luego reserva; avisar jefatura. Si se agotan, proponer a jefatura de especialidad. | [P] |
| E10 | Víspera/mañana | Confirmar primera cirugía de cada pabellón; avisar atraso a supervisora antes de las 8. | [H] |
| E11 | Después | Registrar resultado real, contactar suspendido para reagendar, avisar a reserva no utilizada y priorizarla siguiente semana según política. | [P] |

```mermaid
flowchart TD
    E3[Tabla semanal aprobada] --> E4[Aviso e indicaciones] --> E5[Confirmación]
    E5 -->|Confirma| R[Reunión diaria]
    E5 -->|Posterga o sin contacto al corte| A[Cupo en riesgo]
    E5 -->|Alerta| P[Revisión humana]
    E5 -->|Rechazo| H[Derivación humana]
    E5 -->|Riesgo grave| U[Derivación urgente y aviso]
    P -->|Mantiene| R
    P -->|Suspende| A
    A --> M[Ordenar candidatos] --> S[Sondeo condicionado] --> R
    R -->|Reemplazo aprobado| Z[Citar reemplazo o suplente]
    R --> T[Ratificar tabla definitiva]
    Z --> F[Jornada quirúrgica]
    T --> F
    F --> K[Resultado real y reprogramación]
```

### 3.1 Resultados de contacto

| Resultado | Acción |
|---|---|
| Confirma | Confirmación por canal automático, con repetición de indicación clave; espera tabla diaria. |
| Posterga | Registra que no puede asistir y fechas alternativas; cuenta la postergación como informada por canal automático y abre cupo en riesgo. La advertencia formal desde la segunda postergación requiere persona. |
| Rechaza | Deriva con cita textual; no registra rechazo definitivo. |
| Sin contacto al corte | No confirmado con intentos; nunca inasistencia, no contactable ni egreso. Reunión decide mantener o reemplazar; GES requiere persona. |
| Alerta | Deriva al rol definido por protocolo, con cita textual; profesional decide mantener o suspender. |
| Riesgo grave | Derivación urgente y aviso inmediato según protocolo; no requiere aprobación. |

El corte es la hora límite previa a reunión diaria. El resultado solo queda firme tras llamada completa y coincidencia entre propuesta, extracción y validación. Llamadas incompletas o ambiguas se reintentan o derivan; barreras de idioma/audición o negativa a automatización/grabación se derivan a una persona. Un tercero no autorizado no recibe datos; se pide un horario para ubicar al paciente. Ante fallecimiento informado, detener llamadas y derivar a verificación humana; no registrar fallecimiento automáticamente.

### 3.2 Prioridad del original y reemplazos

- Antes de aprobar reemplazo, el original puede recuperar su hora confirmando o deshaciendo postergación; avisar a los sondeados sin afectar su lugar.
- Después de aprobar, el cupo corresponde al reemplazo; el original queda para reagendar con prioridad según política. No contestar no equivale a inasistencia ni postergación.
- Avisar al original reemplazado sin datos de salud, indicando que llame antes de presentarse, y continuar intentos hasta víspera. Si llega igualmente, decide jefatura y queda registro.
- El sondeo no reserva ni promete cupo. Solo se cita al candidato aprobado; no duplicar asignaciones ni compromisos activos.
- **Aclaración de alineación:** la especificación usa «liberar la hora» ante postergación. Se interpreta como apertura del flujo de riesgo/sondeo, no como reasignación definitiva sin aprobación. Confirmar con el equipo antes de implementar.

### 3.3 Configuración institucional

Versionar protocolo, guiones, prioridad, ventanas, reintentos, filtros de elegibilidad, motivos de descarte, roles decisores y conservación. Registrar versión y motivo de cada decisión. Las reglas públicas (reserva, GES, horarios, etc.) no se trasladan automáticamente a CMA privadas.

## 4. Requisitos funcionales

Se conservan los identificadores de la especificación v2; no se renumeraron. [D] indica alcance original de demo, no una priorización final acordada.

| ID | Requisito | Alcance |
|---|---|---|
| RF-01 | Importar tabla semanal y lista de preparados; validar formato y duplicados. | [D] |
| RF-02 | Versionar tablas semanal/diaria sin sobrescribir anteriores. | [D] |
| RF-03 | Registrar teléfonos y tipo, cuidador o representante autorizado, nombre social, canal y horario preferido, aviso corto, exclusiones de reserva, GES, funcionario o familiar y remedios que exigen suspensión. | [P] |
| RF-04 | Versionar protocolo, guiones, prioridad y mapa de alertas/roles; asociar versiones a llamada. | [D] |
| RF-05 | Programar llamadas por etapa según fecha de cirugía; unir E4/E5 si la cirugía cae dentro de 72 h hábiles. | [D] |
| RF-06 | Priorizar llamadas por riesgo operativo (primera del día, remedios de suspensión larga, garantía por vencer), sin alterar la prioridad quirúrgica. | [P] |
| RF-07 | Reintentar dentro de la ventana configurada, variando día, hora y teléfono según política y horario preferido. | [D] |
| RF-08 | Releer tabla vigente antes de marcar; evitar datos obsoletos. | [D] |
| RF-09 | Revisar estado vital registrado antes de marcar. | [P] |
| RF-10 | Atender devolución de llamada y aplicar prioridad original/reemplazo. | [P] |
| RF-11 | Aviso previo sin datos de salud con número oficial. | [P] |
| RF-12 | Identificar prestador, informar automatización/grabación y verificar dos datos no financieros. | [D] |
| RF-13 | Distinguir paciente, representante y tercero; aplicar reglas de contacto. | [D] |
| RF-14 | Leer solo protocolo vigente y pedir repetición de indicación clave. | [D] |
| RF-15 | Clasificar uno de seis resultados con cita textual; llamada completa y coincidencia para confirmar. | [D] |
| RF-16 | Derivar preguntas clínicas fuera de protocolo y crear alerta. | [D] |
| RF-17 | Usar nombre social registrado. | [P] |
| RF-18 | Derivar barreras de comunicación o solicitud de atención humana. | [D] |
| RF-19 | Marcar cupo en riesgo por postergación, suspensión o no confirmación al corte. | [D] |
| RF-20 | Ordenar candidatos conforme a política, con motivos de descarte. | [D] |
| RF-21 | Filtrar igual por igual: especialidad/bloque, duración, sin cama/insumo especial, preparación vigente y margen para cumplir la suspensión de remedios. | [D] |
| RF-22 | Sondear en orden; registrar disponibilidad condicionada. | [D] |
| RF-23 | Evitar dos pacientes por cupo y dos compromisos activos por paciente. | [D] |
| RF-24 | Mostrar candidatos dispuestos en reunión; registrar reemplazo/suplentes aprobados y cada rechazo con motivo de la lista cerrada configurada. | [D] |
| RF-25 | Citar aprobado; vencido plazo sin contacto, citar siguiente suplente aprobado. | [D] |
| RF-26 | Comparar la tabla diaria con la anterior; llamar a quienes cambiaron y ratificar al resto. | [D] |
| RF-27 | Resolver reaparición del original; avisar al original reemplazado, sin datos de salud, que llame antes de presentarse. | [D] |
| RF-28 | Caída tardía: usar suplentes/reserva aprobados, avisar jefatura y escalar si se agotan. | [P] |
| RF-29 | Sugerir reemplazar cirugía con cama bloqueada por CMA compatible. | [H] |
| RF-30 | Bandeja de alertas por rol según tipo y protocolo vigente, con cita y audio; solo el rol decisor la cierra con mantener/suspender. | [D] |
| RF-31 | Bandeja de llamadas humanas: rechazo, postergación reiterada, GES sin contacto, fallecimiento informado. | [P] |
| RF-32 | Escalar alertas vencidas. | [P] |
| RF-33 | Informe diario de confirmados, no confirmados, intentos, alertas y candidatos. | [D] |
| RF-34 | Copia diaria de próximas 48 h con estados para supervisora, disponible si cae la plataforma. | [P] |
| RF-35 | Borrador de ficha de suspensión. | [H] |
| RF-36 | Registrar cada acción en eventos append-only. | [D] |
| RF-37 | Vincular audio, transcripción y evento con huella verificable. | [P] |
| RF-38 | Paquete de respaldo para salida de lista según causal, para firma de gestión de lista de espera. | [P] |
| RF-39 | Paquete para salto de orden: orden vigente, descartes, conflicto y firmas. | [P] |
| RF-40 | Cuentas personales por rol según la matriz de permisos; registro de quién vio o escuchó qué. | [P] |
| RF-41 | Alarmas: prioritario sin fecha sobre umbral, plazo clínico por vencer, muchas salidas en pocos días, saltos de orden repetidos y rechazos repetidos de la misma persona. | [P] |
| RF-42 | Línea de tiempo por paciente y cupo. | [D] |
| RF-43 | Verificación posterior de transcripción, registro y guion; marcar discrepancias y consejos no autorizados. | [P] |
| RF-44 | Medir horas reales de pabellón operadas por reemplazos efectivos, con horas de ingreso y salida de quirófano. | [P] |
| RF-45 | Embudo de contacto, detección ≥24 h, liberación, relleno, operación y vacío. | [D] simulado |
| RF-46 | Indicadores de resguardo: tasa global de suspensión, reserva no operada priorizada y salidas ejecutadas sin persona (debe ser cero). | [P] |

## 5. Historias y aceptación

| ID | Usuario | Criterio de aceptación |
|---|---|---|
| HU-01 | Paciente | Identidad verificada; recibe fecha, hora, lugar e indicación, la repite y confirma. |
| HU-02 | Paciente que posterga | Registra indisponibilidad y fechas alternativas; abre cupo en riesgo (ver §3.2); comprobante sin datos de salud (mensajería en piloto). |
| HU-03 | Paciente | Conoce prestador, automatización y grabación; sin claves; puede llamar al número oficial. |
| HU-04 | Paciente no contactado | Recupera su hora antes de aprobación del reemplazo; después se reagenda según prioridad, sin penalización por inasistencia. |
| HU-05 | Paciente confirmado | Recibe ratificación de tabla diaria y llamada si cambia. |
| HU-06 | Candidato | Sondeo explícitamente condicionado, sin ayuno ni promesa; citación solo después de aprobación. |
| HU-07 | Reserva | Aviso si no se utiliza; prioridad según política siguiente semana. |
| HU-08 | Familiar | Fallecimiento informado detiene llamadas y abre revisión humana. |
| HU-09 | Enfermería | Bandeja de su rol, evidencia textual/audio, decisión autorizada y registrada. |
| HU-10 | Anestesia | Alerta anticipada según plazo del protocolo; identifica contacto tardío. |
| HU-11 | Jefatura de pabellón | Informe con candidatos ordenados, descartes y disponibilidad; aprueba suplentes y registra rechazos. |
| HU-12 | Jefatura de especialidad | Salto de orden exige propuesta, motivo y firma de pabellón. |
| HU-13 | Gestión de lista | No firma salida sin respaldo requerido. |
| HU-14 | Auditor | Reconstruye orden, descartes, aprobador y momento. |
| HU-15 | Administración técnica | Opera colas y métricas sin acceder a audios/transcripciones. |
| HU-16 | Supervisora | Recibe respaldo manual de 48 h ante caída. |

## 6. Validación y medición

### 6.1 Criterios de aceptación técnica del MVP (demo [D])

Estos criterios vienen de `discovery/experimentos.csv`. Los umbrales se fijaron antes de ejecutar y no son resultados obtenidos. El MVP técnico es la demo [D]; su recorte final de RF todavía no está acordado. Las hipótesis son H-007 (el agente completa el protocolo con una persona real y deja los campos estructurados) y H-008 (reintentos, doble aprobación o aceptación simultánea no duplican llamadas ni asignan el mismo cupo a dos personas).

| Exp | Hipótesis | Método y condiciones | Métrica | Umbral | Si no se cumple | Estado |
|---|---|---|---|---|---|---|
| EXP-004 | H-007 | 5 llamadas de prueba a integrantes del equipo, con paciente sintético y el guion del protocolo. Probar con ruido de sala; sin datos reales de pacientes. | Llamadas que terminan con identidad, asistencia, ayuno, medicamentos y exámenes bien registrados. | 4 de 5 en la primera hora de construcción. | Pasar a voz en navegador o WhatsApp. | Pendiente. No ejecutado. |
| EXP-005 | H-008 | Flujo completo con datos sintéticos: llamada, alerta, aprobación, reemplazo, tabla actualizada y registro de eventos. | Corridas completas sin error y casos de reintento, doble aprobación y aceptación simultánea sin duplicar. | 5 corridas seguidas sin error y 3 de 3 casos contra el backend. | No cambiar la expectativa para que pase; declarar como simulación lo que dependa de sistemas del hospital. | Pendiente. No ejecutado. |

La «primera hora de construcción» de EXP-004 es una ventana de ejecución, no una meta de calidad en producción. El umbral de EXP-005 se verifica contra el backend; no convierte la simulación de sistemas del hospital en integración real.

### 6.2 Validación de campo

EXP-001, EXP-002, EXP-003 y EXP-006 se detallan en [domain.md](discovery/domain.md#81-entrevistas-exp-001-exp-002-exp-003-y-exp-006), con población, umbrales y consecuencias. No se cambia el umbral después de ver las respuestas. Lo desfavorable también se registra.

Pendientes de validación en terreno: existencia y horario de reunión semanal/diaria y UPPQ; frecuencia de cupos vacíos (H-002); reserva y candidatos listos con 48 h (H-003); aceptación de sondeo y aprobación anticipada; prioridad vigente y autoridad; anticipación de la lista semanal; responsable de cada alerta; dotación y capacidad actual de llamadas.

### 6.3 Medición

Demo con datos sintéticos, reuniones simuladas y voz real en navegador; sin mensajería ni integración hospitalaria real. Distinguir suspensión evitada de cupo recuperado; un reemplazo programado no equivale a cirugía realizada ni impacto incremental. Medir resultados reales y tiempo administrativo en piloto. Ver [domain.md](discovery/domain.md) y [benchmark.md](discovery/benchmark.md).

### 6.4 Decisiones pendientes

- **Segmento de entrada:** CMA privada u hospital público. La especificación modela el hospital público; el benchmark propone CMA privada. No está resuelto.
- **Recorte del MVP:** qué RF [D] entran en la demo y cuáles se postergan. La marca [D] no es una priorización final.
- **Semántica de «liberar la hora»:** confirmar si la postergación abre solo el flujo de riesgo o si permite reasignación antes de la reunión. Ver §3.2.
- **Reglas locales:** protocolo, prioridad, roles decisores y ventanas de cada establecimiento. No extrapolar el modelo público a CMA privada.
- **Sponsor:** quién autoriza la prueba (H-005) y qué rol firma en el sector privado.
- **Revisión legal:** H-010 y H-011 siguen sin validación jurídica.
- **Stack, proveedor de voz/modelo y contratos:** ver [architecture.md](architecture.md#10-despliegue-y-alcance-técnico).

**Referencias internas:** [evidencias EV](discovery/evidencias.csv) · [hipótesis H](discovery/domain.md#7-hipótesis-operacionales-y-regulatorias-pendientes) · [experimentos EXP](discovery/experimentos.csv) · [guía de entrevista original](https://github.com/ba-hc/hackinfrafuturo/blob/36a6215deb087cfa4587a9e19131ac4252cbc2fb/docs/spec/documentos/guia_entrevista.md) · [especificación v2](https://github.com/ba-hc/hackinfrafuturo/blob/36a6215deb087cfa4587a9e19131ac4252cbc2fb/docs/spec/especificacion_sistema.md). La guía y la especificación quedan fijadas al commit de origen para sobrevivir al retiro de `spec/`.
