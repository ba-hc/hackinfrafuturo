# Pabellón Lleno — Arquitectura

> **En 30 segundos**
> **¿Cómo está armado el sistema?** Es un monolito modular en **Next.js (App Router) + TypeScript `strict` + Postgres + Drizzle ORM + Zod**, dividido en 4 capas simples: reglas puras (`domain/`), adaptadores externos (`adapters/`), casos de uso transaccionales (`application/`) y UI/API (`app/`).
> **¿Por qué Drizzle ORM?** Para controlar explícitamente transacciones `SELECT ... FOR UPDATE` e índices únicos parciales `WHERE activo = true`, evitando que dos reemplazos ganen el mismo cupo.
>
> 👉 **Contratos Zod y esquema SQL/Drizzle exactos:** [`master/01-datos-y-contratos.md`](master/01-datos-y-contratos.md) · **Guía completa de ejecución:** [`master/README.md`](master/README.md).

**Estado:** propuesta consolidada para `[D0]` / `[D1]` · 2026-12-05. Complementa [product.md](product.md) (actores, flujo funcional, requisitos RF, historias HU y alcance `[D0]`/`[D1]`/`[P]`/`[H]`) y se concreta en [master/01-datos-y-contratos.md](master/01-datos-y-contratos.md). No implica que estas capacidades estén implementadas.

## Diagramas de referencia

| Diagrama | Archivo | Alcance | Descripción |
|---|---|---|---|
| Flujo MVP funcional `[D0]` | [`mvp-workflow.svg`](diagrams/mvp-workflow.svg) | `[D0]` / `[D1]` | **Vigente para MVP.** Constructor `RF-01d` + Pre-flight `RF-01b` + Ruteo `RF-01c` + Teléfono Twilio/ElevenLabs + Monitor en Vivo `HU-19` + DeepSeek V4.1 Flash + Reemplazo 1 clic. |
| Arquitectura de software | [`system-architecture.svg`](diagrams/system-architecture.svg) | `[D0]` / `[D1]` / `[P]` | **Vigente.** Vista de contexto y componentes por las 4 capas SWE (`app/`, `domain/`, `application/`, `adapters/`). |
| Flujo de coordinación quirúrgica | [`surgical-coordination-workflow.svg`](diagrams/surgical-coordination-workflow.svg) | `[P]` / `[H]` | **Vigente.** Flujo público completo de referencia E0–E11. |

Los 3 diagramas vigentes viven en [`docs/diagrams/`](diagrams/).

## 1. Principios y decisiones

- **Arquitectura simple, modular y con altos estándares SWE:** monolito modular **Next.js (App Router) + TypeScript `strict` + Postgres (Neon/Supabase) + Drizzle ORM + Zod**, estructurado en 4 capas limpias:
  - `domain/`: lógica pura sin I/O (Pre-flight Linter, máquinas de estado, motor de reglas de compatibilidad y elegibilidad).
  - `adapters/`: integraciones externas detrás de interfaces (`VoiceTelephonyAdapter`, `LlmExtractorAdapter`, repositorios Postgres).
  - `application/`: casos de uso transaccionales e idempotentes sobre Postgres.
  - `app/`: UI (paleta PANTONE 14-4812 `#85CED1` + crema `#FAF8F3`) y Route Handlers delgados validados con Zod.
- El modelo conversa y propone datos estructurados; el código aplica reglas y transiciones; las personas autorizan decisiones clínicas y cambios de programación.
- Un agente de voz con guiones versionados; orquestador determinista y motor de reglas puro. Evitar coordinación entre LLM innecesaria.
- **Voz y telefonía obligatoria en `[D]`:** `VoiceTelephonyAdapter` implementado con **ElevenLabs Agents + Twilio saliente real a teléfonos** (manteniendo WebRTC en navegador como fallback seguro para demo ante ruido de sala).
- **LLM (`Extractor` / asistencia de parseo):** **DeepSeek V4.1 Flash** vía API OpenAI-compatible detrás de `LlmExtractorAdapter` con validación estricta en Zod. Si `EXP-004` confirma latencia `< 1,5 s`, puede operar como Custom LLM en vivo; en caso contrario, se mantiene el LLM nativo de baja latencia de ElevenLabs para la conversación en vivo y DeepSeek V4.1 Flash para extracción y parseo en backend. En `[P]` con datos reales exige contrato sin retención y residencia de datos acordada (`RNF-04`, `RNF-22`).
- Mínimo privilegio: herramientas acotadas, sin facultad de suspender, egresar, reasignar o alterar prioridades.
- Eventos append-only; correcciones mediante nuevos eventos. Operaciones idempotentes.
- Adaptadores para voz, telefonía y modelo; Constructor/CSV antes que integración hospitalaria directa.
- Confirmación previa y ratificación posterior a la reunión diaria; sondeo condicionado antes y citación después de aprobación. Aprobar suplentes por adelantado reduce nuevas intervenciones humanas, pero exige revisar más candidatos.
- Resultado firme tras llamada completa y validación; verificación posterior asíncrona [P] aporta control adicional, no sustituye la validación previa al cambio de estado.

