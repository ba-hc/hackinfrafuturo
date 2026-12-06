# Pabellón Lleno — Producto

> **En 30 segundos**
> **¿Qué es?** Una plataforma clínica para que los pabellones quirúrgicos no pierdan horas por errores de tabla o pacientes que no llegan.
> **¿Cómo opera en 4 pasos simples?**
> 1. **Armar y revisar la tabla:** enfermería carga o edita la tabla quirúrgica y el *Pre-flight Linter* bloquea errores graves antes de publicar (como lateralidad cruzada o falta de cama).
> 2. **Separar según origen:** los pacientes `HOSPITALIZADO` van a un checklist interno (cero llamadas) y los `L.E.Q.` en domicilio pasan a la cola telefónica.
> 3. **Confirmar por teléfono real:** un agente de voz (**Twilio + ElevenLabs Agents**) llama al paciente, extrae su respuesta (**DeepSeek V4.1 Flash + Zod**) y muestra todo en el **Monitor del Agente en Vivo**.
> 4. **Decidir y reemplazar en 1 clic:** si un cupo queda en riesgo o hay alerta clínica, coordinación o jefatura decide y asigna un reemplazo compatible en 1 clic con transacción segura y bitácora.
>
> 👉 **¿Listo para construir o ejecutar?** Ve a la **[Carpeta Maestro de Ejecución](master/README.md)**.

**Estado:** definición consolidada para MVP funcional (`[D0]` core + `[D1]` extras) · 2026-12-05. Ver [architecture.md](architecture.md), [master/README.md](master/README.md), [discovery/](discovery/) y [diagrams/](diagrams/).

**Alcance:** `[D]` demo funcional de hackatón · `[P]` piloto · `[H]` hoja de ruta. Ver [architecture.md](architecture.md) para implementación, estados, permisos y contratos; [domain.md](discovery/domain.md) para contexto AS-IS, restricciones e hipótesis; [ui-system.md](design/ui-system.md) para el sistema de diseño clínico.

**Diagramas y datos de referencia:**
- Flujo MVP `[D0]` (Constructor `RF-01d`, `E3.5` Pre-flight Linter, ruteo por origen, llamada Twilio + ElevenLabs, Monitor en Vivo `HU-19`, DeepSeek V4.1 Flash + Zod y reemplazo 1 clic): [mvp-workflow.svg](diagrams/mvp-workflow.svg)
- Flujo completo E0–E11 (referencia pública): [surgical-coordination-workflow.svg](diagrams/surgical-coordination-workflow.svg)
- Arquitectura de componentes: [system-architecture.svg](diagrams/system-architecture.svg)
- Dataset sintético de demo (`21` cirugías, `6` quirófanos): [tabla_quirurgica_demo.json](data/tabla_quirurgica_demo.json)

## 1. Producto y límites

Plataforma de coordinación prequirúrgica con **Constructor/Editor de tabla**, **Pre-flight Linter** y **agentes de voz telefónicos** que validan la tabla antes de publicar, rutean según origen (`HOSPITALIZADO` vs `L.E.Q.`), confirman cirugías programadas mediante llamadas telefónicas reales, detectan impedimentos, derivan alertas a sus responsables y coordinan reemplazos compatibles cuando existe un cupo en riesgo. El objetivo es preservar la programación y recuperar capacidad cuando la prevención no basta.

**Estrategia de segmento resuelta (Núcleo Común → Piloto CMA Privada → Escala Hospital Público):**
1. **Núcleo común:** Constructor/Ingesta de tabla quirúrgica + *Pre-flight Linter* + llamadas telefónicas salientes (**ElevenLabs Agents + Twilio**, con WebRTC en navegador como fallback seguro) + extracción estructurada (**DeepSeek V4.1 Flash** detrás de adaptador + validación **Zod**) + panel clínico (`PANTONE 14-4812 Aqua Splash` / `Crema`, ver [ui-system.md](design/ui-system.md)) + bitácora append-only.
2. **Etapa 1 — Piloto rápido en CMA privada:** entrada comercial de ciclos cortos para endurecer voz, prevención de suspensiones y validación de insumos/cajas; el cupo pertenece al cirujano tratante y no requiere reglas de lista única pública.
3. **Etapa 2 — Escala a Hospital Público:** activa gobernanza Minsal, prioridad oficial, separación `HOSPITALIZADO` vs `L.E.Q.`, resguardo NT 118 / GES y anti-salto de orden. **Es el escenario de la demo `[D]`**, ejecutado sobre [tabla_quirurgica_demo.json](data/tabla_quirurgica_demo.json).

