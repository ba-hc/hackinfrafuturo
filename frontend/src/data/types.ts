// Modelo del frontend. El backend (Jorge) es la fuente de verdad: estos tipos
// describen lo que el tablero necesita mostrar. En modo backend, cada entidad
// conserva en `backend` los identificadores y versiones del contrato
// (OpenAPI v1.1.0) para enviar `expected_version` exacto en cada mutación.

import type {
  AlertAllowedAction,
  AlertCategory,
  AlertSeverity,
  AlertStatus,
  AssignmentOrigin,
  AttemptAllowedAction,
  AttemptTechnicalStatus,
  CandidateAllowedAction,
  CandidateStatus,
  CaseStatus,
  ContactPurpose,
  ConversationalOutcome,
  OfferStatus,
  SlotAllowedAction,
  SlotStatus,
} from './api'

/** Metadatos del cupo (SurgicalSlot + caso activo) que vienen del backend. */
export interface MetaFila {
  tableId: string
  tableVersion: number | null
  slotVersion: number
  slotStatus: SlotStatus
  assignmentOrigin: AssignmentOrigin
  caseId: string | null
  caseVersion: number | null
  caseStatus: CaseStatus | null
  originalCaseId: string | null
  originalCaseVersion: number | null
  blockCode: string
  specialtyCode: string
  procedureName: string
  identityCode: string | null
  phoneE164: string
  externalRowId: string | null
  alertCount: number
  backupsExhausted: boolean
  allowedActions: SlotAllowedAction[]
}

export interface MetaCandidato {
  candidateVersion: number
  patientId: string
  identityCode: string | null
  phoneE164: string
  specialtyCode: string
  blockCodes: string[]
  status: CandidateStatus
  listOrder: number
  externalCandidateId: string | null
  allowedActions: CandidateAllowedAction[]
}

export interface MetaIntento {
  slotId: string
  caseId: string | null
  offerId: string | null
  purpose: ContactPurpose
  technicalStatus: AttemptTechnicalStatus
  conversationalOutcome: ConversationalOutcome | null
  phoneE164: string
  errorDetail: string | null
  summary: string | null
  allowedActions: AttemptAllowedAction[]
}

export interface MetaAlerta {
  alertVersion: number
  slotId: string
  caseId: string | null
  offerId: string | null
  severity: AlertSeverity
  category: AlertCategory
  status: AlertStatus
  allowedActions: AlertAllowedAction[]
}

export interface MetaReemplazo {
  slotId: string
  slotVersion: number
  approvalBatchId: string | null
  primaryOfferId: string | null
  backupOfferIds: string[]
  /** candidate_id → offer_id de la oferta vigente de ese candidato. */
  offerIds: Record<string, string>
  /** candidate_id → estado de su oferta en el backend. */
  offerStatus: Record<string, OfferStatus>
  backupsExhausted: boolean
  allowedActions: SlotAllowedAction[]
}

export type EstadoContacto =
  | 'pendiente' // aún no se llama
  | 'llamando' // intento en curso
  | 'reintento' // sin contacto, hay un próximo intento programado
  | 'confirmada'
  | 'posterga'
  | 'rechaza'
  | 'alerta'
  | 'riesgo_grave'
  | 'no_confirmada' // venció el corte sin contacto
  | 'revision' // intento incierto o respuesta ambigua

export type EstadoCirugia = 'programada' | 'suspendida' | 'realizada'

export type EstadoCupo =
  | 'asignado'
  | 'en_riesgo'
  | 'reasignado' // ocupado por un reemplazo aprobado y ratificado

/** Qué está haciendo la voz de Eloísa en este momento de la llamada. */
export type EstadoVoz = 'marcando' | 'escuchando' | 'pensando' | 'hablando' | null

/** Estado de una cápsula del guion mientras se extrae en vivo. */
export type EstadoExtraccion = 'idle' | 'extracting' | 'ok' | 'warn'

/** Guion de demostración que fuerza una respuesta, sin depender del último dígito. */
export type EscenarioDemo = 'riesgo_anticoagulante' | 'fiebre_desayuno' | 'confirmacion' | 'posterga'

export type CampoExtraccion = 'identidad' | 'ayuno' | 'medicamentos' | 'examenes'

export interface Fila {
  id: string
  fecha: string // aaaa-mm-dd
  hora: string // HH:MM
  pabellon: string
  especialidad: string
  duracion: number | null // minutos
  paciente: string
  nacimiento: string // dato ficticio de identidad (dd-mm-aaaa)
  comuna: string // dato ficticio de identidad
  telefono: string // número de prueba autorizado
  indicaciones: string
  estadoContacto: EstadoContacto
  estadoCirugia: EstadoCirugia
  estadoCupo: EstadoCupo
  intentos: number
  proximoIntento: string | null // ISO
  actualizado: string // ISO
  origen: 'manual' | 'csv'
  // Si el cupo se reasignó, el paciente original queda aquí para su seguimiento.
  original: { paciente: string; telefono: string } | null
  avisoCambio: 'pendiente' | 'hecho' | null
  escenarioDemo?: EscenarioDemo
  /** Solo en modo backend. */
  backend?: MetaFila
}