| Decisión | Motivo | Costo |
|---|---|---|
| Orquestador en código, no un agente que planifica | Cada cambio de estado debe poder explicarse en una auditoría (EV-029, EV-030). | Menos flexibilidad; cada regla nueva se programa. |
| Un agente de voz con varios guiones, no varios agentes | Menos latencia y menos fallos; no hay nada que ganar con agentes conversando entre sí. | Los guiones crecen y hay que versionarlos. |
| Confirmar antes de la reunión diaria y ratificar después | La reunión llega con problemas detectados y reemplazos conversados; la guía pública contempla el contacto posterior (EV-021). | Dos contactos por paciente en vez de uno. |
| Sondeo antes y citación después de la reunión | La citación requiere una aprobación registrada. | El reemplazo espera a la reunión. |
| La reunión aprueba reemplazo y suplentes | Si el primero no contesta, el sistema sigue solo sin volver a reunir a nadie. | La reunión revisa más nombres por cupo. |
| El resultado queda firme al terminar la llamada | Evita que una llamada cortada o mal entendida libere una hora. | Unos segundos de espera antes de abrir el cupo. |
| Verificador asíncrono | No frena la llamada ni la demo. | Un error fino se detecta después, no durante. |
| Carga por archivo en vez de integración | Los hospitales usan sistemas distintos; integrar no es viable en el piloto. | Trabajo manual de carga y riesgo de datos desfasados. |
| Voz arrendada, lógica propia | La voz es un producto resuelto; el valor está en las reglas y el respaldo. | Dependencia del proveedor, mitigada con el adaptador. |

## 2. Contexto y componentes

La vista de contexto está en [system-architecture.svg](diagrams/system-architecture.svg).

```mermaid
flowchart LR
    PAC[Paciente] <-->|voz| VOZ[Twilio + ElevenLabs Agents D0]
    VOZ <-->|herramientas acotadas| API[Plataforma Pabellón Lleno]
    API -->|contexto mínimo| LLM[DeepSeek V4.1 Flash D0]
    API -.->|P| MSG[Mensajería P] -.-> PAC
    HOSP[Importación CSV/JSON D1] -.->|D1| API
    RC[Registro Civil / HL7 FHIR H] -.->|H| API
    PER[Personal autorizado] <-->|Panel Clínico + Constructor RF-01d + Monitor en Vivo D0| API
    AUD[Auditor] -->|solo lectura| API
```

| Componente | Responsabilidad | Tecnología propuesta |
|---|---|---|
| Panel web (`app/`) | Bandejas por rol, Constructor de tabla, informe de reunión, aprobaciones, línea de tiempo. | Next.js (App Router) + UI `#85CED1` / `#FAF8F3` |
| Monitor del Agente en Vivo (`HU-19`) | Supervisión en tiempo real de llamadas activas, transcripción parcial, estado y acción propuesta (`GET /api/agente/stream`). | SSE / polling cada 1–2 s `[D0]` |
| API (`app/api/`) | Entrada única, validación estricta de contratos y despacho a casos de uso. | Next.js Route Handlers + TypeScript `strict` + Zod |
| Constructor de Tabla Quirúrgica (`RF-01d`) | Ingreso y edición estructurada de cirugías, prestaciones Fonasa, insumos y notas operativas. | Next.js + Drizzle ORM + Postgres |
| Pre-flight Linter (`RF-01b`) | Auditoría determinista previa de tabla: faltantes (`SALA-CAMA`), alergias/RAM texto libre, lateralidad, fluoroscopía, implantes externos. | `domain/` (TypeScript puro sin I/O) |
| Ruteo por origen (`RF-01c`) | Clasificación `HOSPITALIZADO` vs `L.E.Q.` (`CMA`/`CMH`) y reglas de contacto/suplencia diferenciadas. | `domain/` (TypeScript puro sin I/O) |
| Orquestador (`application/`) | Casos de uso transaccionales e idempotentes; estados de cirugía y cupo sin modelo (`SELECT ... FOR UPDATE` e índices únicos parciales `WHERE activo = true`). | TypeScript + Postgres (Neon/Supabase) + Drizzle ORM |
| Motor de reglas (`domain/`) | Elegibilidad y orden reproducibles; compatibilidad de reemplazo y motivo de descarte. | Función pura sin I/O |
| Planificador `[P]` | Campañas, ventanas, prioridad de llamada y reintentos automáticos (en `[D0]` el disparo es manual desde el panel). | Cola sobre Postgres `[P]` |
| Adaptador de voz (`VoiceTelephonyAdapter`) | Inicia sesiones, recibe eventos, contexto mínimo y herramientas; telefonía saliente real. | ElevenLabs Agents + Twilio saliente real (fallback WebRTC en navegador) |
| Herramientas | Operaciones internas permitidas al agente (3 herramientas core `[D0]` + 4 `[D1]`). | Endpoints internos validados con Zod |
| Extractor (`LlmExtractorAdapter`) | Transcripción completa a formulario cerrado y cita textual; asistencia de parseo de texto libre. | DeepSeek V4.1 Flash (API OpenAI-compatible) + Zod (`RNF-04`/`RNF-22`) |
| Validador | Esquema, estado y coincidencia entre propuesta y extracción. | Código determinista + Zod |
| Verificador posterior | Compara transcripción, registro y guion; discrepancias. | Segundo modelo [P] |
| Registro de eventos | Append-only `[D0]`, cadena de huellas `[P]`. | Postgres |
| Almacén de audio | Audio/transcripción, integridad y retención. | Objetos con bloqueo de borrado [P] |
| Servicio de respaldo | Paquetes de salida de lista y salto de orden. | Código propio [P] |
| Notificaciones | Avisos sin datos de salud, comprobantes. | SMS / WhatsApp Business [P] |
| Identidad | Cuentas personales, roles, MFA y accesos. | Usuarios de prueba [D]; Clave Única / MFA [P] |
| Integraciones | Archivos y carga de tabla; futura conexión hospitalaria y estado vital. | Constructor + CSV/JSON [D], HL7 FHIR [H] |
| Observabilidad | Métricas, errores y costos sin datos personales. | Trazas/paneles |

