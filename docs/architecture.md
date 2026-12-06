# Pabellón Lleno — Arquitectura

**Estado:** propuesta por confirmar · 2026-12-05. Derivado de la especificación v2 ([origen inmutable](https://github.com/ba-hc/hackinfrafuturo/blob/36a6215deb087cfa4587a9e19131ac4252cbc2fb/docs/spec/especificacion_sistema.md)). Complementa [product.md](product.md): actores, flujo funcional, requisitos RF, historias HU y alcance [D] demo / [P] piloto / [H] hoja de ruta. No implica que estas capacidades estén implementadas.

## Diagramas de referencia

| Diagrama | Archivo definitivo | Origen | Estado |
|---|---|---|---|
| Arquitectura de software | `docs/diagrams/system-architecture.svg` | `docs/spec/arquitectura.svg` | Vigente; copia idéntica. |
| Flujo de coordinación quirúrgica | `docs/diagrams/surgical-coordination-workflow.svg` | `docs/spec/flujo_definitivo.svg` | Vigente; referencia E0–E11. |
| Flujo agéntico anterior | `docs/diagrams/legacy-agent-workflow.svg` | `docs/spec/flujo_agentico.svg` | **Histórico.** Proponía una sola aprobación semanal y reasignación directa; no es la especificación vigente y no debe usarse para implementar. |

Las copias con los nombres definitivos ya están en `docs/diagrams/`; los originales se conservan sin cambios en `docs/spec/` hasta que el equipo confirme la limpieza. Las copias tienen el mismo contenido que los originales. La especificación original conserva enlaces a `.png`; no se modifica, y esta tabla es la referencia vigente para diagramas.

## 1. Principios y decisiones

- El modelo conversa y propone datos estructurados; el código aplica reglas y transiciones; las personas autorizan decisiones clínicas y cambios de programación.
- Un agente de voz con guiones versionados; orquestador determinista y motor de reglas puro. Evitar coordinación entre LLM innecesaria.
- Mínimo privilegio: herramientas acotadas, sin facultad de suspender, egresar, reasignar o alterar prioridades.
- Eventos append-only; correcciones mediante nuevos eventos. Operaciones idempotentes.
- Adaptadores para voz, telefonía y modelo; CSV antes que integración hospitalaria directa.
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

La vista de contexto está en `docs/diagrams/system-architecture.svg` (origen: `docs/spec/arquitectura.svg`).

```mermaid
flowchart LR
    PAC[Paciente] <-->|voz| VOZ[Telefonía / proveedor de voz]
    VOZ <-->|herramientas acotadas| API[Plataforma Pabellón Lleno]
    API -->|contexto mínimo| LLM[Modelo de lenguaje]
    API --> MSG[Mensajería P] --> PAC
    HOSP[Sistema hospitalario] -->|CSV D| API
    RC[Registro Civil] -.->|futuro| API
    PER[Personal autorizado] <-->|panel| API
    AUD[Auditor] -->|solo lectura| API
```

| Componente | Responsabilidad | Tecnología propuesta |
|---|---|---|
| Panel web | Bandejas por rol, informe de reunión, aprobaciones, línea de tiempo. | Next.js |
| API | Entrada única, autenticación, permisos y validación. | Next.js o FastAPI; pendiente de elegir |
| Orquestador | Estados de cirugía y cupo, próxima acción; sin modelo. | Código propio / Postgres |
| Motor de reglas | Elegibilidad y orden reproducibles; motivo de descarte. | Función pura |
| Planificador | Campañas, ventanas, prioridad de llamada y reintentos. | Cola sobre Postgres |
| Adaptador de voz | Inicia sesiones, recibe eventos, contexto mínimo y herramientas. | ElevenLabs Agents; Twilio o SIP |
| Herramientas | Operaciones internas permitidas al agente. | Endpoints internos |
| Extractor | Transcripción completa a formulario cerrado y cita textual. | Claude `claude-opus-5-5`, salida estructurada, API directa (modelo propuesto; disponibilidad sin verificar) |
| Validador | Esquema, estado y coincidencia entre propuesta y extracción. | Código determinista |
| Verificador posterior | Compara transcripción, registro y guion; discrepancias. | Segundo modelo [P] |
| Registro de eventos | Append-only, cadena de huellas. | Postgres |
| Almacén de audio | Audio/transcripción, integridad y retención. | Objetos con bloqueo de borrado [P] |
| Servicio de respaldo | Paquetes de salida de lista y salto de orden. | Código propio [P] |
| Notificaciones | Avisos sin datos de salud, comprobantes. | SMS / WhatsApp Business [P] |
| Identidad | Cuentas personales, roles, MFA y accesos. | Proveedor de identidad; Clave Única propuesta para piloto |
| Integraciones | Archivos; futura conexión hospitalaria y estado vital. | CSV [D], HL7 FHIR [H] |
| Observabilidad | Métricas, errores y costos sin datos personales. | Trazas/paneles |

```mermaid
flowchart TB
    WEB[Panel web] --> API[API]
    API --> ORQ[Orquestador]
    ORQ --> REG[Motor de reglas]
    ORQ --> PLAN[Planificador]
    PLAN --> VOZ[Adaptador de voz]
    VOZ --> HER[Herramientas] --> ORQ
    VOZ --> EXT[Extractor] --> VAL[Validador] --> ORQ
    ORQ --> EVT[(Eventos)]
    VOZ --> AUDIO[(Audio/transcripción)]
    EVT --> VER[Verificador posterior]
    EVT --> RES[Servicio de respaldo]
    ORQ --> NOT[Notificaciones]
    API --> IAM[Identidad y permisos]
```

## 3. Estados del dominio

La cirugía programada de un paciente y el cupo son entidades independientes. Aplicar el workflow y la autoridad definidos en [product.md](product.md), especialmente las reglas de reaparición del original y aprobación de reemplazos.

### 3.1 Cirugía

```mermaid
stateDiagram-v2
    [*] --> Programada
    Programada --> EnContacto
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
- **Pendiente del diagrama original:** precisar transición de reversión de `Postergada` antes de aprobar reemplazo, permitida por el flujo funcional; no cambiar unilateralmente el contrato.

### 3.2 Cupo

```mermaid
stateDiagram-v2
    [*] --> Ocupado
    Ocupado --> EnRiesgo
    EnRiesgo --> EnSondeo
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
| `paciente` | id interno, RUN cifrado, nombre/social, nacimiento, comuna, GES, exclusiones de reserva, aviso corto, funcionario/familiar, medicamentos sujetos a protocolo, estado vital y revisión |
| `contacto` | paciente, teléfono, tipo titular/cuidador/representante, horario preferido, autorización |
| `tabla_version` | tipo semanal/diaria, fecha/semana, versión, aprobador, fecha aprobación, huella |
| `cirugia_programada` | paciente, tabla_version, pabellón, bloque, orden, especialidad, duración, cama requerida, insumos especiales, estado |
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

| Herramienta | Acción | Restricción |
|---|---|---|
| `verificar_identidad` | Comparar dos datos; devuelve paciente/representante/tercero. | Nunca revela el dato correcto. |
| `proponer_resultado` | Propone uno de seis resultados y cita textual. | No cambia estado directamente. |
| `levantar_alerta_clinica` | Crea alerta con tipo y cita inmediatamente. | No decide mantener/suspender. |
| `derivar_urgencia` | Registra riesgo grave y avisa inmediatamente. | Según protocolo autorizado. |
| `registrar_disponibilidad` | Fechas posibles o respuesta a sondeo. | No asigna cupo. |
| `reagendar_llamada` | Solicita nuevo horario de contacto. | No reprograma cirugía. |
| `escalar_a_persona` | Deriva caso y motivo. | Sin decisión clínica. |

Sin herramientas para egresar, suspender, cambiar tabla, saltar orden o consultar otros pacientes. Si extractor y propuesta no coinciden, resultado ambiguo: reintentar/derivar. Las alertas y avisos urgentes no esperan revisión posterior.

### 5.2 Interfaces propuestas

| Operación | Consumidor |
|---|---|
| `POST /tablas/importar` | Enfermería prequirúrgica |
| `POST /tablas/{id}/aprobar` (semanal o diaria) | Jefatura de pabellón |
| `POST /voz/eventos` | Proveedor de voz; firma verificada |
| `POST /herramientas/{nombre}` | Agente; credencial por sesión |
| `GET /reunion-diaria/{fecha}` | Participantes autorizados |
| `POST /propuestas/{id}/decision` | Jefatura de pabellón |
| `POST /alertas/{id}/decision` | Rol decisor |
| `POST /saltos-orden` | Jefatura de especialidad |
| `POST /saltos-orden/{id}/firmar` | Pabellón; subdirección si conflicto |
| `POST /propuestas-tardias/{id}/decision` | Jefatura especialidad; aviso a pabellón |
| `GET /linea-de-tiempo?cupo=` | Usuarios según rol; auditor |
| `GET /respaldos/{id}` | Gestión de lista; auditor |

Rutas de referencia, no contrato definitivo. Faltan esquemas de petición/respuesta, errores, eventos y fixtures compartidos para desarrollo paralelo.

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
    participant V as Agente de voz
    participant P as Paciente
    participant E as Extractor/validador
    participant R as Eventos
    O->>O: Releer tabla vigente y estado vital según alcance
    O->>V: Iniciar sesión con contexto mínimo
    V->>P: Identificar prestador, automatización y grabación
    P->>V: Datos de identidad
    V->>O: verificar_identidad
    V->>P: Fecha, lugar e indicaciones autorizadas
    P->>V: Repetición y respuesta
    V->>O: proponer_resultado + cita
    V->>P: Leer resultado y despedida
    O->>E: Transcripción completa
    E->>O: Formulario validado
    O->>O: Aplicar transición solo si coincide
    O->>R: Registrar evento y huella según alcance
```

```mermaid
sequenceDiagram
    participant O as Orquestador
    participant M as Motor de reglas
    participant V as Agente de voz
    participant C as Candidato
    participant J as Reunión diaria
    O->>M: Cupo en riesgo
    M->>O: Candidatos ordenados y descartes motivados
    O->>V: Sondeo condicionado
    V->>C: Consultar disponibilidad sin prometer cupo
    C->>V: Respuesta
    V->>O: registrar_disponibilidad
    O->>J: Informe de candidatos dispuestos
    J->>O: Aprobar reemplazo/suplentes; rechazos con motivo
    O->>O: Reservar compromiso de forma transaccional
    O->>V: Citar aprobado
    V->>C: Fecha, hora, lugar e indicaciones
    O->>O: Si vence plazo sin contacto, siguiente suplente aprobado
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

| Dimensión | Demo [D] | Piloto [P] |
|---|---|---|
| Datos | Sintéticos | Reales bajo convenio |
| Voz | ElevenLabs Agents en navegador; salida Twilio opcional | SIP con operador chileno y numeración conforme a norma |
| Aplicación | Una aplicación con URL pública | API, worker y panel separados |
| Base | Postgres administrado | Postgres respaldado, ubicación acordada |
| Modelo | Claude propuesto, salida estructurada | Modelo evaluado y contrato sin retención |
| Mensajes | No | SMS/WhatsApp sin datos de salud |
| Identidad | Usuarios de prueba por rol | Cuentas personales y MFA |
| Reuniones | Simuladas en panel | Informe para reuniones semanal/diaria |

Hoja de ruta original: integración hospitalaria directa, Registro Civil y nómina funcionaria, varios hospitales en red y modelo de riesgo para ordenar llamadas. No convertirlos en dependencias de la demo.

**Decisiones pendientes antes de programar:** stack API (Next.js/FastAPI), proveedor Postgres, modelo disponible, configuración ElevenLabs, recorte de RF [D], contratos compartidos y ownership. Agregar la decisión de segmento de entrada (CMA privada u hospital público), porque cambia ventanas, roles y reglas locales; ver [product.md](product.md#1-producto-y-límites). Pruebas EXP-004 y EXP-005 en [product.md](product.md#61-criterios-de-aceptación-técnica-del-mvp-demo-d).

**Trazabilidad:** [evidencias EV](discovery/evidencias.csv) · [hipótesis H](discovery/domain.md#7-hipótesis-operacionales-y-regulatorias-pendientes) · [experimentos EXP](product.md#6-validación-y-medición) · [diagramas](architecture.md#diagramas-de-referencia) · [especificación v2](https://github.com/ba-hc/hackinfrafuturo/blob/36a6215deb087cfa4587a9e19131ac4252cbc2fb/docs/spec/especificacion_sistema.md).