**Dependencias regulatorias:** H-010 (que el uso previsto no requiera registro de dispositivo médico) y H-011 (que ofrecer cupos en el orden oficial con aprobación humana sea aceptable) son hipótesis, no supuestos validados. Ver [domain.md](discovery/domain.md#7-hipótesis-operacionales-y-regulatorias-pendientes). RNF-20 es orientación general, no asesoría legal.

Supuestos pendientes de validación en terreno: reuniones semanal y diaria (EV-021), tabla y lista de preparados importables, protocolo preoperatorio escrito y aprobado por anestesia, prioridad institucional expresable como regla y suficientes candidatos preparados (H-003).

**Fuera de alcance:** decidir tratamientos, síntomas o aptitud clínica; egresar pacientes o cerrar garantías; cambiar la tabla sin aprobación; reemplazar la gestión física de camas o central de esterilización (aunque el *Pre-flight Linter* sí alerta inconsistencias de cama, fluoroscopía y cajas estériles antes de publicar); reducir suspensiones atribuibles al equipo quirúrgico o a prolongación de cirugías.

## 2. Actores y autoridad

| Actor | Responsabilidad |
|---|---|
| Paciente / representante registrado | Confirma, posterga, comunica problemas; puede devolver llamada. |
| Tercero no autorizado | No recibe información ni modifica el caso. |
| Jefatura de pabellón | Aprueba tablas, reemplazos y suplentes; segunda firma en salto de orden. |
| Jefatura de especialidad | Propone casos y reemplazos; primera firma en salto de orden; propuestas tardías. |
| Enfermería prequirúrgica | Arma/edita y valida tabla con Pre-flight, gestiona checklist de hospitalizados, resuelve alertas asignadas y realiza llamadas reservadas a personas. |
| Anestesia | Decide alertas clínicas y aprueba protocolo. |
| Supervisora de pabellón | Avisos de primera cirugía y respaldo manual ante caídas. |
| Gestión de lista de espera | Revisa respaldo y firma salidas. |
| Subdirección médica | Aprobación adicional por conflicto de interés (propuesta en `[P]`). |
| Administrador / auditor | Operación sin acceso a datos de pacientes / auditoría de solo lectura, según permisos. |
| Agente de voz | Conversa según guion, propone resultados y solicita acciones acotadas. |
| Orquestador / verificador | Código aplica reglas y estados; extracción DeepSeek V4.1 Flash + Zod en `[D]`; segundo modelo revisa llamadas en `[P]`. |

Sistemas externos: telefonía (**Twilio**), proveedor de voz (**ElevenLabs Agents** + WebRTC fallback), modelo de lenguaje (**DeepSeek V4.1 Flash** vía adaptador), mensajería (`[P]`), sistema del hospital (`[P]`/`[H]`) y Registro Civil (`[P]`).

Las decisiones clínicas, los actos que afectan derechos (rechazo, advertencia formal, salida de lista y garantías GES) y la aprobación de tablas y reemplazos corresponden a personas autorizadas. Saltar el orden exige motivo y firmas. El agente no decide aptitud, prioridad ni suspensión.

## 3. Workflow TO-BE

Horarios del modelo público de referencia, sujetos a política institucional. E3 y E7 representan reuniones simuladas en la demo `[D]`. El flujo MVP `[D0]` se detalla en [mvp-workflow.svg](diagrams/mvp-workflow.svg) y el flujo público completo E0–E11 en [surgical-coordination-workflow.svg](diagrams/surgical-coordination-workflow.svg).

| Etapa | Momento | Acción | Alcance |
|---|---|---|---|
| E0 | Continuo | Actualizar contactabilidad, estado vital, necesidad de cirugía y disponibilidad de aviso corto/tarde/sábado. | `[H]` |
| E1 | 30–60 días antes | Avisar preparación o evaluaciones pendientes o por vencer. | `[H]` |
| E2 | 8–12 días antes | Sondear disponibilidad, exámenes, medicamentos, acompañante y traslado; derivar pendientes con margen suficiente según protocolo. | `[P]` |
| E3 | Jueves | Jefatura aprueba tabla semanal (armada/importada en el Constructor), reserva (máx. 10% en referencia pública), protocolo y guiones. | `[D]` |
| E3.5 | Al editar / previo a publicar | **Pre-flight Linter + Ruteo por origen:** valida lateralidad, alergias/RAM, aislamiento 1er turno, menor de 18 años (`< 18`) sin representante, `HOSPITALIZADO` sin `SALA-CAMA`, colisión de fluoroscopía, cajas/consignación externa y cambio de anestesista; separa `HOSPITALIZADO` (checklist intrahospitalario sin llamadas) de `L.E.Q.` domicilio (carril electivo o rápido `F.I. <= 7 días`) y marca `Fuera de tabla`. | `[D]` |
| E4 | Jueves/viernes | Comunicar fecha, lugar, hora e indicaciones autorizadas por llamada telefónica real (ElevenLabs + Twilio; WebRTC fallback [D1]) a casos `L.E.Q.`; pedir repetición de indicación clave y aceptación de reserva. Unir E5 si cirugía dentro de 72 h hábiles. | `[D]` |
| E5 | 24–72 h hábiles antes, previo a reunión diaria | Confirmar y clasificar respuesta con extracción DeepSeek V4.1 Flash + Zod; reintentar o derivar cuando corresponda. | `[D]` |
| E6 | Cupo en riesgo hasta reunión diaria | Ordenar candidatos elegibles compatibles (recursos, caja/set estéril, duración FONASA) y sondear disponibilidad condicionada, sin prometer cupo ni indicar ayuno (motor RF-21 [D0]; sondeo condicionado [D1]). | `[D]` |
| E7 | Reunión diaria, 24–48 h antes | Revisar confirmados, checklist hospitalizados, alertas y candidatos; jefatura decide mantener o reemplazar y aprueba suplentes. | `[D]` |
| E8 | Después de reunión | Citar al aprobado (1 clic en `[D]`; cascada automática y ratificación masiva en `[P]`). | `[D]` |
| E9 | Hasta cirugía | Ante caída tardía, usar suplentes aprobados y luego reserva; avisar jefatura. Si se agotan, proponer a jefatura de especialidad. | `[P]` |
| E10 | Víspera/mañana | Confirmar primera cirugía de cada pabellón; avisar atraso a supervisora antes de las 8. | `[H]` |
| E11 | Después | Registrar resultado real, contactar suspendido para reagendar, avisar a reserva no utilizada y priorizarla siguiente semana según política. | `[P]` |

```mermaid
flowchart TD
    E3[E3: Constructor / Ingesta tabla] --> E35[E3.5: Pre-flight Linter y Ruteo]
    E35 -->|Alertas bloqueantes| FIX[Corregir en Constructor] --> E35
    E35 -->|HOSPITALIZADO| CH[Checklist intrahospitalario 0 llamadas] --> R[E7: Decisión / Reunión diaria]
    E35 -->|HOSPITALIZADO Fuera de tabla Q06-01| A[E6: Cupo en riesgo]
    E35 -->|L.E.Q. domicilio| E4[E4-E5: Llamada Twilio + ElevenLabs D0 · WebRTC D1]
    E4 -.-> MON[Monitor del Agente en Vivo HU-19]
    E4 -->|DeepSeek V4.1 Flash + Zod + Validador RNF-01| CLS{Clasificación}
    CLS -->|Confirma| R
    CLS -->|Posterga o Sin contacto| A
    CLS -->|Alerta clínica| P[Bandeja revisión humana]
    CLS -->|Rechazo o Riesgo grave| H[Derivación humana / Urgente]
    P -->|Mantiene| R
    P -->|Suspende| A
    A --> M[Motor RF-21 compatibles D0] --> R
    M -.->|D1| S[Sondeo condicionado D1] -.-> R
    R -->|Reemplazo aprobado 1 clic D0| Z[E8: Citar aprobado y Bitácora]
    R -->|Confirmados| T[Tabla definitiva]
    Z --> F[Jornada quirúrgica]
    T --> F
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

El corte es la hora límite previa a reunión diaria. El resultado solo queda firme tras llamada completa y coincidencia entre propuesta, extracción y validación Zod. Llamadas incompletas o ambiguas se reintentan o derivan; barreras de idioma/audición o negativa a automatización/grabación se derivan a una persona. Un tercero no autorizado no recibe datos; se pide un horario para ubicar al paciente. Ante fallecimiento informado, detener llamadas y derivar a verificación humana; no registrar fallecimiento automáticamente.

### 3.2 Prioridad del original y reemplazos

- Antes de aprobar reemplazo, el original puede recuperar su hora confirmando o deshaciendo postergación; avisar a los sondeados sin afectar su lugar.
- Después de aprobar, el cupo corresponde al reemplazo; el original queda para reagendar con prioridad según política. No contestar no equivale a inasistencia ni postergación.
- Avisar al original reemplazado sin datos de salud, indicando que llame antes de presentarse, y continuar intentos hasta víspera (en `[P]`). Si llega igualmente, decide jefatura y queda registro.
- El sondeo no reserva ni promete cupo. Solo se cita al candidato aprobado; no duplicar asignaciones ni compromisos activos.
- **Aclaración de alineación:** la especificación usa «liberar la hora» ante postergación. Se interpreta como apertura del flujo de riesgo/sondeo, no como reasignación definitiva sin aprobación.

### 3.3 Configuración institucional

Versionar protocolo, guiones, prioridad, ventanas, reintentos, filtros de elegibilidad, motivos de descarte, roles decisores y conservación. En `[D]`, esta configuración vive en JSON versionado en el repositorio; en `[P]`, se administra por establecimiento. Las reglas públicas (reserva, GES, horarios, etc.) no se trasladan automáticamente a CMA privadas.

## 4. Requisitos funcionales

Se conservan los identificadores de la especificación v2 sin renumerar (`RF-01`..`RF-46`), más los requisitos del núcleo común (`RF-01b`, `RF-01c`, `RF-01d`).

| ID | Requisito | Alcance |
|---|---|---|
| RF-01 | Importar tabla semanal (JSON/CSV) y lista de preparados; validar formato y duplicados. | `[D]` |
| RF-01b | **Pre-flight Linter:** detectar lateralidad cruzada (`DERECHO` vs `IZQUIERDO`, p. ej. Q03 `10:00`), 3 alergias/RAM en texto libre, aislamiento en 1er turno (`08:00`), menor de 18 años (`< 18`) sin representante, 3 `HOSPITALIZADO` sin `SALA-CAMA` en Q05, colisión de fluoroscopía (`14/21` casos, hasta 5 quirófanos en paralelo), cajas/consignación externa (`13/21`) y cambio de anestesista a las `12:00` en Q04. | `[D]` |
| RF-01c | **Ruteo por origen y `Fuera de tabla`:** derivar `HOSPITALIZADO` (`13/21`) a checklist intrahospitalario sin llamadas telefónicas; enrutar `L.E.Q.` domicilio (`8/21`) a llamadas telefónicas reales (carril electivo o rápido si `F.I. <= 7 días`); soportar evento `Fuera de tabla` (`Q06 08:00`). | `[D]` |
| RF-01d | **Constructor / Editor de Tabla Quirúrgica:** armar y editar la tabla fila a fila dentro de la misma plataforma (además de importar JSON/CSV), ejecutando el *Pre-flight Linter* en vivo antes de publicar. | `[D]` |
| RF-02 | Versionar tablas semanal/diaria sin sobrescribir anteriores (en `[D]`: snapshots de publicación en BD local). | `[P]` |
| RF-03 | Registrar teléfonos y tipo, cuidador o representante autorizado, nombre social, canal y horario preferido, aviso corto, exclusiones de reserva, GES, funcionario o familiar y remedios que exigen suspensión. | `[P]` |
| RF-04 | Versionar protocolo, guiones, prioridad y mapa de alertas/roles; asociar versiones a llamada (en `[D]`: config JSON en repo). | `[P]` |
| RF-05 | Programar llamadas por etapa según fecha de cirugía; unir E4/E5 si la cirugía cae dentro de 72 h hábiles (en `[D]`: disparo manual desde el panel). | `[P]` |
| RF-06 | Priorizar llamadas por riesgo operativo (primera del día, remedios de suspensión larga, garantía por vencer), sin alterar la prioridad quirúrgica. | `[P]` |
| RF-07 | Reintentar dentro de la ventana configurada, variando día, hora y teléfono según política y horario preferido (en `[D]`: caso simulado `Sin contacto`, sin cron multi-día). | `[P]` |
| RF-08 | Releer tabla vigente antes de marcar; evitar datos obsoletos. | `[D]` |
| RF-09 | Revisar estado vital registrado antes de marcar (Registro Civil). | `[P]` |
| RF-10 | Atender devolución de llamada entrante real y aplicar prioridad original/reemplazo. | `[P]` |
| RF-11 | Aviso previo sin datos de salud con número oficial (WhatsApp/SMS reales). | `[P]` |
| RF-12 | Identificar prestador, informar automatización/grabación y verificar dos datos no financieros. | `[D]` |
| RF-13 | Distinguir paciente, representante y tercero; aplicar reglas de contacto. | `[D]` |
| RF-14 | Leer solo protocolo vigente y pedir repetición de indicación clave. | `[D]` |
| RF-15 | Clasificar uno de seis resultados con cita textual; llamada completa y coincidencia con validación Zod para confirmar. | `[D]` |
| RF-16 | Derivar preguntas clínicas fuera de protocolo y crear alerta. | `[D]` |
| RF-17 | Usar nombre social registrado. | `[P]` |
| RF-18 | Derivar barreras de comunicación o solicitud de atención humana. | `[D]` |
| RF-19 | Marcar cupo en riesgo por postergación, suspensión o no confirmación al corte. | `[D]` |
| RF-20 | Ordenar candidatos conforme a política, con motivos de descarte. | `[D]` |
| RF-21 | Filtrar igual por igual: especialidad/bloque, **compatibilidad de recursos y caja/set estéril disponible + duración estimada por código FONASA + hospitalizados o L.E.Q.**, preparación vigente y margen para cumplir la suspensión de remedios. | `[D]` |
| RF-22 | Sondear en orden; registrar disponibilidad condicionada. | `[D]` |
| RF-23 | Evitar dos pacientes por cupo y dos compromisos activos por paciente. | `[D]` |
| RF-24 | Mostrar candidatos dispuestos en reunión; registrar reemplazo/suplentes aprobados y cada rechazo con motivo de la lista cerrada configurada. | `[D]` |
| RF-25 | Citar aprobado y, vencido el plazo sin contacto, citar siguiente suplente aprobado (en `[D]`: citación al aprobado; cascada automática en `[P]`). | `[P]` |
| RF-26 | Comparar la tabla diaria con la anterior; llamar a quienes cambiaron y ratificar masivamente al resto. | `[P]` |
| RF-27 | Resolver reaparición completa del original; avisar al original reemplazado, sin datos de salud, que llame antes de presentarse. | `[P]` |
| RF-28 | Caída tardía: usar suplentes/reserva aprobados, avisar jefatura y escalar si se agotan. | `[P]` |
| RF-29 | Sugerir reemplazar cirugía con cama bloqueada por CMA compatible. | `[H]` |
| RF-30 | Bandeja de alertas por rol según tipo y protocolo vigente, con cita y audio; solo el rol decisor la cierra con mantener/suspender. | `[D]` |
| RF-31 | Bandeja de llamadas humanas: rechazo, postergación reiterada, GES sin contacto, fallecimiento informado. | `[P]` |
| RF-32 | Escalar alertas vencidas. | `[P]` |
| RF-33 | Informe diario de confirmados, no confirmados, intentos, alertas y candidatos. | `[D]` |
| RF-34 | Copia diaria de próximas 48 h con estados para supervisora, disponible si cae la plataforma (circuit breaker). | `[P]` |
| RF-35 | Borrador de ficha de suspensión. | `[H]` |
| RF-36 | Registrar cada acción en eventos append-only. | `[D]` |
| RF-37 | Vincular audio, transcripción y evento con huella verificable (hash-chain / WORM). | `[P]` |
| RF-38 | Paquete de respaldo para salida de lista según causal (NT 118), para firma de gestión de lista de espera. | `[P]` |
| RF-39 | Paquete para salto de orden: orden vigente, descartes, conflicto y doble firma (Subdirección Médica). | `[P]` |
| RF-40 | Cuentas personales por rol según la matriz de permisos (RBAC real, Clave Única, MFA); registro de quién vio o escuchó qué. | `[P]` |
| RF-41 | Alarmas antifraude: prioritario sin fecha sobre umbral, plazo clínico por vencer, muchas salidas en pocos días, saltos de orden repetidos y rechazos repetidos de la misma persona. | `[P]` |
| RF-42 | Línea de tiempo por paciente y cupo. | `[D]` |
| RF-43 | Verificación posterior (2º modelo) de transcripción, registro y guion; marcar discrepancias y consejos no autorizados. | `[P]` |
| RF-44 | Medir horas reales de pabellón operadas por reemplazos efectivos, con horas de ingreso y salida de quirófano. | `[P]` |
| RF-45 | Embudo de contacto, detección ≥24 h, liberación, relleno, operación y vacío. | `[D]` simulado |
| RF-46 | Indicadores de resguardo: tasa global de suspensión, reserva no operada priorizada y salidas ejecutadas sin persona (debe ser cero). | `[P]` |

### 4.1 Recorte explícito: `[D0]` Core vs `[D1]` Extras vs Fuera de MVP (`[P]` / `[H]`)

Para construir rápido y sin dispersión, el alcance de hackatón `[D]` se divide en **`[D0]` (core indispensable, construir primero)** y **`[D1]` (extras si queda tiempo)**:

| Dimensión | `[D0]` Core indispensable (construir primero) | `[D1]` Extras si queda tiempo | Fuera de MVP (`[P]` / `[H]`) |
|---|---|---|---|
| **Ingesta y edición** | Seed de los 21 casos ([tabla_quirurgica_demo.json](data/tabla_quirurgica_demo.json)) + Constructor simple de tabla (crear/editar + `Fuera de tabla` con bloqueo con candado ante lateralidad incompatible, `RF-01d`). | Importador CSV libre (`RF-01`). | Integración HL7 FHIR / HIS hospitalario, versionado multi-tabla complejo (`RF-02`). |
| **Validación previa y ruteo** | Revisión previa en vivo (*Pre-flight Linter*, `RF-01b`) y ruteo `HOSPITALIZADO` vs `L.E.Q.` (`RF-01c`). | — | Reglas dinámicas por establecimiento en UI (`RF-04` usa JSON en repo). |
| **Voz y telefonía** | **Llamada telefónica real Twilio + ElevenLabs Agents** con **3 herramientas core** (`verificar_identidad`, `proponer_resultado`, `levantar_alerta_clinica`) y disparo manual (`RF-05`). | Fallback WebRTC en UI; sondeo telefónico al candidato (`RF-22`); las 4 herramientas extra (`derivar_urgencia`, `registrar_disponibilidad`, `reagendar_llamada`, `escalar_a_persona`); caso simulado `Sin contacto` (`RF-07`). | Troncal SIP/Subtel, llamadas entrantes reales (`RF-10`), WhatsApp/SMS reales (`RF-11`), cron multi-día, Registro Civil (`RF-09`). |
| **IA y supervisión en vivo** | Extracción estructurada **DeepSeek V4.1 Flash + Zod** (`RF-15`) + **Monitor del Agente en Vivo** (`HU-19`). | — | Verificador con 2º modelo (`RF-43`). |
| **Decisión y reemplazos** | Bandeja de alertas (`RF-30`) + filtrado compatible (`RF-21`) + reemplazo 1 clic transaccional (`EXP-005`, `RF-25`). | Reaparición del original (`RF-27`). | Cascada automática de suplentes (`RF-25`), ratificación masiva (`RF-26`). |
| **Auditoría y KPIs** | Línea de tiempo por paciente/cupo (`RF-42`), bitácora append-only (`RF-36`) y 4 KPIs principales (`RF-45`). | Informe diario exportable (`RF-33`). | Clave Única, MFA real, RBAC real (`RF-40`), hash-chain/WORM (`RF-37`, `RNF-08`, `RNF-10`), doble firma Subdirección Médica (`RF-39`), paquetes NT 118 (`RF-38`), copia offline 48h / circuit breaker (`RF-34`, `RNF-12`), alarmas antifraude (`RF-41`). |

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
| HU-17 | Enfermera / coordinadora de pabellón | Arma y edita la tabla quirúrgica dentro de la misma plataforma con validación *Pre-flight* en vivo para corregir errores de lateralidad, camas o cajas antes de publicar o llamar. |
| HU-18 | Enfermería / coordinación | Separa automáticamente pacientes `HOSPITALIZADO` en un checklist intrahospitalario de los `L.E.Q.` en domicilio para nunca disparar llamadas telefónicas a personas hospitalizadas. |
| HU-19 | Coordinación / jefatura de pabellón | Como coordinación o jefatura de pabellón, quiero ver en vivo qué paciente está llamando el agente, qué está respondiendo y qué acción segura propone, para tener control total en tiempo real. |

## 6. Validación y medición

### 6.1 Criterios de aceptación técnica del MVP (demo `[D]`)

Estos criterios vienen de `discovery/experimentos.csv`. Los umbrales se fijaron antes de ejecutar y no son resultados obtenidos. Las hipótesis son H-007 (el agente completa el protocolo con una persona real y deja los campos estructurados) y H-008 (reintentos, doble aprobación o aceptación simultánea no duplican llamadas ni asignan el mismo cupo a dos personas).

| Exp | Hipótesis | Método y condiciones | Métrica | Umbral | Si no se cumple | Estado |
|---|---|---|---|---|---|---|
| EXP-004 | H-007 | **5 llamadas telefónicas reales salientes vía ElevenLabs Agents + Twilio** a integrantes del equipo (con WebRTC en navegador como respaldo ante ruido de sala), usando paciente sintético y guion del protocolo; extracción JSON con **DeepSeek V4.1 Flash** + Zod. | Llamadas que terminan con identidad, asistencia, ayuno, medicamentos y exámenes bien registrados y **latencia de extracción `< 1,5 s`**. | 4 de 5 en la primera hora de construcción, latencia `< 1,5 s`. | Activar respaldo WebRTC en navegador para aislar red telefónica; nunca falsear resultado. | Pendiente. No ejecutado. |
| EXP-005 | H-008 | Flujo completo con datos sintéticos (`tabla_quirurgica_demo.json`): Pre-flight, llamada, alerta, aprobación, reemplazo 1 clic, tabla actualizada y registro append-only. | Corridas completas sin error y casos de reintento, doble aprobación y aceptación simultánea sin duplicar. | 5 corridas seguidas sin error y 3 de 3 casos contra el backend. | No cambiar la expectativa para que pase; declarar como simulación lo que dependa de sistemas del hospital. | Pendiente. No ejecutado. |

### 6.2 Validación de campo

EXP-001, EXP-002, EXP-003 y EXP-006 se detallan en [domain.md](discovery/domain.md#81-entrevistas-exp-001-exp-002-exp-003-y-exp-006), con población, umbrales y consecuencias. No se cambia el umbral después de ver las respuestas. Lo desfavorable también se registra.

Pendientes de validación en terreno: existencia y horario de reunión semanal/diaria y UPPQ; frecuencia de cupos vacíos (H-002); reserva y candidatos listos con 48 h (H-003); aceptación de sondeo y aprobación anticipada; prioridad vigente y autoridad; anticipación de la lista semanal; responsable de cada alerta; dotación y capacidad actual de llamadas.

### 6.3 Medición

Demo `[D]` con datos sintéticos ([tabla_quirurgica_demo.json](data/tabla_quirurgica_demo.json)), reuniones simuladas y **llamadas telefónicas reales salientes (ElevenLabs Agents + Twilio)** con WebRTC de respaldo; sin mensajería ni integración hospitalaria real. Distinguir suspensión evitada de cupo recuperado; un reemplazo programado no equivale a cirugía realizada ni impacto incremental. Medir resultados reales y tiempo administrativo en piloto. Ver [domain.md](discovery/domain.md) y [benchmark.md](discovery/benchmark.md).

### 6.4 Decisiones pendientes y resueltas

- **Segmento de entrada (RESUELTO):** **Núcleo común → Etapa 1 Piloto CMA privada → Etapa 2 Escala Hospital Público** (ver §1).
- **Recorte del MVP (RESUELTO):** definido en §4.1 (*Dentro de `[D]` vs Fuera de `[D]`*).
- **Semántica de «liberar la hora»:** confirmar en terreno si la postergación abre solo el flujo de riesgo o si permite reasignación antes de la reunión. Ver §3.2.
- **Reglas locales:** protocolo, prioridad, roles decisores y ventanas de cada establecimiento. No extrapolar el modelo público a CMA privada.
- **Sponsor:** quién autoriza la prueba (H-005) y qué rol firma en el sector privado.
- **Revisión legal:** H-010 y H-011 siguen sin validación jurídica.
- **Stack, proveedor de voz/modelo y contratos:** **ElevenLabs Agents + Twilio** (fallback WebRTC) y **DeepSeek V4.1 Flash** + Zod; ver detalle técnico en [architecture.md](architecture.md#10-despliegue-y-alcance-técnico).

## 7. Guion de demo `[D]` (4 actos)

1. **Acto 1 — Constructor y Pre-flight Linter (`E3` + `E3.5`):** Se carga/edita [tabla_quirurgica_demo.json](data/tabla_quirurgica_demo.json) en el Constructor (`RF-01d`). El *Pre-flight Linter* (`RF-01b`) detecta en vivo la lateralidad cruzada en Q03 (`10:00`), los `HOSPITALIZADO` sin `SALA-CAMA` en Q05, colisión de fluoroscopía, cajas externas y cambio de anestesista en Q04. Se corrige en el acto y se publica.
2. **Acto 2 — Ruteo por origen (`RF-01c`):** La plataforma separa automáticamente los `13/21` `HOSPITALIZADO` al checklist intrahospitalario (cero llamadas) —donde el evento `Fuera de tabla` (`Q06-01`, Q06 `08:00`) abre directamente `Cupo en riesgo` sin llamada— y los `8/21` `L.E.Q.` domicilio a la cola telefónica.
3. **Acto 3 — Llamada telefónica real, Monitor en Vivo y extracción (`E4`–`E5`):** Disparo de llamada saliente real vía **ElevenLabs Agents + Twilio** a un teléfono en sala (con WebRTC `[D1]` disponible como respaldo), supervisada en tiempo real desde el **Monitor del Agente en Vivo (`HU-19`)**. **DeepSeek V4.1 Flash** + **Zod** extraen el resultado estructurado (`Posterga` / `Alerta`), abriendo un cupo en riesgo.
4. **Acto 4 — Reemplazo compatible en 1 clic y bitácora (`E6`–`E8`):** El motor filtra candidatos compatibles por especialidad, caja estéril disponible y duración FONASA (`RF-21`). Jefatura aprueba y cita en 1 clic (`RF-25`), actualizando la tabla y dejando traza completa en la bitácora append-only (`RF-36`, `RF-42`).

## 8. Diseño UI clínico

La interfaz está diseñada para personal de pabellón (enfermería prequirúrgica, coordinación y jefatura) bajo criterios de legibilidad, calma visual y baja fricción operativa: paleta clínica cálida (**PANTONE 14-4812 Aqua Splash `#85CED1`** y **Blanco hueso/Crema `#FAF8F3`/`#F3EFE6`**), contraste WCAG AA estricto y separación explícita entre `HOSPITALIZADO` y `L.E.Q.`. Ver especificación completa y vistas de referencia en [ui-system.md](design/ui-system.md).

---

**Referencias internas:** [arquitectura](architecture.md) · [maestro de ejecución](master/README.md) · [evidencias EV](discovery/evidencias.csv) · [hipótesis H](discovery/domain.md#7-hipótesis-operacionales-y-regulatorias-pendientes) · [experimentos EXP](discovery/experimentos.csv) · [diagramas](diagrams/).