```mermaid
flowchart TB
    subgraph APP["src/app/ — UI y API"]
        WEB[Panel Clínico + Constructor RF-01d]
        STREAM[Monitor en Vivo GET /api/agente/stream]
        API[API Route Handlers + Zod]
        IAM[Identidad y permisos]
    end
    subgraph DOMAIN["src/domain/ — Reglas puras"]
        PRE[Pre-flight Linter RF-01b + Ruteo RF-01c]
        REG[Motor de reglas puro]
        VAL[Validador Zod RNF-01]
    end
    subgraph APPLICATION["src/application/ — Casos de uso"]
        ORQ[Orquestador Transaccional]
        PLAN[Planificador P]
        RES[Servicio de respaldo P]
    end
    subgraph ADAPTERS["src/adapters/ — Integraciones"]
        VOZ[VoiceTelephonyAdapter: Twilio + ElevenLabs D0 · WebRTC D1]
        HER[Herramientas: 3 core D0 / +4 D1]
        EXT[LlmExtractorAdapter: DeepSeek V4.1 Flash D0]
        DRZ[Drizzle ORM]
        EVT[(Postgres: Estado + Eventos)]
        AUDIO[(Audio/transcripción P)]
        VER[Verificador posterior P]
        NOT[Notificaciones P]
    end

    WEB --> API
    API --> IAM
    API --> PRE --> ORQ
    ORQ --> REG
    ORQ -->|D0 disparo directo| VOZ
    ORQ --> PLAN -.->|P| VOZ
    VOZ --> STREAM
    VOZ --> HER --> ORQ
    VOZ --> EXT --> VAL --> ORQ
    ORQ --> DRZ --> EVT
    VOZ -.->|P| AUDIO
    EVT -.->|P| VER
    EVT -.->|P| RES
    ORQ -.->|P| NOT
```

## 3. Estados del dominio

La cirugía programada de un paciente y el cupo son entidades independientes. Aplicar el workflow y la autoridad definidos en [product.md](product.md), especialmente las reglas de reaparición del original y aprobación de reemplazos.

### 3.1 Cirugía

```mermaid
stateDiagram-v2
    [*] --> Programada
    Programada --> ChecklistHospitalizado: origen HOSPITALIZADO (0 llamadas)
    Programada --> EnContacto
    ChecklistHospitalizado --> EnTablaDiaria: checklist ok
    ChecklistHospitalizado --> Suspendida: Fuera de tabla / baja clínica
    EnContacto --> ConfirmadaPorAgente
    EnContacto --> NoConfirmada
    EnContacto --> Postergada
    EnContacto --> RechazoDerivado
    EnContacto --> AlertaAbierta
    EnContacto --> LlamadasDetenidas
    AlertaAbierta --> ConfirmadaPorAgente: una persona mantiene
    AlertaAbierta --> Suspendida: una persona suspende
    NoConfirmada --> ConfirmadaPorAgente: original confirma antes de aprobación
    NoConfirmada --> EnTablaDiaria: reunión mantiene
    NoConfirmada --> Reemplazada: reunión aprueba reemplazo
    ConfirmadaPorAgente --> EnTablaDiaria: reunión mantiene
    ConfirmadaPorAgente --> Suspendida: reunión saca de tabla
    EnTablaDiaria --> Ratificada
    EnTablaDiaria --> Suspendida
    Ratificada --> Operada
    Ratificada --> Suspendida
    RechazoDerivado --> CerradaPorPersona
    RechazoDerivado --> PorReagendar: persona aclara
    LlamadasDetenidas --> CerradaPorPersona
    LlamadasDetenidas --> Programada: persona reanuda
    Postergada --> ConfirmadaPorAgente: original revierte antes de aprobación [D1/P]
    Postergada --> PorReagendar
    Suspendida --> PorReagendar
    Reemplazada --> PorReagendar
    Operada --> [*]
    PorReagendar --> [*]
    CerradaPorPersona --> [*]
```

