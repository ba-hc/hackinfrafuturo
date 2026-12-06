# Fase 1 — Datos, Esquema Drizzle y Contratos Zod

> **Objetivo:** Dejar la base Postgres lista con integridad transaccional (`EXP-005`), los 5 contratos Zod de entrada/salida cerrados y el dataset de `21` cirugías cargado de forma idempotente.

Fuente de datos: [tabla_quirurgica_demo.json](../data/tabla_quirurgica_demo.json) · Referencia conceptual: [architecture.md](../architecture.md#4-modelo-de-datos-conceptual).

---

## 1. Esquema Drizzle ORM / Postgres (`src/adapters/db/schema.ts`)

Copia este esquema completo en `src/adapters/db/schema.ts`. Incluye las 11 tablas requeridas más los **índices únicos parciales (`WHERE activo = true`)** en `compromiso` (regla `RF-23`: máximo 1 paciente activo por cupo y 1 compromiso activo por paciente) y `idempotency_key` única en `evento` (`EXP-005`).

```typescript
import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// 1. Pacientes (sin datos sensibles innecesarios en logs)
export const paciente = pgTable("paciente", {
  id: uuid("id").defaultRandom().primaryKey(),
  rutSintetico: text("rut_sintetico").notNull().unique(),
  numeroFicha: text("numero_ficha").notNull(),
  nombre: text("nombre").notNull(),
  edad: integer("edad").notNull(),
  fechaNacimiento: text("fecha_nacimiento"), // YYYY-MM-DD (2do dato de verificación)
  requiereRepresentante: boolean("requiere_representante").notNull().default(false),
  estadoVital: text("estado_vital").notNull().default("vivo"), // vivo | fallecido_informado
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// 2. Contactos autorizados (titular, cuidador o representante legal)
export const contacto = pgTable("contacto", {
  id: uuid("id").defaultRandom().primaryKey(),
  pacienteId: uuid("paciente_id")
    .notNull()
    .references(() => paciente.id, { onDelete: "cascade" }),
  telefono: text("telefono").notNull(), // formato E.164
  tipo: text("tipo").notNull(), // titular | representante | cuidador
  nombreContacto: text("nombre_contacto"),
  parentesco: text("parentesco"),
  autorizado: boolean("autorizado").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// 3. Catálogo FONASA (12 códigos del demo)
export const prestacionFonasa = pgTable("prestacion_fonasa", {
  codigo: text("codigo").primaryKey(),
  glosaOficial: text("glosa_oficial").notNull(),
  glosaPacienteAmigable: text("glosa_paciente_amigable").notNull(),
  duracionEstimadaMin: integer("duracion_estimada_min").notNull(),
  recambioMin: integer("recambio_min").notNull(),
  requiereFluoroscopiaHabitual: boolean("requiere_fluoroscopia_habitual").notNull().default(false),
});

// 4. Tabla quirúrgica (versión de trabajo / publicada)
export const tablaQuirurgica = pgTable("tabla_quirurgica", {
  id: uuid("id").defaultRandom().primaryKey(),
  hospital: text("hospital").notNull(),
  pabellon: text("pabellon").notNull(),
  fechaTabla: text("fecha_tabla").notNull(), // YYYY-MM-DD
  estado: text("estado").notNull().default("borrador"), // borrador | auditada | publicada
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// 5. Cirugías programadas (21 en el demo)
export const cirugiaProgramada = pgTable(
  "cirugia_programada",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    codigoDemo: text("codigo_demo").notNull().unique(), // ej. Q01-01 .. Q06-02
    tablaId: uuid("tabla_id")
      .notNull()
      .references(() => tablaQuirurgica.id, { onDelete: "cascade" }),
    pacienteId: uuid("paciente_id")
      .notNull()
      .references(() => paciente.id),
    codigoPrestacion: text("codigo_prestacion")
      .notNull()
      .references(() => prestacionFonasa.codigo),
    quirofano: text("quirofano").notNull(), // Q01..Q06
    hora: text("hora").notNull(), // HH:mm
    anestesista: text("anestesista").notNull(),
    cambioAnestesista: text("cambio_anestesista"),
    esContinuacion: boolean("es_continuacion").notNull().default(false),
    salaCama: text("sala_cama").notNull().default(""),
    origenRaw: text("origen_raw").notNull(),
    origenTipo: text("origen_tipo").notNull(), // HOSPITALIZADO | LEQ_URGENCIA | LEQ_URGENCIA_DIFERIDA | LEQ_GES | LEQ_ONCOLOGICO
    modalidad: text("modalidad").notNull(), // HOSP | CMA | CMH
    fechaIndicacion: text("fecha_indicacion"), // YYYY-MM-DD | null
    carrilContacto: text("carril_contacto").notNull().default("intrahospitalario"), // intrahospitalario | electivo | fast_track
    diagnostico: text("diagnostico").notNull(),
    prestacionTexto: text("prestacion_texto").notNull(),
    glosaPacienteAmigable: text("glosa_paciente_amigable").notNull(),
    cirujanos: text("cirujanos").notNull(),
    insumosRaw: text("insumos_raw").notNull(),
    posicionQuirurgica: text("posicion_quirurgica").notNull(),
    proveedoresExternos: jsonb("proveedores_externos").$type<string[]>().notNull().default([]),
    requiereFluoroscopia: boolean("requiere_fluoroscopia").notNull().default(false),
    anotacionesPapel: jsonb("anotaciones_papel").$type<string[]>().notNull().default([]),
    medicamentosSuspension: jsonb("medicamentos_suspension").$type<string[]>().notNull().default([]),
    esFueraDeTabla: boolean("es_fuera_de_tabla").notNull().default(false),
    checklistHospitalizadoOk: boolean("checklist_hospitalizado_ok").notNull().default(false),
    estado: text("estado").notNull().default("Programada"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_cirugia_tabla_quirofano").on(t.tablaId, t.quirofano, t.hora)]
);

// 6. Cupo quirúrgico (entidad independiente de la cirugía original)
export const cupo = pgTable("cupo", {
  id: uuid("id").defaultRandom().primaryKey(),
  cirugiaOrigenId: uuid("cirugia_origen_id")
    .notNull()
    .unique()
    .references(() => cirugiaProgramada.id, { onDelete: "cascade" }),
  quirofano: text("quirofano").notNull(),
  hora: text("hora").notNull(),
  estado: text("estado").notNull().default("Ocupado"), // Ocupado | EnRiesgo | EnSondeo | Propuesto | Aprobado | Citado | SinCandidatos | Vacio | Anulado | Operado
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// 7. Compromiso activo (GARANTÍA ANTI-DOBLE ASIGNACIÓN EXP-005 / RF-23)
export const compromiso = pgTable(
  "compromiso",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    cupoId: uuid("cupo_id")
      .notNull()
      .references(() => cupo.id, { onDelete: "cascade" }),
    pacienteId: uuid("paciente_id")
      .notNull()
      .references(() => paciente.id),
    tipo: text("tipo").notNull(), // programado | reemplazo_aprobado | citado | reserva
    activo: boolean("activo").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uq_compromiso_cupo_activo")
      .on(t.cupoId)
      .where(sql`${t.activo} = true`),
    uniqueIndex("uq_compromiso_paciente_activo")
      .on(t.pacienteId)
      .where(sql`${t.activo} = true`),
  ]
);

// 8. Candidatos de reemplazo por cupo en riesgo
export const candidato = pgTable("candidato", {
  id: uuid("id").defaultRandom().primaryKey(),
  codigoDemo: text("codigo_demo").notNull().unique(), // CAND-01..CAND-04
  cupoId: uuid("cupo_id")
    .notNull()
    .references(() => cupo.id, { onDelete: "cascade" }),
  pacienteId: uuid("paciente_id")
    .notNull()
    .references(() => paciente.id),
  codigoPrestacion: text("codigo_prestacion")
    .notNull()
    .references(() => prestacionFonasa.codigo),
  insumoRequerido: text("insumo_requerido").notNull(),
  orden: integer("orden").notNull(),
  elegible: boolean("elegible").notNull(),
  motivoDescarte: text("motivo_descarte"),
  disponibilidadCondicionada: text("disponibilidad_condicionada").default("pendiente"), // pendiente | disponible | no_disponible
  estadoPropuesta: text("estado_propuesta").notNull().default("propuesto"), // propuesto | aprobado | rechazado | citado
  motivoRechazoListaCerrada: text("motivo_rechazo_lista_cerrada"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// 9. Llamadas salientes (ElevenLabs + Twilio)
export const llamada = pgTable("llamada", {
  id: uuid("id").defaultRandom().primaryKey(),
  cirugiaId: uuid("cirugia_id")
    .notNull()
    .references(() => cirugiaProgramada.id, { onDelete: "cascade" }),
  pacienteId: uuid("paciente_id")
    .notNull()
    .references(() => paciente.id),
  telefonoDestino: text("telefono_destino").notNull(),
  proveedor: text("proveedor").notNull().default("elevenlabs_twilio"),
  externalCallId: text("external_call_id").unique(), // conversation_id / call_sid
  estado: text("estado").notNull().default("iniciada"), // iniciada | en_curso | completada | cortada | fallida
  identidadVerificada: text("identidad_verificada"), // paciente | representante | tercero | fallida
  resultadoPropuesto: text("resultado_propuesto"),
  resultadoFirme: text("resultado_firme"),
  citaTextual: text("cita_textual"),
  transcripcion: text("transcripcion"),
  extraccionJson: jsonb("extraccion_json"),
  latenciaExtraccionMs: integer("latencia_extraccion_ms"),
  iniciadaEn: timestamp("iniciada_en", { withTimezone: true }).defaultNow().notNull(),
  finalizadaEn: timestamp("finalizada_en", { withTimezone: true }),
});

// 10. Alertas clínicas / operativas
export const alerta = pgTable("alerta", {
  id: uuid("id").defaultRandom().primaryKey(),
  cirugiaId: uuid("cirugia_id")
    .notNull()
    .references(() => cirugiaProgramada.id, { onDelete: "cascade" }),
  llamadaId: uuid("llamada_id").references(() => llamada.id),
  origen: text("origen").notNull(), // preflight | voz_agente | manual
  codigoRegla: text("codigo_regla").notNull(),
  severidad: text("severidad").notNull(), // bloqueante | advertencia | urgente
  rolDecisor: text("rol_decisor").notNull(), // enfermeria | anestesia | jefatura_pabellon
  mensaje: text("mensaje").notNull(),
  citaTextual: text("cita_textual"),
  estado: text("estado").notNull().default("abierta"), // abierta | resuelta_mantener | resuelta_suspender
  decididaPor: text("decidida_por"),
  decididaEn: timestamp("decidida_en", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// 11. Bitácora append-only con idempotencia única (RF-36, EXP-005)
export const evento = pgTable(
  "evento",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    entidadTipo: text("entidad_tipo").notNull(), // tabla | cirugia | cupo | llamada | alerta | propuesta
    entidadId: text("entidad_id").notNull(),
    tipoEvento: text("tipo_evento").notNull(),
    actorTipo: text("actor_tipo").notNull(), // sistema | agente_voz | enfermeria | anestesia | jefatura_pabellon
    actorNombre: text("actor_nombre").notNull(),
    estadoAnterior: text("estado_anterior"),
    estadoNuevo: text("estado_nuevo"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_evento_entidad_fecha").on(t.entidadTipo, t.entidadId, t.createdAt)]
);
```

- [ ] **Aplicar esquema a Postgres:**
  ```bash
  npx drizzle-kit push
  ```
- [ ] **Verificar en Neon/Supabase SQL Editor** que existen los dos índices parciales `uq_compromiso_cupo_activo` y `uq_compromiso_paciente_activo` (`WHERE activo = true`) y la restricción `UNIQUE` en `evento.idempotency_key`.

---

## 2. Los 5 contratos Zod completos (`src/app/api/...`)

Define estos esquemas en `src/domain/contracts.ts` (o `src/app/api/_contracts.ts`) para compartir tipos entre backend y frontend con `z.infer<>`.

### Contrato 1: Constructor y `Fuera de tabla` (`POST /api/tablas` y `PATCH /api/tablas/[id]/cirugias/[cid]`)

- **Request `POST /api/tablas`:**
  ```typescript
  export const CreateTablaSchema = z.object({
    hospital: z.string().min(2),
    pabellon: z.string().min(2),
    fechaTabla: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    cirugias: z.array(z.object({
      codigoDemo: z.string().min(3),
      quirofano: z.enum(["Q01", "Q02", "Q03", "Q04", "Q05", "Q06"]),
      hora: z.string().regex(/^\d{2}:\d{2}$/),
      pacienteNombre: z.string().min(2),
      rutSintetico: z.string().min(5),
      edad: z.number().int().min(0).max(120),
      requiereRepresentante: z.boolean(),
      salaCama: z.string(),
      origenTipo: z.enum(["HOSPITALIZADO", "LEQ_URGENCIA", "LEQ_URGENCIA_DIFERIDA", "LEQ_GES", "LEQ_ONCOLOGICO"]),
      modalidad: z.enum(["HOSP", "CMA", "CMH"]),
      codigoPrestacion: z.string().min(4),
      diagnostico: z.string().min(2),
      prestacionTexto: z.string().min(2),
      insumosRaw: z.string(),
      proveedoresExternos: z.array(z.string()),
      requiereFluoroscopia: z.boolean(),
      anestesista: z.string().min(2),
      cambioAnestesista: z.string().nullable().optional(),
      esFueraDeTabla: z.boolean().default(false),
    })).min(1),
  });
  ```
- **Request `PATCH /api/tablas/[id]/cirugias/[cid]`:** versión `.partial()` del objeto de cirugía + `idempotencyKey: z.string().min(8)`.
- **Response `200/201`:** `{ tablaId, totalCirugias, alertasPreflight: AlertaPreflight[], bloqueadaParaPublicar: boolean }`.
- **Errores:** `400 VALIDATION_ERROR` (Zod), `404 NOT_FOUND`, `409 PREFLIGHT_BLOCKING_ALERT` (si intenta publicar con alertas bloqueantes como `LATERALIDAD_CRUZADA`).

### Contrato 2: Pre-flight Linter (`POST /api/tablas/[id]/auditar`)

- **Request:** `{ publicarSiSinBloqueantes?: boolean, actorNombre: string }`
- **Response `200`:**
  ```typescript
  {
    tablaId: string;
    estadoTabla: "auditada" | "publicada";
    resumen: { bloqueantes: number; advertencias: number; hospitalizados: number; leqDomicilio: number; fueraDeTabla: number };
    alertas: Array<{ cirugiaId: string; codigoDemo: string; codigoRegla: string; severidad: "bloqueante" | "advertencia"; rolDecisor: string; mensaje: string }>;
  }
  ```
- **Errores:** `404 TABLA_NO_ENCONTRADA`, `422 TABLA_CON_BLOQUEANTES` (si pidió publicar y hay `bloqueantes > 0`).

### Contrato 3: Disparo de llamada saliente real (`POST /api/llamadas/salientes`)

- **Request:**
  ```typescript
  export const DisparoLlamadaSchema = z.object({
    cirugiaId: z.string().uuid(),
    telefonoDestinoOverride: z.string().regex(/^\+[1-9]\d{7,14}$/).optional(), // Para pruebas en vivo al teléfono del presentador
    idempotencyKey: z.string().min(8),
  });
  ```
- **Response `201`:** `{ llamadaId, externalCallId, estado: "iniciada", carrilContacto, telefonoDestino }`.
- **Errores:** `400 VALIDATION_ERROR`, `409 PACIENTE_HOSPITALIZADO_NO_SE_LLAMA` (regla `RF-01c`: jamás llamar a `HOSPITALIZADO`), `409 LLAMADA_DUPLICADA` (idempotencia), `502 TELEPHONY_PROVIDER_ERROR`.

### Contrato 4: Herramientas acotadas del agente (`POST /api/herramientas/[nombre]`)

Autenticadas por header `x-tool-token === process.env.ELEVENLABS_TOOL_TOKEN`. `[nombre]` solo acepta: `verificar_identidad`, `proponer_resultado`, `levantar_alerta_clinica`.

- **`verificar_identidad`:**
  - Request: `{ llamadaId: z.string().uuid(), datoNacimientoIngresado: z.string(), esRepresentante: z.boolean().default(false) }`
  - Response `200`: `{ verificada: boolean, tipoInterlocutor: "paciente" | "representante" | "tercero", mensajeAlAgente: string }` *(nunca devuelve el dato real si falla)*.
- **`proponer_resultado`:**
  - Request: `{ llamadaId: z.string().uuid(), resultado: z.enum(["Confirma", "Posterga", "Rechaza", "SinContacto", "Alerta", "RiesgoGrave"]), citaTextual: z.string().min(3), repeticionIndicacionOk: z.boolean(), fechasAlternativas: z.array(z.string()).optional() }`
  - Response `200`: `{ aceptadaComoPropuesta: true, requiereValidacionFinal: true }`.
- **`levantar_alerta_clinica`:**
  - Request: `{ llamadaId: z.string().uuid(), tipo: z.enum(["alergia_nueva", "anticoagulante", "fiebre_infeccion", "duda_clinica", "barrera_comunicacion", "solicita_humano", "fallecimiento_informado"]), citaTextual: z.string().min(3), urgente: z.boolean().default(false) }`
  - Response `201`: `{ alertaId, rolDecisor, estado: "abierta" }`.
- **Errores:** `401 UNAUTHORIZED_TOOL`, `400 UNKNOWN_TOOL_OR_PAYLOAD`, `404 LLAMADA_NO_ENCONTRADA`.

### Contrato 5: Decisión humana en 1 clic (`POST /api/propuestas/[id]/decision`)

- **Request:**
  ```typescript
  export const DecisionPropuestaSchema = z.object({
    accion: z.enum(["aprobar_y_citar", "rechazar"]),
    motivoRechazoListaCerrada: z.enum(["sin_cama", "sin_insumo", "no_apto_anestesia", "paciente_no_disponible", "otro_protocolo"]).optional(),
    actorNombre: z.string().min(2),
    idempotencyKey: z.string().min(8),
  });
  ```
- **Response `200`:** `{ cupoId, estadoCupo: "Citado" | "Propuesto", compromisoId: string | null, idempotente: boolean }`.
- **Errores:** `404 PROPUESTA_NO_ENCONTRADA`, `409 CUPO_YA_ASIGNADO` / `409 PACIENTE_YA_COMPROMETIDO` (violación de índice único parcial atrapada limpiamente), `400 MOTIVO_RECHAZO_REQUERIDO`.

### Contrato auxiliar: Monitor del Agente en Vivo (`GET /api/agente/stream`)

- **Formato:** Server-Sent Events (`text/event-stream`) o polling JSON cada `1500 ms` (`GET /api/agente/stream?since=<iso>`).
- **Eventos emitidos:** `agente_llamando`, `transcripcion_parcial`, `herramienta_ejecutada`, `alerta_creada`, `resultado_verificado`, `propuesta_lista`, `reemplazo_citado`.

---

## 3. Seed idempotente (`src/adapters/db/seed.ts`)

- [ ] Leer `docs/data/tabla_quirurgica_demo.json` con `fs.readFileSync`.
- [ ] Insertar los `12` códigos de `catalogo_prestaciones_fonasa` con `.onConflictDoNothing()`.
- [ ] Crear la `tabla_quirurgica` del `2026-12-03` si no existe (identificada por `fechaTabla + pabellon`).
- [ ] Para cada una de las `21` cirugías:
  - Upsert de `paciente` (por `rutSintetico`).
  - Cruzar con `maestro_contacto_simulado` para insertar `contacto` (`telefono_ficticio`, `segundo_dato_verificacion`, `representante_legal`).
  - Insertar `cirugia_programada`, su `cupo` inicial (`Ocupado`) y su `compromiso` (`activo: true`, `tipo: "programado"`).
- [ ] Para los `4` candidatos de `candidatos_reemplazo_demo` (`CAND-01`..`CAND-04`):
  - Insertar `paciente` y `candidato` vinculados al `cupo` correspondiente (`Q04-02`, `Q06-01`, `Q05-01`, `Q03-01`), respetando `elegible` y `motivo_descarte`.
- [ ] **Verificar:** correr `npm run db:seed` dos veces seguidas; la segunda corrida debe terminar sin errores y mantener exactamente `21` cirugías, `12` prestaciones y `4` candidatos.

> **Siguiente paso:** Continúa con [02-nucleo-determinista.md](02-nucleo-determinista.md) para implementar toda la lógica pura en `src/domain/` y probarla con Vitest.