export interface Candidato {
  id: string
  nombre: string
  nacimiento: string
  comuna: string
  telefono: string
  especialidad: string
  bloques: string[] // pabellones compatibles
  duracion: number | null
  preparacionHasta: string // aaaa-mm-dd
  avisoMinimoHoras: number // margen requerido
  requiereCama: boolean
  insumos: string
  prioridad: number
  reserva: boolean
  compromiso: string | null // id de la fila con un compromiso activo
  /** Solo en modo backend. */
  backend?: MetaCandidato
}

export type Proposito = 'confirmacion' | 'sondeo' | 'citacion' | 'aviso_cambio'

export type ResultadoLlamada =
  | 'confirma'
  | 'posterga'
  | 'rechaza'
  | 'ocupado'
  | 'no_contesta'
  | 'corte'
  | 'alerta'
  | 'riesgo_grave'
  | 'disponible'
  | 'condicion'
  | 'no_disponible'
  | 'declina'
  | 'informado'

/** Lo que la simulación aplica en vivo al reproducir una línea. */
export interface Extraccion {
  campo: CampoExtraccion
  estado: EstadoExtraccion
  valor?: string
  evento?: string // texto para el stream de acciones autónomas
  pensando?: boolean // breve pausa de clasificación antes de aplicar
}

export interface Linea {
  quien: 'agente' | 'persona'
  texto: string
  extraccion?: Extraccion
  accion?: string // frase breve de lo que hace Eloísa en esta línea
}

export interface DatosGuion {
  identidad: boolean
  asistencia?: string
  ayuno?: string
  medicamentos?: string
  examenes?: string
  identidadEstado?: EstadoExtraccion
  ayunoEstado?: EstadoExtraccion
  medicamentosEstado?: EstadoExtraccion
  examenesEstado?: EstadoExtraccion
}

export interface Intento {
  id: string
  filaId: string | null
  candidatoId: string | null
  proposito: Proposito
  destinatario: string
  telefono: string
  numero: number
  previsto: string // ISO
  inicio: string | null
  fin: string | null
  estado: 'programado' | 'marcando' | 'en_curso' | 'completado' | 'cancelado' | 'incierto'
  resultado: ResultadoLlamada | null
  datos: DatosGuion | null
  cita: string | null
  condicion: string | null
  transcripcion: Linea[]
  estadoVoz?: EstadoVoz
  accionActual?: string | null
  escenarioDemo?: EscenarioDemo
  /** Solo en modo backend. */
  backend?: MetaIntento
}

export type TipoAlerta =
  | 'alerta'
  | 'rechaza'
  | 'riesgo_grave'
  | 'posterga'
  | 'incierto'
  | 'no_confirmada'
  | 'original_reaparece'

export interface Alerta {
  id: string
  filaId: string
  intentoId: string | null
  tipo: TipoAlerta
  motivo: string
  cita: string | null
  creada: string
  prioridad: 'urgente' | 'normal'
  estado: 'abierta' | 'resuelta'
  decision: 'mantener' | 'suspender' | 'devolucion' | 'resuelta' | null
  nota: string
  resuelta: string | null
  /** Solo en modo backend. */
  backend?: MetaAlerta
}

export type RespuestaSondeo =
  | 'pendiente'
  | 'llamando'
  | 'disponible'
  | 'condicion'
  | 'no_disponible'
  | 'sin_contacto'

export interface Reemplazo {
  id: string
  filaId: string
  causa: 'posterga' | 'suspension' | 'no_confirmada'
  abierto: string
  estado:
    | 'buscando'
    | 'sondeando'
    | 'decidir'
    | 'citando'
    | 'ratificado'
    | 'cerrado_original'
    | 'agotado'
  respuestas: Record<string, RespuestaSondeo>
  condiciones: Record<string, string>
  aprobado: string | null
  suplentes: string[]
  ofertaActual: string | null
  ofertasCerradas: string[]
  citacionVence: string | null
  original: { paciente: string; telefono: string; nacimiento: string; comuna: string }
  cerrado: string | null
  /** Solo en modo backend. */
  backend?: MetaReemplazo
}

export type TipoEvento = 'llamada' | 'cambio' | 'decision' | 'alerta' | 'importacion' | 'sistema'

export interface Evento {
  id: string
  at: string
  tipo: TipoEvento
  actor: 'Eloísa' | 'Agente' | 'Coordinación' | 'Sistema'
  filaId: string | null
  texto: string
  /** Tipo original del evento en el backend (snake_case). */
  backendTipo?: string
}

export interface Config {
  intervaloMin: number // entre intentos
  maxIntentos: number
  corte: string // HH:MM de hoy: después de esta hora, sin contacto = no confirmada
  plazoCitacionMin: number
  camasDisponibles: boolean
}

export interface Revision {
  fecha: string
  at: string
  filas: number
}

export interface Estado {
  version: number
  filas: Fila[]
  candidatos: Candidato[]
  intentos: Intento[]
  alertas: Alerta[]
  reemplazos: Reemplazo[]
  eventos: Evento[]
  revisiones: Revision[]
  config: Config
  jornadasCerradas: string[]
}