- Riesgo grave abre `AlertaAbierta` con aviso inmediato.
- `LlamadasDetenidas`: fallecimiento informado u orden de no llamar.
- Reemplazo aprobado entra a `EnTablaDiaria`; reserva activada a `Ratificada`.
- `PorReagendar` cierra esa programación; la siguiente comienza en `Programada`.

### 3.2 Cupo

```mermaid
stateDiagram-v2
    [*] --> Ocupado
    Ocupado --> EnRiesgo: Posterga / Sin contacto / Suspende / Fuera de tabla
    EnRiesgo --> Propuesto: [D0] motor RF-21 ordena compatibles
    EnRiesgo --> EnSondeo: [D1] sondeo condicionado
    EnRiesgo --> Ocupado: original recupera hora
    EnSondeo --> Propuesto: candidatos dispuestos
    EnSondeo --> SinCandidatos
    EnSondeo --> Ocupado: original recupera hora
    Propuesto --> Aprobado: reunión aprueba reemplazo y suplentes
    Propuesto --> Ocupado: reunión mantiene original
    Propuesto --> SinCandidatos: reunión rechaza candidatos
    Aprobado --> Citado: contesta reemplazo o suplente
    Aprobado --> SinCandidatos: plazo vencido sin contacto
    Citado --> EnRiesgoTardio: citado se cae
    Ocupado --> EnRiesgoTardio: cae después de reunión
    EnRiesgoTardio --> Citado: suplente o reserva aprobados
    EnRiesgoTardio --> SinCandidatos
    SinCandidatos --> Citado: jefatura aprueba propuesta
    SinCandidatos --> Vacio
    Citado --> Operado
    Ocupado --> Operado
    Ocupado --> Anulado: hospital cierra bloque
    Operado --> [*]
    Vacio --> [*]
    Anulado --> [*]
```

`Vacio` representa capacidad perdida (RF-45). `Anulado` es cierre del bloque; no confundir con cupo recuperable. Sondeo no asigna; aprobación y citación deben respetar elegibilidad y política.

## 4. Modelo de datos conceptual

Campos propuestos en la especificación; no equivalen a migraciones SQL finales. La demo utiliza el subconjunto requerido por RF marcados [D].

| Tabla | Campos principales |
|---|---|
| `paciente` | id interno, RUN cifrado, `numero_ficha`, nombre/social, nacimiento, `edad`, `requiere_representante`, comuna, GES, exclusiones de reserva, aviso corto, funcionario/familiar, medicamentos sujetos a protocolo, estado vital y revisión |
| `contacto` | paciente, teléfono, tipo titular/cuidador/representante, horario preferido, autorización |
| `tabla_version` | tipo semanal/diaria, fecha/semana, versión, aprobador, fecha aprobación, huella |
| `cirugia_programada` | paciente, tabla_version, pabellón, bloque, orden, especialidad, duración, cama requerida, `origen_tipo`, `modalidad`, `fecha_indicacion`, `sala_cama`, `codigo_prestacion`, `glosa_amigable`, `lateralidad`, `posicion_quirurgica`, `es_continuacion`, `alergias`, `aislamiento`, `proveedores_externos`, `requisitos_insumos`, insumos especiales, estado |
| `prestacion_fonasa` | `codigo`, `glosa_oficial`, `glosa_amigable`, `duracion_estimada_min`, `recambio_min`, `requiere_fluoroscopia` |
| `cupo` | cirugía de origen, estado; un asignado activo por cupo |
| `compromiso` | paciente, cupo, tipo programado/reemplazo aprobado/citado/reserva, activo; un compromiso activo por paciente |
| `candidato` | cupo, paciente, orden, motivo descarte, disponibilidad condicionada |
| `propuesta_reemplazo` | cupo, candidato, posición aprobada, decisión, motivo rechazo de lista cerrada, responsable |
| `llamada` | paciente, etapa, intento, teléfono, inicio/fin, completa/cortada, versiones guion/protocolo, resultado propuesto/firme, comprensión |
| `evento` | id, fecha, actor/tipo, entidad, estados anterior/nuevo, versión política, datos, idempotencia única, huella anterior |
| `alerta` | llamada, tipo, rol decisor, cita, decisión, responsable, fecha |
| `salto_orden` | cupo, proponente, motivo, conflicto de interés revisado |
| `firma` | acto firmado, persona, rol, fecha |
| `paquete_respaldo` | tipo salida/salto, caso, contenido, huella |
| `usuario`, `rol`, `acceso` | cuenta, rol y lectura de audio/ficha |
| `protocolo_version`, `guion_version`, `regla_version` | contenido, aprobador, vigencia |

## 5. Contratos del agente y API

### 5.1 Herramientas permitidas

| Herramienta | Acción | Restricción | Alcance |
|---|---|---|---|
| `verificar_identidad` | Comparar dos datos; devuelve paciente/representante/tercero. | Nunca revela el dato correcto. | `[D0]` |
| `proponer_resultado` | Propone uno de seis resultados y cita textual. | No cambia estado directamente. | `[D0]` |
| `levantar_alerta_clinica` | Crea alerta con tipo y cita inmediatamente. | No decide mantener/suspender. | `[D0]` |
| `derivar_urgencia` | Registra riesgo grave y avisa inmediatamente. | Según protocolo autorizado. | `[D1]` |
| `registrar_disponibilidad` | Fechas posibles o respuesta a sondeo. | No asigna cupo. | `[D1]` |
| `reagendar_llamada` | Solicita nuevo horario de contacto. | No reprograma cirugía. | `[D1]` |
| `escalar_a_persona` | Deriva caso y motivo. | Sin decisión clínica. | `[D1]` |

Sin herramientas para egresar, suspender, cambiar tabla, saltar orden o consultar otros pacientes. Si extractor y propuesta no coinciden, resultado ambiguo: reintentar/derivar. Las alertas y avisos urgentes no esperan revisión posterior.

### 5.2 Interfaces propuestas

| Operación | Consumidor | Alcance |
|---|---|---|
| `POST /tablas` | Enfermería prequirúrgica / coordinación (Constructor de tabla) | `[D0]` |
| `PATCH /tablas/{id}/cirugias/{cid}` | Enfermería prequirúrgica / coordinación (Constructor de tabla) | `[D0]` |
| `POST /tablas/{id}/auditar` | Enfermería prequirúrgica / coordinación (Pre-flight Linter) | `[D0]` |
| `POST /tablas/importar` | Enfermería prequirúrgica | `[D1]` |
| `POST /tablas/{id}/aprobar` (semanal o diaria) | Jefatura de pabellón | `[D0]` |
| `POST /cirugias/{id}/fuera-de-tabla` | Jefatura de pabellón / coordinación | `[D0]` |
| `POST /cirugias/{id}/resultado-real` | Registro postoperatorio | `[P]` |
| `POST /llamadas/salientes` | Orquestador / coordinación (llamada real Twilio + ElevenLabs Agents) | `[D0]` |
| `GET /api/agente/stream` | Monitor del Agente en Vivo (SSE o polling cada 1–2 s) | `[D0]` |
| `POST /llamadas/entrantes` | Proveedor de telefonía | `[P]` |
| `POST /voz/eventos` | Proveedor de voz; firma verificada | `[D0]` |
| `POST /herramientas/{nombre}` | Agente; credencial por sesión | `[D0]` / `[D1]` |
| `GET /reunion-diaria/{fecha}` | Participantes autorizados | `[D0]` |
| `POST /propuestas/{id}/decision` | Jefatura de pabellón | `[D0]` |
| `POST /alertas/{id}/decision` | Rol decisor | `[D0]` |
| `POST /saltos-orden` | Jefatura de especialidad | `[P]` |
| `POST /saltos-orden/{id}/firmar` | Pabellón; subdirección si conflicto | `[P]` |
| `POST /propuestas-tardias/{id}/decision` | Jefatura especialidad; aviso a pabellón | `[P]` |
| `GET /linea-de-tiempo?cupo=` | Usuarios según rol; auditor | `[D0]` |
| `GET /respaldos/{id}` | Gestión de lista; auditor | `[P]` |

Rutas de referencia, no contrato definitivo. Los esquemas Zod, contratos de API y payloads de eventos están definidos en [master/01-datos-y-contratos.md](master/01-datos-y-contratos.md), y el dataset sintético de ejemplo en [tabla_quirurgica_demo.json](data/tabla_quirurgica_demo.json).

## 6. Permisos

| Rol | Tabla | Alertas | Salida de lista | Salto orden | Audio |
|---|---|---|---|---|---|
| Jefatura pabellón | Aprueba y registra reemplazos/suplentes | No | No | Segunda firma | Por incidente |
| Jefatura especialidad | Propone; aprueba tardías | Indicación quirúrgica | No | Primera firma | Su especialidad |
| Enfermería prequirúrgica | Propone | Asignadas por protocolo | Llamada humana | No | Su cartera |
| Anestesia | Bloquea por no apto | Clínicas | No | No | Alertas clínicas |
| Supervisora | Lee | Recibe avisos | No | No | No |
| Gestión lista espera | No | No | Firma | No | Salidas |
| Subdirección médica | Lee | No | No | Firma adicional por conflicto | Por incidente |
| Administrador técnico | No | No | No | No | Ninguno |
| Auditor | Lectura | Lectura | Lectura | Lectura | Bajo requerimiento |
| Agente/orquestador | Estados y citación aprobada | Crea | Borrador | No | Escribe, sin lectura ajena |

Acceso de emergencia: elevación temporal con motivo, aviso a jefatura y revisión posterior. Permisos de producción requieren validación institucional; demo con usuarios de prueba.

## 7. Secuencias principales

```mermaid
sequenceDiagram
    participant O as Orquestador
    participant V as Twilio + ElevenLabs Agents
    participant MON as Monitor en Vivo (GET /api/agente/stream)
    participant P as Paciente
    participant E as DeepSeek V4.1 Flash + Zod
    participant R as Eventos (Postgres)
    O->>O: Releer tabla vigente (y estado vital en P)
    O->>V: Iniciar sesión con contexto mínimo [D0]
    V-->>MON: Estado de llamada y transcripción en vivo
    V->>P: Identificar prestador, automatización y grabación
    P->>V: Datos de identidad
    V->>O: verificar_identidad [D0]
    V->>P: Fecha, lugar e indicaciones autorizadas
    P->>V: Repetición y respuesta
    V->>O: proponer_resultado + cita [D0]
    V->>P: Leer resultado y despedida
    O->>E: Transcripción completa
    E->>O: Formulario validado (Zod + RNF-01)
    O->>O: Aplicar transición solo si coincide
    O->>R: Registrar evento append-only (y huella en P)
```

```mermaid
sequenceDiagram
    participant O as Orquestador
    participant M as Motor RF-21
    participant V as Agente de voz
    participant C as Candidato
    participant J as Reunión diaria / Bandeja
    O->>M: Cupo en riesgo [D0]
    M->>O: Candidatos compatibles ordenados y descartes motivados
    opt [D1] Sondeo condicionado
        O->>V: Sondeo condicionado
        V->>C: Consultar disponibilidad sin prometer cupo
        C->>V: Respuesta
        V->>O: registrar_disponibilidad
    end
    O->>J: Informe / Bandeja de candidatos compatibles [D0]
    J->>O: Aprobación en 1 clic (reemplazo/suplentes; rechazos con motivo)
    O->>O: Reservar compromiso (SELECT FOR UPDATE) [D0]
    O->>V: Citar aprobado [D0]
    V->>C: Fecha, hora, lugar e indicaciones
    opt [P] Cascada de suplentes
        O->>O: Si vence plazo sin contacto, citar siguiente suplente aprobado
    end
```

## 8. Concurrencia, fallos y seguridad

- Asignación transaccional con comprobación de estado anterior; restricción de un asignado activo por cupo y un compromiso activo por paciente. Candidatos ya programados, en reserva o aprobados para otro cupo se descartan.
- Confirmación tardía del original y aprobación de reemplazo compiten en la misma transacción; no pueden ganar ambas. Sondeo no compromete un cupo; citación secuencial según aprobación.
- Clave de idempotencia para llamadas, eventos, herramientas y asignaciones (H-008). Releer tabla antes de marcar (RF-08).
- Llamada cortada: intento incompleto, sin resultado firme; conservar alertas y avisos de urgencia, reintentar.
- Fallo de proveedor: congelar campañas y producir lista manual; caída de plataforma: respaldo diario de 48 h (RF-34, RNF-12) [P].
- Identidad antes de revelar cirugía; tercero no modifica estado. Postergación con comprobante por otro canal [P] y posibilidad de revertir antes de aprobación.
- Contexto por sesión mínimo, sin RUN, ficha, diagnóstico ni datos de otros pacientes. Proveedores pueden procesar datos sensibles expresados durante conversación: acuerdos, retención y ubicación requieren revisión [P].
- Salida cerrada validada por esquema, respuestas clínicas exclusivamente desde protocolo aprobado. Ante manipulación del guion, terminar/derivar y registrar alerta. Secretos fuera del código; verificar firma de eventos de voz.
- Almacenamiento de audio/transcripción y acceso por rol, registro de reproducción, respaldo vinculado a ficha según acuerdo institucional [P].
- Carga propuesta: 3,1 cirugías/pabellón/día (EV-027), 10 pabellones, 155 cirugías/semana, 600–950 intentos/semana con 4–6 contactos; concurrencia de 10 llamadas como hipótesis a medir, no capacidad comprobada.

### 8.1 Estándares SWE y estrategia de pruebas [D]

- **Tipado estricto y contratos en bordes:** TypeScript `strict: true` en todo el monolito modular y validación de esquemas **Zod** en todos los boundaries externos (webhooks de ElevenLabs/Twilio, salidas JSON de DeepSeek V4.1 Flash, formularios del Constructor y Route Handlers).
- **Pruebas unitarias deterministas en `domain/`:**
  - Ejecución del **Pre-flight Linter (`RF-01b`)** sobre los 21 casos reales anonimizados de [tabla_quirurgica_demo.json](data/tabla_quirurgica_demo.json) verificando detección de `SALA-CAMA` faltante, alergias/RAM en texto libre, lateralidad cruzada, aislamiento, fluoroscopía e implantes externos.
  - Reglas puras de compatibilidad y elegibilidad de reemplazos (`RF-21`) y verificación de cero confirmaciones falsas ante ambigüedad, negativa o llamada cortada (`RNF-01`).
- **Pruebas de concurrencia contra Postgres (`EXP-005`):** doble clic en aprobación, reintento idempotente con misma clave y dos candidatos compitiendo por un mismo cupo en transacción concurrente (garantizando un único asignado activo por cupo y un único compromiso activo por paciente).
- **Pruebas reales de telefonía (`EXP-004`):** 5 llamadas salientes reales vía ElevenLabs Agents + Twilio (con fallback WebRTC) midiendo captura completa de campos y latencia `< 1,5 s`.

## 9. Requisitos no funcionales

IDs originales preservados. Objetivos y cumplimiento requieren verificación; requisitos de producción no se dan por satisfechos en demo.

| ID | Requisito |
|---|---|
| RNF-01 | Cero confirmaciones falsas en conjunto de prueba: ambigüedad, negativa o llamada cortada nunca confirman. |
| RNF-02 | Cero consejos clínicos fuera de protocolo en conjunto de prueba. |
| RNF-03 | Los proveedores de voz y modelo oyen o leen la conversación completa y reciben solo el contexto mínimo de esa llamada; tratarlos como encargados de datos de salud. Nunca RUN, ficha, diagnóstico ni datos de otros pacientes. |
| RNF-04 | Contratos sin retención/entrenamiento, almacenamiento proveedor desactivado y ubicación acordada; el hospital es el responsable de los datos. |
| RNF-05 | Cifrado tránsito/reposo y MFA humano. |
| RNF-06 | Salida estructurada validada; sin acciones libres del modelo. |
| RNF-07 | Pruebas de manipulación por voz y anomalías. |
| RNF-08 | Eventos append-only, cadena de huellas verificable; sin edición/borrado por cuentas operacionales. |
| RNF-09 | Reconstrucción de decisión en menos de 5 min (meta). |
| RNF-10 | Retención aprobada por tipo de respaldo y bloqueo de borrado por reclamo/sumario (EV-023/034). |
| RNF-11 | 99,5% disponibilidad en horario de llamadas (meta). |
| RNF-12 | Fallback manual próximas 48 h en menos de 15 min ante caída de proveedor (meta); si cae la plataforma, copia diaria RF-34; incorporar acciones manuales al registro. |
| RNF-13 | Latencia de respuesta p95 inferior a 1,5 s (meta). |
| RNF-14 | 10 llamadas simultáneas/hospital, ampliable (estimación). |
| RNF-15 | Idempotencia sin duplicación de llamadas/eventos/asignaciones. |
| RNF-16 | Alternativa humana sin pérdida de lugar; sin penalización por rechazar aviso corto u horario tarde. |
| RNF-17 | Conjunto de pruebas de casos borde previo a cambiar guion/protocolo/modelo. |
| RNF-18 | Protocolo, guiones, prioridad y tipos de alerta versionados como datos. |
| RNF-19 | Observabilidad de métricas/errores/costos sin datos personales. |
| RNF-20 | Marco normativo referenciado: leyes 19.628, 20.584, 21.719, ciberseguridad, Circular 711/2023 y MINSAL; alcance y cumplimiento por validar jurídicamente. |
| RNF-21 | Medir costo por cirugía gestionada, sin objetivo aún. |
| RNF-22 | Sustituir proveedores de voz/modelo sin tocar orquestador. |

RNF-20 es orientación general, no asesoría legal. H-010 (registro de dispositivo) y H-011 (aceptabilidad de ofrecer cupos) siguen sin revisión jurídica; ver [domain.md](discovery/domain.md#7-hipótesis-operacionales-y-regulatorias-pendientes).

## 10. Despliegue y alcance técnico

> **Primer paso crítico antes de codear (`[D0]`):**
> 1. **Pre-chequeo de Twilio:** verificar que la cuenta **no esté en modo Trial** y tenga habilitado el destino **`+56` (Chile)** para llamadas salientes reales.
> 2. **URL HTTPS pública:** levantar túnel/despliegue con HTTPS público (p. ej. Vercel Preview o túnel ngrok/Cloudflare) antes de probar webhooks de Twilio y ElevenLabs Agents.

| Dimensión | `[D0]` Core indispensable | `[D1]` Extras si queda tiempo | Piloto `[P]` / Hoja de ruta `[H]` |
|---|---|---|---|
| Datos | Seed 21 casos (`docs/data/tabla_quirurgica_demo.json`) + Constructor simple (`Fuera de tabla` + candado lateralidad) | Importador CSV libre | Reales bajo convenio / HL7 FHIR (`[H]`) |
| Voz | **Teléfono real Twilio + ElevenLabs Agents** con **3 herramientas core** (`verificar_identidad`, `proponer_resultado`, `levantar_alerta_clinica`) y disparo manual | Fallback WebRTC en UI, sondeo telefónico al candidato, 4 herramientas extra | SIP con operador chileno (`[P]`), llamadas entrantes (`[P]`) |
| Aplicación | Monolito modular Next.js (App Router) + TS `strict` + Zod con URL HTTPS pública y **Monitor del Agente en Vivo** (`GET /api/agente/stream`) | Informe diario exportable, reversión en panel ante reaparición del original (`RF-27` `[D1]`) | API, worker/Planificador y panel separados (`[P]`) |
| Base | Postgres administrado (Neon/Supabase) + **Drizzle ORM** (`SELECT ... FOR UPDATE`, índices parciales `WHERE activo = true`) | — | Postgres respaldado, ubicación acordada (`[P]`) |
| Modelo | **DeepSeek V4.1 Flash** (API OpenAI-compatible + Zod; Custom LLM en vivo si `EXP-004 < 1,5 s`, o backend extractor) | — | Verificador 2º modelo (`[P]`), contrato sin retención (`RNF-04`, `RNF-22`) |
| Mensajes | No | No | SMS/WhatsApp sin datos de salud (`[P]`) |
| Identidad | Selector de rol simulado en demo | — | Cuentas personales, Clave Única y MFA (`[P]`) |
| Reuniones | Bandeja + reemplazo 1 clic transaccional (`EXP-005`) + línea de tiempo y 4 KPIs | — | Informe para reuniones semanal/diaria y cascada automática (`[P]`) |

**Fuera de alcance MVP `[D0]`/`[D1]` (diferido a `[P]` / `[H]`):**
- Identidad y seguridad productiva: Clave Única, MFA real, RBAC estricto (`RF-40`), alarmas antifraude (`RF-41`).
- Integraciones externas institucionales: Registro Civil (`RF-09`), HL7 FHIR / HIS, troncal SIP / Subtel.
- Canales diferidos: llamadas entrantes reales (`RF-10`), WhatsApp/SMS reales (`RF-11`).
- Control y cumplimiento avanzado: verificador posterior con segundo modelo (`RF-43`), hash-chain criptográfico y Object Lock WORM (`RF-37`, `RNF-08`, `RNF-10`), doble firma de Subdirección Médica (`RF-39`), paquetes firmados NT 118 (`RF-38`).
- Operación multi-día y resiliencia productiva: Planificador / cron multi-día (`RF-05`, `RF-07`), cascada automática de suplentes (`RF-25`), ratificación masiva (`RF-26`), aviso automático sin datos de salud por SMS/WhatsApp ante reaparición del original (`RF-27` `[P]`; la reversión en panel es `[D1]`), copia offline 48 h y circuit breaker (`RF-34`, `RNF-12`).

Hoja de ruta original: integración hospitalaria directa, Registro Civil y nómina funcionaria, varios hospitales en red y modelo de riesgo para ordenar llamadas. No convertirlos en dependencias de la demo.

**Decisiones cerradas para programar `[D0]`:**
- **Stack técnico:** Next.js (App Router) + TypeScript `strict` + Postgres (Neon/Supabase) + **Drizzle ORM** + Zod.
- **Voz y modelo:** Twilio + ElevenLabs Agents saliente real (3 herramientas core en `[D0]`) y DeepSeek V4.1 Flash detrás de `LlmExtractorAdapter`.
- **Contratos y esquema exacto:** ver los 5 contratos Zod y el esquema SQL/Drizzle en [`master/01-datos-y-contratos.md`](master/01-datos-y-contratos.md).
- **Estrategia de entrada:** **Núcleo Común → Piloto CMA Privada → Escala Hospital Público** (el piloto privado valida voz, prevención prequirúrgica y control de insumos/prestaciones sin extrapolar la lista única pública).

Pruebas `EXP-004` y `EXP-005` en [product.md](product.md#61-criterios-de-aceptación-técnica-del-mvp-demo-d).

**Trazabilidad:** [producto](product.md) · [maestro de ejecución](master/README.md) · [evidencias EV](discovery/evidencias.csv) · [hipótesis H](discovery/domain.md#7-hipótesis-operacionales-y-regulatorias-pendientes) · [experimentos EXP](product.md#6-validación-y-medición) · [diagramas](diagrams/).
