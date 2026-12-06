// Traducción entre el contrato del backend (snake_case, enums en inglés) y el
// modelo del tablero (Estado, Fila, Candidato, Intento, Alerta, Reemplazo, Evento).
// Probado con los fixtures de backend/fixtures/json: ningún número queda NaN y
// ninguna fecha queda undefined; lo que falta se rellena con null o ''.

import type {
  Alert,
  AlertResolutionAction,
  ApiEvent,
  Candidate,
  CandidateEligibilityItem,
  CaseStatus,
  ContactAttempt,
  ConversationalOutcome,
  CreateCandidateRequest,
  CreateSlotRequest,
  DashboardAlertItem,
  DashboardDailyResponse,
  DashboardSlotItem,
  DiscardReason,
  ExtractedPayload,
  OfferStatus,
  PatientInput,
  ReplacementOffer,
  RetryPolicy,
  SlotCandidatesResponse,
  SlotOffersResponse,
  SurgicalCase,
  SurgicalSlotDetail,
  SurgicalTable,
  UpdateCandidateRequest,
  UpdateSlotRequest,
} from './api'
import type {
  Alerta,
  Candidato,
  Config,
  DatosGuion,
  Estado,
  EstadoContacto,
  Evento,
  Fila,
  Intento,
  Linea,
  Proposito,
  Reemplazo,
  RespuestaSondeo,
  ResultadoLlamada,
  Revision,
  TipoAlerta,
  TipoEvento,
} from './types'
import { normalizar, parseFecha } from './format'

// ---------- Utilidades seguras ----------

const pad = (n: number) => String(n).padStart(2, '0')

/** Entero finito o el valor por defecto (nunca NaN). */
function entero(x: unknown, def: number): number {
  const n = typeof x === 'number' ? x : typeof x === 'string' && x.trim() ? Number(x) : NaN
  return Number.isFinite(n) ? Math.round(n) : def
}

function texto(x: unknown): string {
  return typeof x === 'string' ? x : ''
}

function textoONull(x: unknown): string | null {
  return typeof x === 'string' && x !== '' ? x : null
}

function lista<T>(x: T[] | null | undefined): T[] {
  return Array.isArray(x) ? x : []
}

/** Milisegundos de un ISO 8601, o 0 si no se puede leer. */
export function tiempo(iso: string | null | undefined): number {
  if (!iso) return 0
  const t = Date.parse(iso)
  return Number.isFinite(t) ? t : 0
}

/** ISO válido o null: evita propagar 'Invalid Date'. */
function isoONull(iso: unknown): string | null {
  return typeof iso === 'string' && tiempo(iso) ? iso : null
}

const ahoraIso = () => new Date().toISOString()

function hash32(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

// ---------- Teléfonos ----------

/** Móvil chileno en E.164, como lo exige el contrato. */
export const RE_MOVIL_CL = /^\+569[0-9]{8}$/
/** Rango sintético reservado para fixtures y pruebas: nunca se envía a un proveedor real. */
const RE_SINTETICO = /^\+56900000[0-9]{3}$/

/** '+56 9 1234 5678', '56912345678', '912345678' → '+56912345678'. Devuelve null si no es un móvil chileno. */
export function normalizarTelefonoE164(input: string | null | undefined): string | null {
  if (!input) return null
  let d = String(input).replace(/\D/g, '')
  if (d.startsWith('0056')) d = d.slice(4)
  else if (d.startsWith('56') && d.length === 11) d = d.slice(2)
  if (d.length === 8) d = `9${d}`
  if (d.length !== 9 || !d.startsWith('9')) return null
  const e164 = `+56${d}`
  return RE_MOVIL_CL.test(e164) ? e164 : null
}

/** Formato legible para la UI: '+56 9 1234 5678'. Si no se reconoce, devuelve el texto original. */
export function telefonoLegible(input: string | null | undefined): string {
  const e = normalizarTelefonoE164(input)
  if (!e) return texto(input)
  return `+56 9 ${e.slice(4, 8)} ${e.slice(8)}`
}

export function esTelefonoSintetico(input: string | null | undefined): boolean {
  const e = normalizarTelefonoE164(input)
  return !!e && RE_SINTETICO.test(e)
}

// ---------- Especialidades ----------

const ESPECIALIDAD_UI: Record<string, string> = {
  general_surgery: 'Cirugía general',
  traumatology: 'Traumatología',
  urology: 'Urología',
  gynecology: 'Ginecología',
  ophthalmology: 'Oftalmología',
  otolaryngology: 'Otorrinolaringología',
  pediatric_surgery: 'Cirugía infantil',
}

const ESPECIALIDAD_CODIGO: Record<string, string> = Object.fromEntries(Object.entries(ESPECIALIDAD_UI).map(([k, v]) => [normalizar(v), k]))

/** 'general_surgery' → 'Cirugía general'; un código desconocido queda legible ('vascular_surgery' → 'Vascular surgery'). */
export function especialidadUi(codigo: string | null | undefined): string {
  const c = texto(codigo).trim()
  if (!c) return ''
  if (ESPECIALIDAD_UI[c]) return ESPECIALIDAD_UI[c]
  const legible = c.replace(/_/g, ' ').trim()
  return legible ? legible[0].toUpperCase() + legible.slice(1) : c
}

/** 'Cirugía general' → 'general_surgery'; lo desconocido se convierte en snake_case válido (^[a-z][a-z0-9_]*$). */
export function especialidadCodigo(etiqueta: string | null | undefined): string {
  const n = normalizar(texto(etiqueta))
  if (!n) return ''
  if (ESPECIALIDAD_CODIGO[n]) return ESPECIALIDAD_CODIGO[n]
  if (ESPECIALIDAD_UI[n.replace(/\s+/g, '_')]) return n.replace(/\s+/g, '_')
  const slug = n.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  return /^[a-z]/.test(slug) ? slug : `esp_${slug || 'sin_nombre'}`
}

// ---------- Pabellones y bloques ----------

/** 'PAB-3-M' → 'Pabellón 3'; 'PAB-CMA-M' → 'Pabellón CMA'. Lo desconocido queda igual. */
export function pabellonDesdeBloque(codigo: string): string {
  const m = texto(codigo).match(/^PAB-(\d+|CMA)\b/i)
  return m ? `Pabellón ${m[1].toUpperCase()}` : texto(codigo)
}

/** 'Pabellón 2' → 'PAB-2-M'. Si el cupo ya tenía un bloque PAB-n-X, conserva el sufijo. */
export function bloqueDesdePabellon(pabellon: string, previo?: string | null): string {
  const m = normalizar(pabellon).match(/(\d+|cma)\s*$/)
  if (!m) return texto(previo) || pabellon
  const sufijo = texto(previo).match(/^PAB-(?:\d+|CMA)-(.+)$/i)?.[1] ?? 'M'
  return `PAB-${m[1].toUpperCase()}-${sufijo}`
}

// ---------- Fechas ----------

/** '1985-04-12' → '12-04-1985' (formato de la UI). '' si no es una fecha. */
export function fechaUi(iso: string | null | undefined): string {
  const m = texto(iso).match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[3]}-${m[2]}-${m[1]}` : ''
}

/** '12-04-1985' (o lo que entienda parseFecha) → '1985-04-12'. null si no se entiende. */
export function fechaApi(ui: string | null | undefined): string | null {
  const s = texto(ui).trim()
  if (!s) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  return parseFecha(s)
}

/** Fecha local (YYYY-MM-DD) de un timestamp con zona: se toma tal como viene en America/Santiago. */
export function fechaDeIso(iso: string | null | undefined): string {
  const m = texto(iso).match(/^(\d{4}-\d{2}-\d{2})/)
  return m ? m[1] : ''
}

/** Hora local (HH:MM) de un timestamp con zona, tal como viene. */
export function horaDeIsoLocal(iso: string | null | undefined): string {
  const m = texto(iso).match(/T(\d{2}:\d{2})/)
  return m ? m[1] : ''
}

function offsetLocal(d: Date): string {
  const min = -d.getTimezoneOffset()
  const sign = min >= 0 ? '+' : '-'
  const a = Math.abs(min)
  return `${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`
}

/** Timestamp ISO con la zona del navegador (America/Santiago en la demo). */
export function isoConZona(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${offsetLocal(d)}`
}

/** '2026-12-07' + '09:00' → '2026-12-07T09:00:00-03:00'. */
export function isoLocal(fecha: string, hora = '00:00'): string {
  const [y, m, d] = fecha.split('-').map(Number)
  const [h, mi] = hora.split(':').map(Number)
  return isoConZona(new Date(y, (m || 1) - 1, d || 1, h || 0, mi || 0, 0))
}

// ---------- Hora de Chile (America/Santiago) ----------

const ZONA_CHILE = 'America/Santiago'

/** Minutos de diferencia entre America/Santiago y UTC en un instante dado (-180 en verano, -240 en invierno). */
function offsetChileMin(utcMs: number): number {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: ZONA_CHILE,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs))
  const v = (t: string) => Number(partes.find((p) => p.type === t)?.value ?? 0)
  const comoUtc = Date.UTC(v('year'), v('month') - 1, v('day'), v('hour') % 24, v('minute'), v('second'))
  return Math.round((comoUtc - utcMs) / 60000)
}

/** Fecha de hoy en Chile (YYYY-MM-DD), sin depender de la zona del navegador. */
export function hoyChile(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_CHILE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  } catch {
    return isoConZona(new Date()).slice(0, 10)
  }
}

/** '2026-12-07' + '23:59' → '2026-12-07T23:59:00-03:00', con el offset real de America/Santiago ese día. */
export function isoChile(fecha: string, hora = '00:00'): string {
  const [y, m, d] = fecha.split('-').map(Number)
  const [h, mi] = hora.split(':').map(Number)
  try {
    const pared = Date.UTC(y, (m || 1) - 1, d || 1, h || 0, mi || 0, 0)
    // Dos pasadas: la primera estima el offset y la segunda lo corrige si el día cambia de horario.
    let off = offsetChileMin(pared)
    off = offsetChileMin(pared - off * 60000)
    const signo = off >= 0 ? '+' : '-'
    const a = Math.abs(off)
    return `${fecha}T${pad(h || 0)}:${pad(mi || 0)}:00${signo}${pad(Math.floor(a / 60))}:${pad(a % 60)}`
  } catch {
    return isoLocal(fecha, hora)
  }
}

function sumarDias(fecha: string, n: number): string {
  const [y, m, d] = fecha.split('-').map(Number)
  const t = new Date(Date.UTC(y, (m || 1) - 1, d || 1) + n * 86_400_000)
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}

/** Fecha de Chile desplazada n días desde hoy. */
export function diasDesdeHoyChile(n: number): string {
  return sumarDias(hoyChile(), n)
}

/**
 * Política de reintentos de una tabla creada automáticamente desde el tablero.
 * La ventana abre a las 00:00 de hoy (o del día de servicio, si es antes) y el
 * corte queda a las 23:59 del día de servicio o de mañana, lo que sea más tarde:
 * así una prueba en vivo de noche o de madrugada no vence a mitad de la llamada.
 */
export function politicaAutomatica(fecha: string): RetryPolicy {
  const hoy = hoyChile()
  const manana = sumarDias(hoy, 1)
  const apertura = fecha < hoy ? fecha : hoy
  const diaCorte = fecha > manana ? fecha : manana
  return {
    window_start_at: isoChile(apertura, '00:00'),
    cutoff_at: isoChile(diaCorte, '23:59'),
    interval_minutes: 1,
    max_attempts: 3,
    citation_timeout_minutes: 15,
    auto_probe_on_at_risk: true,
  }
}

/** true si la política deja tiempo para una prueba en vivo: corte a más de 90 min y sondeo automático activo. */
export function politicaVigenteParaPrueba(p: RetryPolicy | null | undefined): boolean {
  if (!p) return false
  const corte = tiempo(p.cutoff_at)
  const apertura = tiempo(p.window_start_at)
  const ahora = Date.now()
  return !!p.auto_probe_on_at_risk && corte - ahora > 90 * 60000 && apertura <= ahora
}

function duracionEntre(inicio: string, fin: string): number | null {
  const a = tiempo(inicio)
  const b = tiempo(fin)
  if (!a || !b || b <= a) return null
  return Math.round((b - a) / 60000)
}

// ---------- Identidad ficticia ----------

/** Código ficticio estable (FICT-######) a partir de un texto; nunca un RUT real. */
export function codigoIdentidadFicticio(semilla: string): string {
  return `FICT-${String(hash32(semilla) % 1_000_000).padStart(6, '0')}`
}

/** Clave estable de deduplicación para las importaciones enviadas desde el tablero. */
export function idExterno(prefijo: string, semilla: string): string {
  return `${prefijo}-${hash32(semilla).toString(16).padStart(8, '0').toUpperCase()}`
}

// ---------- Estado de contacto ----------

const CASO_A_CONTACTO: Record<CaseStatus, EstadoContacto> = {
  pending_contact: 'pendiente',
  contact_in_progress: 'llamando',
  confirmed: 'confirmada',
  postponed: 'posterga',
  rejected: 'rechaza',
  unconfirmed: 'no_confirmada',
  alert_review: 'alerta',
  pending_reschedule: 'posterga',
  reschedule_notified: 'posterga',
  completed: 'confirmada',
  suspended: 'pendiente',
  cancelled: 'pendiente',
}

const EN_LINEA = new Set(['dispatching', 'initiated', 'in_progress'])
const PROPOSITOS_CONFIRMACION = new Set(['notice', 'confirmation', 'notice_and_confirmation'])

function estadoContactoDe(item: DashboardSlotItem, intentosCaso: ContactAttempt[], alertasSlot: Alert[], intentos: number): EstadoContacto {
  const base = item.case_status ? (CASO_A_CONTACTO[item.case_status] ?? 'pendiente') : 'pendiente'
  if (base === 'pendiente' || base === 'llamando') {
    if (intentosCaso.some((a) => EN_LINEA.has(a.technical_status))) return 'llamando'
    if (intentosCaso.some((a) => a.technical_status === 'dispatch_uncertain')) return 'revision'
    const programado = !!item.next_attempt_at || intentosCaso.some((a) => a.technical_status === 'scheduled')
    if (programado) return intentos > 0 ? 'reintento' : base
    return base === 'llamando' && intentos > 0 ? 'reintento' : base
  }
  if (base === 'alerta') {
    const grave =
      alertasSlot.some((a) => a.category === 'critical_risk' && (a.status === 'open' || a.status === 'in_review')) ||
      intentosCaso.some((a) => a.conversational_outcome === 'critical_risk')
    return grave ? 'riesgo_grave' : 'alerta'
  }
  return base
}

// ---------- Filas (cupos) ----------

export interface ContextoFila {
  detalle?: SurgicalSlotDetail
  tabla?: SurgicalTable
  intentos: ContactAttempt[]
  alertas: Alert[]
}

function casoDe(detalle: SurgicalSlotDetail | undefined, caseId: string | null): SurgicalCase | null {
  if (!detalle) return null
  if (caseId) {
    const c = lista(detalle.cases).find((x) => x.id === caseId)
    if (c) return c
    if (detalle.active_case?.id === caseId) return detalle.active_case
    if (detalle.original_case?.id === caseId) return detalle.original_case
  }
  return detalle.active_case ?? null
}

export function filaDesdeSlot(item: DashboardSlotItem, ctx: ContextoFila): Fila {
  const { detalle, tabla } = ctx
  const caso = casoDe(detalle, item.case_id)
  const intentosCaso = ctx.intentos.filter((a) => (item.case_id ? a.case_id === item.case_id : true) && PROPOSITOS_CONFIRMACION.has(a.purpose))
  const intentos = intentosCaso.reduce((max, a) => Math.max(max, entero(a.attempt_number, 0)), 0)
  const programado = intentosCaso
    .filter((a) => a.technical_status === 'scheduled')
    .map((a) => isoONull(a.scheduled_for))
    .filter((x): x is string => !!x)
    .sort((a, b) => tiempo(a) - tiempo(b))[0]
  const phone = normalizarTelefonoE164(item.patient_phone_e164) ?? texto(item.patient_phone_e164)
  const original =
    item.assignment_origin !== 'original' && detalle?.original_case
      ? { paciente: texto(detalle.original_case.patient?.full_name), telefono: telefonoLegible(detalle.original_case.patient?.phone_e164) }
      : null
  const originalCaso = detalle?.original_case ?? null
  const avisoCambio: Fila['avisoCambio'] =
    originalCaso && item.assignment_origin !== 'original'
      ? originalCaso.status === 'reschedule_notified'
        ? 'hecho'
        : originalCaso.status === 'pending_reschedule' && lista(item.allowed_actions).includes('notify_change')
          ? 'pendiente'
          : null
      : null

  return {
    id: item.id,
    fecha: texto(item.service_date) || fechaDeIso(item.scheduled_start_at),
    hora: texto(item.start_time) || horaDeIsoLocal(item.scheduled_start_at),
    pabellon: texto(item.operating_room) || pabellonDesdeBloque(texto(item.block_code)),
    especialidad: especialidadUi(item.specialty),
    duracion: detalle && entero(detalle.duration_minutes, 0) > 0 ? entero(detalle.duration_minutes, 0) : duracionEntre(item.scheduled_start_at, item.scheduled_end_at),
    paciente: texto(item.patient_full_name),
    nacimiento: fechaUi(caso?.patient?.birth_date),
    comuna: '',
    telefono: telefonoLegible(phone),
    indicaciones: texto(detalle?.preop_instructions),
    estadoContacto: estadoContactoDe(item, intentosCaso, ctx.alertas, intentos),
    estadoCirugia: item.status === 'completed' ? 'realizada' : item.status === 'suspended' ? 'suspendida' : 'programada',
    estadoCupo: item.status === 'reassigned' ? 'reasignado' : item.status === 'at_risk' || item.status === 'reassignment_pending' ? 'en_riesgo' : 'asignado',
    intentos,
    proximoIntento: isoONull(item.next_attempt_at) ?? programado ?? null,
    actualizado: isoONull(item.updated_at) ?? ahoraIso(),
    origen: detalle?.external_row_id ? 'csv' : 'manual',
    original,
    avisoCambio,
    backend: {
      tableId: item.table_id,
      tableVersion: tabla ? entero(tabla.version, 1) : null,
      slotVersion: entero(item.version, 1),
      slotStatus: item.status,
      assignmentOrigin: item.assignment_origin,
      caseId: item.case_id ?? null,
      caseVersion: caso ? entero(caso.version, 1) : null,
      caseStatus: item.case_status ?? null,
      originalCaseId: detalle?.original_case_id ?? null,
      originalCaseVersion: originalCaso ? entero(originalCaso.version, 1) : null,
      blockCode: texto(item.block_code),
      specialtyCode: texto(item.specialty),
      procedureName: texto(item.procedure_name),
      identityCode: textoONull(caso?.patient?.identity_code),
      phoneE164: phone,
      externalRowId: detalle?.external_row_id ?? null,
      alertCount: entero(item.alert_count, 0),
      backupsExhausted: !!detalle?.backups_exhausted,
      allowedActions: lista(item.allowed_actions),
    },
  }
}

// ---------- Candidatos ----------

function horasDesdeMinutos(min: unknown): number {
  const m = entero(min, 0)
  return Math.round((m / 60) * 10) / 10
}

export function candidatoDesdeApi(c: Candidate): Candidato {
  const phone = normalizarTelefonoE164(c.patient?.phone_e164) ?? texto(c.patient?.phone_e164)
  const bloques = lista(c.compatible_blocks)
  return {
    id: c.id,
    nombre: texto(c.patient?.full_name),
    nacimiento: fechaUi(c.patient?.birth_date),
    comuna: '',
    telefono: telefonoLegible(phone),
    especialidad: especialidadUi(c.specialty),
    bloques: [...new Set(bloques.map(pabellonDesdeBloque))],
    duracion: entero(c.estimated_duration_minutes, 0) > 0 ? entero(c.estimated_duration_minutes, 0) : null,
    preparacionHasta: fechaDeIso(c.preparation_valid_until),
    avisoMinimoHoras: horasDesdeMinutos(c.required_notice_margin_minutes),
    requiereCama: !!c.requires_bed,
    insumos: lista(c.required_supplies).join(', '),
    prioridad: entero(c.priority, 99),
    reserva: !!c.is_reserve,
    compromiso: c.active_commitment_slot_id ?? null,
    backend: {
      candidateVersion: entero(c.version, 1),
      patientId: texto(c.patient_id),
      identityCode: textoONull(c.patient?.identity_code),
      phoneE164: phone,
      specialtyCode: texto(c.specialty),
      blockCodes: bloques,
      status: c.status,
      listOrder: entero(c.list_order, 1),
      externalCandidateId: c.external_candidate_id ?? null,
      allowedActions: lista(c.allowed_actions),
    },
  }
}

/** Candidato armado desde la elegibilidad de un cupo, cuando no viene en el listado general. */
export function candidatoDesdeElegibilidad(i: CandidateEligibilityItem): Candidato {
  return candidatoDesdeApi({
    id: i.candidate_id,
    external_candidate_id: null,
    patient_id: texto(i.patient?.id),
    patient: i.patient,
    specialty: i.specialty,
    compatible_blocks: i.compatible_blocks,
    estimated_duration_minutes: i.estimated_duration_minutes,
    preparation_valid_until: i.preparation_valid_until,
    required_notice_margin_minutes: i.required_notice_margin_minutes,
    requires_bed: i.requires_bed,
    bed_type: i.bed_type,
    required_supplies: i.required_supplies,
    priority: i.priority,
    list_order: i.list_order,
    is_reserve: i.is_reserve,
    active_commitment_slot_id: i.active_commitment_slot_id,
    status: i.status,
    version: i.version,
    allowed_actions: [],
    created_at: '',
    updated_at: '',
  })
}

const DESCARTE: Record<DiscardReason, string> = {
  specialty_mismatch: 'Es de otra especialidad',
  block_incompatible: 'El bloque del cupo no está entre sus bloques compatibles',
  duration_exceeds_slot: 'Su cirugía no cabe en la duración del cupo',
  preparation_expired: 'Su preparación está vencida',
  insufficient_notice_margin: 'No alcanza el margen de aviso que necesita',
  bed_unavailable: 'Requiere cama y no hay cama disponible',
  supplies_unavailable: 'Faltan insumos requeridos',
  active_commitment_conflict: 'Ya tiene otro cupo asignado',
  candidate_unavailable: 'No está disponible',
}

export function motivoDescarte(razones: DiscardReason[]): string {
  const r = lista(razones)
  return r.length ? r.map((x) => DESCARTE[x] ?? x).join(' · ') : 'Descartado por el backend'
}

export interface ElegibilidadBackend {
  respuesta: SlotCandidatesResponse
  razones: Map<string, Set<DiscardReason>>
}

export function indexarElegibilidad(r: SlotCandidatesResponse): ElegibilidadBackend {
  const razones = new Map<string, Set<DiscardReason>>()
  for (const i of [...lista(r.eligible), ...lista(r.reserves), ...lista(r.discarded)]) razones.set(i.candidate_id, new Set(lista(i.discard_reasons)))
  return { respuesta: r, razones }
}

// ---------- Intentos ----------

const PROPOSITO: Record<ContactAttempt['purpose'], Proposito> = {
  notice: 'confirmacion',
  confirmation: 'confirmacion',
  notice_and_confirmation: 'confirmacion',
  availability_probe: 'sondeo',
  citation: 'citacion',
  change_notice: 'aviso_cambio',
}

function estadoIntento(t: ContactAttempt['technical_status']): Intento['estado'] {
  switch (t) {
    case 'scheduled':
      return 'programado'
    case 'dispatching':
    case 'initiated':
      return 'marcando'
    case 'in_progress':
      return 'en_curso'
    case 'dispatch_uncertain':
      return 'incierto'
    case 'cancelled':
      return 'cancelado'
    default:
      return 'completado'
  }
}

function sinContacto(t: ContactAttempt['technical_status']): ResultadoLlamada | null {
  if (t === 'busy') return 'ocupado'
  if (t === 'no_answer' || t === 'voicemail_or_no_conversation') return 'no_contesta'
  if (t === 'call_dropped') return 'corte'
  return null
}

function resultadoIntento(a: ContactAttempt): ResultadoLlamada | null {
  const o: ConversationalOutcome | null = a.conversational_outcome
  const t = a.technical_status
  if (o === 'critical_risk') return 'riesgo_grave'
  if (o === 'alert') return 'alerta'
  switch (a.purpose) {
    case 'change_notice':
      return t === 'completed' ? 'informado' : sinContacto(t)
    case 'availability_probe':
      if (o === 'confirmed') return a.extracted_payload?.conditional_availability_notes ? 'condicion' : 'disponible'
      if (o === 'rejected' || o === 'postponed') return 'no_disponible'
      return sinContacto(t) ?? (o === 'no_contact' ? 'no_contesta' : null)
    case 'citation':
      if (o === 'confirmed') return 'confirma'
      if (o === 'rejected' || o === 'postponed') return 'declina'
      return sinContacto(t) ?? (o === 'no_contact' ? 'no_contesta' : null)
    default:
      if (o === 'confirmed') return 'confirma'
      if (o === 'postponed') return 'posterga'
      if (o === 'rejected') return 'rechaza'
      return sinContacto(t) ?? (o === 'no_contact' ? 'no_contesta' : null)
  }
}

function datosDesdePayload(p: ExtractedPayload | null, o: ConversationalOutcome | null): DatosGuion | null {
  if (!p) return null
  const idv = p.identity_verified
  const d: DatosGuion = { identidad: idv === true, identidadEstado: idv === true ? 'ok' : idv === false ? 'warn' : 'idle' }
  const prep = p.reported_preparation
  if (prep) {
    if (prep.attendance_confirmed != null)
      d.asistencia = prep.attendance_confirmed ? 'Asistirá' : p.alternative_availability ? `No puede asistir; ${p.alternative_availability}` : 'No puede asistir'
    if (prep.fasting_understood != null) {
      d.ayuno = prep.fasting_understood ? (prep.key_instruction_repeated ? 'Repite la indicación' : 'Entiende el ayuno') : 'No entiende el ayuno'
      d.ayunoEstado = prep.fasting_understood ? 'ok' : 'warn'
    }
    if (prep.medications_reported) {
      d.medicamentos = prep.medications_reported
      d.medicamentosEstado = o === 'alert' || o === 'critical_risk' ? 'warn' : 'ok'
    }
    if (prep.labs_ready != null) {
      d.examenes = prep.labs_ready ? 'Los tiene' : 'Pendientes'
      d.examenesEstado = prep.labs_ready ? 'ok' : 'warn'
    }
  }
  if (!d.asistencia && p.alternative_availability) d.asistencia = p.alternative_availability
  return d
}

/**
 * "agent: …\nuser: …" (formato de ElevenLabs en el backend) o "Agente: …\nPaciente: …"
 * → líneas de la conversación. Las líneas sin rol continúan el turno anterior.
 */
export function lineasDesdeTranscript(t: string | null | undefined): Linea[] {
  if (!t) return []
  const lineas: Linea[] = []
  for (const cruda of t.split(/\r?\n/)) {
    const l = cruda.trim()
    if (!l) continue
    const m = l.match(/^([^:]{1,40}):\s*(.*)$/)
    const rol = m ? normalizar(m[1]) : ''
    const esAgente = /^(agent|agente|eloisa|asistente|assistant|bot|ai|ia|sistema)\b/.test(rol)
    const esPersona = /^(user|usuario|human|humano|paciente|persona|candidato|cliente|unknown)\b/.test(rol)
    if (m && (esAgente || esPersona)) {
      if (m[2].trim()) lineas.push({ quien: esAgente ? 'agente' : 'persona', texto: m[2].trim() })
      continue
    }
    const previa = lineas[lineas.length - 1]
    if (previa) previa.texto = `${previa.texto} ${l}`
    else lineas.push({ quien: 'agente', texto: l })
  }
  return lineas
}

const ACCION_EN_LINEA: Record<Proposito, string> = {
  confirmacion: 'Marcando al paciente...',
  aviso_cambio: 'Marcando al paciente...',
  sondeo: 'Marcando al candidato...',
  citacion: 'Marcando al candidato...',
}

export function intentoDesdeApi(a: ContactAttempt, nombres: Map<string, string>): Intento {
  const proposito = PROPOSITO[a.purpose] ?? 'confirmacion'
  const estado = estadoIntento(a.technical_status)
  const phone = normalizarTelefonoE164(a.destination_phone_e164) ?? texto(a.destination_phone_e164)
  const previsto = isoONull(a.scheduled_for) ?? isoONull(a.created_at) ?? ahoraIso()
  return {
    id: a.id,
    filaId: a.slot_id ?? null,
    candidatoId: a.candidate_id ?? null,
    proposito,
    destinatario: nombres.get(a.patient_id) ?? telefonoLegible(phone),
    telefono: telefonoLegible(phone),
    numero: Math.max(1, entero(a.attempt_number, 1)),
    previsto,
    inicio: isoONull(a.started_at) ?? (estado === 'marcando' || estado === 'en_curso' ? previsto : null),
    fin: isoONull(a.ended_at),
    estado,
    resultado: resultadoIntento(a),
    datos: datosDesdePayload(a.extracted_payload, a.conversational_outcome),
    cita: textoONull(a.extracted_payload?.verbatim_quote),
    condicion: textoONull(a.extracted_payload?.conditional_availability_notes),
    transcripcion: lineasDesdeTranscript(a.transcript),
    estadoVoz: estado === 'marcando' ? 'marcando' : estado === 'en_curso' ? 'hablando' : null,
    accionActual: estado === 'marcando' ? ACCION_EN_LINEA[proposito] : estado === 'en_curso' ? 'Conversación en curso...' : null,
    backend: {
      slotId: a.slot_id,
      caseId: a.case_id ?? null,
      offerId: a.offer_id ?? null,
      purpose: a.purpose,
      technicalStatus: a.technical_status,
      conversationalOutcome: a.conversational_outcome ?? null,
      phoneE164: phone,
      errorDetail: a.error_detail ?? null,
      summary: a.transcript_summary ?? null,
      allowedActions: lista(a.allowed_actions),
    },
  }
}

// ---------- Alertas ----------

const TIPO_ALERTA: Record<Alert['category'], TipoAlerta> = {
  critical_risk: 'riesgo_grave',
  clinical_question: 'alerta',
  identity_unverified: 'alerta',
  communication_barrier: 'alerta',
  refusal_to_continue: 'rechaza',
  unauthorized_third_party: 'alerta',
  ambiguous_outcome: 'alerta',
  late_original_reappearance: 'original_reaparece',
  uncertain_provider_dispatch: 'incierto',
  provider_or_extraction_failure: 'alerta',
  cutoff_unconfirmed: 'no_confirmada',
}

// 'mark_at_risk' es lo que envía «Suspender y buscar reemplazo»: el cupo queda en
// riesgo y el backend sondea reemplazos. 'suspend_slot' (cierre terminal hecho desde
// otro cliente) también se lee como 'suspender'. En ambos casos la alerta queda resuelta.
const DECISION_DESDE_ACCION: Record<AlertResolutionAction, NonNullable<Alerta['decision']>> = {
  keep_original: 'mantener',
  mark_at_risk: 'suspender',
  suspend_slot: 'suspender',
  resume_contact: 'devolucion',
  manual_confirm: 'resuelta',
  reschedule_original: 'resuelta',
  acknowledge_only: 'resuelta',
}

/**
 * Decisión de la UI → acción de resolución del contrato.
 *
 * 'suspender' («Suspender y buscar reemplazo») envía 'mark_at_risk': en el backend
 * deja el cupo en 'at_risk' y ejecuta auto_probe_on_at_risk, que sondea a los
 * preparados compatibles. 'suspend_slot' cerraría el cupo de forma terminal
 * ('suspended') y no buscaría reemplazo, por eso no se usa aquí.
 */
export function accionResolucion(decision: NonNullable<Alerta['decision']>): AlertResolutionAction {
  switch (decision) {
    case 'mantener':
      return 'keep_original'
    case 'suspender':
      return 'mark_at_risk'
    default:
      return 'acknowledge_only'
  }
}

export function alertaDesdeApi(a: Alert): Alerta {
  const abierta = a.status === 'open' || a.status === 'in_review'
  return {
    id: a.id,
    filaId: a.slot_id,
    intentoId: a.attempt_id ?? null,
    tipo: TIPO_ALERTA[a.category] ?? 'alerta',
    motivo: texto(a.reason),
    cita: textoONull(a.verbatim_quote),
    creada: isoONull(a.created_at) ?? ahoraIso(),
    prioridad: a.severity === 'critical' ? 'urgente' : 'normal',
    estado: abierta ? 'abierta' : 'resuelta',
    decision: abierta ? null : a.resolution_action ? (DECISION_DESDE_ACCION[a.resolution_action] ?? 'resuelta') : 'resuelta',
    nota: texto(a.resolution_notes),
    resuelta: isoONull(a.resolved_at),
    backend: {
      alertVersion: entero(a.version, 1),
      slotId: a.slot_id,
      caseId: a.case_id ?? null,
      offerId: a.offer_id ?? null,
      severity: a.severity,
      category: a.category,
      status: a.status,
      allowedActions: lista(a.allowed_actions),
    },
  }
}

/** Alerta del tablero diario que aún no llegó al listado: sin versión, se consulta antes de resolver. */
export function alertaDesdeDashboard(a: DashboardAlertItem): Alerta {
  return alertaDesdeApi({
    ...a,
    verbatim_quote: null,
    resolution_action: null,
    resolution_notes: null,
    resolved_at: null,
    version: 0,
    allowed_actions: ['resolve'],
    updated_at: a.created_at,
  })
}

// ---------- Reemplazos ----------

function respuestaOferta(o: ReplacementOffer): RespuestaSondeo {
  const cond = !!o.conditional_availability_notes
  switch (o.status) {
    case 'probe_pending':
      return 'pendiente'
    case 'probe_in_progress':
      return 'llamando'
    case 'probe_declined':
      return 'no_disponible'
    case 'probe_no_contact':
      return 'sin_contacto'
    case 'closed_obsolete':
      return 'pendiente'
    default:
      return cond ? 'condicion' : 'disponible'
  }
}

const CERRADAS_CITACION = new Set<OfferStatus>(['citation_declined', 'citation_expired'])
const SONDEO_ACTIVO = new Set<OfferStatus>(['probe_pending', 'probe_in_progress'])

export function reemplazoDesdeBackend(item: DashboardSlotItem, detalle: SurgicalSlotDetail | undefined, ofertas: SlotOffersResponse | undefined): Reemplazo | null {
  const enFlujo = item.status === 'at_risk' || item.status === 'reassignment_pending' || item.status === 'reassigned'
  const todas = lista(ofertas?.offers)
    .slice()
    .sort((a, b) => tiempo(a.created_at) - tiempo(b.created_at))
  if (!enFlujo && !todas.length) return null

  // La oferta más reciente de cada candidato manda.
  const porCandidato = new Map<string, ReplacementOffer>()
  for (const o of todas) {
    const prev = porCandidato.get(o.candidate_id)
    if (!prev || tiempo(o.updated_at) >= tiempo(prev.updated_at)) porCandidato.set(o.candidate_id, o)
  }
  const respuestas: Record<string, RespuestaSondeo> = {}
  const condiciones: Record<string, string> = {}
  const offerIds: Record<string, string> = {}
  const offerStatus: Record<string, OfferStatus> = {}
  for (const [cid, o] of porCandidato) {
    respuestas[cid] = respuestaOferta(o)
    if (o.conditional_availability_notes) condiciones[cid] = o.conditional_availability_notes
    offerIds[cid] = o.id
    offerStatus[cid] = o.status
  }

  const aprobacion = ofertas?.approval ?? null
  const porId = new Map(todas.map((o) => [o.id, o]))
  const primaria = aprobacion ? porId.get(aprobacion.primary_offer_id) : undefined
  const suplentes = aprobacion ? lista(aprobacion.backup_offer_ids).map((id) => porId.get(id)?.candidate_id).filter((x): x is string => !!x) : []
  const actual = todas.find((o) => o.status === 'citation_in_progress') ?? null
  const ofertasCerradas = todas.filter((o) => CERRADAS_CITACION.has(o.status)).map((o) => o.candidate_id)
  const confirmada = todas.find((o) => o.status === 'citation_confirmed') ?? null
  const agotado = !!detalle?.backups_exhausted

  let estado: Reemplazo['estado']
  // Fuera del flujo (confirmado, realizado o suspendido) el caso ya terminó: lo ocupa
  // un reemplazo ratificado o el original recuperó su hora.
  if (item.status === 'reassigned' || confirmada || (!enFlujo && item.assignment_origin !== 'original')) estado = 'ratificado'
  else if (!enFlujo) estado = 'cerrado_original'
  else if (actual || (item.status === 'reassignment_pending' && todas.some((o) => o.status === 'approved_queued_backup'))) estado = 'citando'
  else if (agotado && aprobacion) estado = 'agotado'
  else if (todas.some((o) => SONDEO_ACTIVO.has(o.status))) estado = 'sondeando'
  else if (todas.some((o) => o.stage === 'probe')) estado = 'decidir'
  else estado = 'buscando'

  const casoOriginal = detalle?.original_case ?? null
  const estadoOriginal = casoOriginal?.status ?? item.case_status
  const causa: Reemplazo['causa'] =
    estadoOriginal === 'postponed' || estadoOriginal === 'pending_reschedule' || estadoOriginal === 'reschedule_notified'
      ? 'posterga'
      : estadoOriginal === 'unconfirmed'
        ? 'no_confirmada'
        : 'suspension'
  const pacienteOriginal = casoOriginal?.patient
  const original = pacienteOriginal
    ? { paciente: texto(pacienteOriginal.full_name), telefono: telefonoLegible(pacienteOriginal.phone_e164), nacimiento: fechaUi(pacienteOriginal.birth_date), comuna: '' }
    : { paciente: texto(item.patient_full_name), telefono: telefonoLegible(item.patient_phone_e164), nacimiento: '', comuna: '' }
  const cierre =
    estado === 'ratificado'
      ? (isoONull(confirmada?.closed_at) ?? isoONull(confirmada?.updated_at) ?? isoONull(item.updated_at))
      : estado === 'cerrado_original'
        ? (todas.map((o) => isoONull(o.closed_at)).filter((x): x is string => !!x).sort((a, b) => tiempo(b) - tiempo(a))[0] ?? isoONull(item.updated_at))
        : null

  return {
    id: `rep-${item.id}`,
    filaId: item.id,
    causa,
    abierto: isoONull(todas[0]?.created_at) ?? isoONull(item.updated_at) ?? ahoraIso(),
    estado,
    respuestas,
    condiciones,
    aprobado: primaria?.candidate_id ?? null,
    suplentes,
    ofertaActual: actual?.candidate_id ?? null,
    ofertasCerradas,
    citacionVence: isoONull(actual?.citation_deadline_at) ?? isoONull(aprobacion?.citation_deadline_at),
    original,
    cerrado: cierre ?? null,
    backend: {
      slotId: item.id,
      slotVersion: entero(item.version, 1),
      approvalBatchId: aprobacion?.approval_batch_id ?? null,
      primaryOfferId: aprobacion?.primary_offer_id ?? null,
      backupOfferIds: aprobacion ? lista(aprobacion.backup_offer_ids) : [],
      offerIds,
      offerStatus,
      backupsExhausted: agotado,
      allowedActions: lista(item.allowed_actions),
    },
  }
}

// ---------- Eventos ----------

function tipoEvento(t: string): TipoEvento {
  if (/import/.test(t)) return 'importacion'
  if (/alert/.test(t)) return 'alerta'
  if (/(decision|approve|reserve|review|close|suspend|revert|keep_original|at_risk)/.test(t)) return 'decision'
  if (/(contact|attempt|call|probe|citation|notice|notify)/.test(t)) return 'llamada'
  if (/(created|updated|deleted|edited|^slot_|^table_|^case_|^candidate_)/.test(t)) return 'cambio'
  return 'sistema'
}

const ACTOR: Record<ApiEvent['actor_type'], Evento['actor']> = {
  human: 'Coordinación',
  system: 'Sistema',
  voice_agent: 'Eloísa',
  provider: 'Sistema',
}

export function eventoDesdeApi(e: ApiEvent): Evento {
  return {
    id: e.id,
    at: isoONull(e.occurred_at) ?? ahoraIso(),
    tipo: tipoEvento(texto(e.event_type)),
    actor: ACTOR[e.actor_type] ?? 'Sistema',
    filaId: e.slot_id ?? null,
    texto: texto(e.summary),
    backendTipo: texto(e.event_type),
  }
}

// ---------- Configuración ----------

export function configDesdeTabla(t: SurgicalTable, base: Config): Config {
  const p = t.retry_policy
  if (!p) return base
  return {
    ...base,
    intervaloMin: Math.max(1, entero(p.interval_minutes, base.intervaloMin)),
    maxIntentos: Math.max(1, entero(p.max_attempts, base.maxIntentos)),
    corte: horaDeIsoLocal(p.cutoff_at) || base.corte,
    plazoCitacionMin: Math.max(1, entero(p.citation_timeout_minutes, base.plazoCitacionMin)),
  }
}

/** Política de reintentos a partir de la configuración del tablero. */
export function politicaDesdeConfig(fecha: string, c: Config, previa?: RetryPolicy): RetryPolicy {
  const ahora = new Date()
  const corte = /^\d{2}:\d{2}$/.test(c.corte) ? isoLocal(fecha, c.corte) : (previa?.cutoff_at ?? isoLocal(fecha, '20:00'))
  // El corte no puede quedar antes de que abra la ventana.
  const inicio = previa?.window_start_at && tiempo(previa.window_start_at) < tiempo(corte) ? previa.window_start_at : isoConZona(ahora)
  const corteValido = tiempo(corte) > tiempo(inicio) ? corte : isoConZona(new Date(tiempo(inicio) + 6 * 3600_000))
  return {
    window_start_at: inicio,
    cutoff_at: corteValido,
    interval_minutes: Math.max(1, Math.round(c.intervaloMin)),
    max_attempts: Math.max(1, Math.round(c.maxIntentos)),
    citation_timeout_minutes: Math.max(1, Math.round(c.plazoCitacionMin)),
    auto_probe_on_at_risk: previa?.auto_probe_on_at_risk ?? true,
  }
}

// ---------- Estado completo ----------

export interface InstantaneaBackend {
  dias: DashboardDailyResponse[]
  detalles: Map<string, SurgicalSlotDetail>
  ofertas: Map<string, SlotOffersResponse>
  alertas: Alert[]
  intentos: ContactAttempt[]
  eventos: ApiEvent[]
  candidatos: Candidate[]
}

function agrupar<T>(xs: T[], clave: (x: T) => string | null | undefined): Map<string, T[]> {
  const m = new Map<string, T[]>()
  for (const x of xs) {
    const k = clave(x)
    if (!k) continue
    const arr = m.get(k)
    if (arr) arr.push(x)
    else m.set(k, [x])
  }
  return m
}

const ORDEN_PAB = new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' })

/** Arma el Estado del tablero desde lo último que respondió el backend. */
export function estadoDesdeBackend(snap: InstantaneaBackend, base: Estado, fechaActiva: string): Estado {
  const tablas = new Map<string, SurgicalTable>()
  for (const d of snap.dias) for (const t of lista(d.tables)) tablas.set(t.id, t)
  const slots = snap.dias.flatMap((d) => lista(d.slots))
  const slotIds = new Set(slots.map((s) => s.id))

  const intentosPorSlot = agrupar(snap.intentos, (a) => a.slot_id)
  const alertasPorSlot = agrupar(snap.alertas, (a) => a.slot_id)

  const filas = slots
    .map((s) =>
      filaDesdeSlot(s, {
        detalle: snap.detalles.get(s.id),
        tabla: tablas.get(s.table_id),
        intentos: intentosPorSlot.get(s.id) ?? [],
        alertas: alertasPorSlot.get(s.id) ?? [],
      }),
    )
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.hora || '99:99').localeCompare(b.hora || '99:99') || ORDEN_PAB.compare(a.pabellon, b.pabellon))

  // Nombres por paciente para los intentos (el intento solo trae patient_id y teléfono).
  const nombres = new Map<string, string>()
  for (const d of snap.detalles.values()) for (const c of lista(d.cases)) if (c.patient?.id) nombres.set(c.patient.id, c.patient.full_name)
  for (const c of snap.candidatos) if (c.patient?.id) nombres.set(c.patient.id, c.patient.full_name)
  for (const r of snap.ofertas.values())
    for (const oferta of lista(r.offers)) if (oferta.candidate?.patient?.id) nombres.set(oferta.candidate.patient.id, oferta.candidate.patient.full_name)
  const nombrePorCaso = new Map(slots.filter((s) => s.case_id).map((s) => [s.case_id as string, s.patient_full_name]))

  const intentos = snap.intentos
    .filter((a) => slotIds.has(a.slot_id))
    .sort((a, b) => tiempo(a.created_at) - tiempo(b.created_at) || entero(a.attempt_number, 0) - entero(b.attempt_number, 0))
    .map((a) => {
      if (!nombres.has(a.patient_id) && a.case_id && nombrePorCaso.has(a.case_id)) nombres.set(a.patient_id, nombrePorCaso.get(a.case_id) as string)
      return intentoDesdeApi(a, nombres)
    })

  const alertasLista = snap.alertas.filter((a) => slotIds.has(a.slot_id))
  const conocidas = new Set(alertasLista.map((a) => a.id))
  const alertas = [
    ...alertasLista.map(alertaDesdeApi),
    ...snap.dias.flatMap((d) => lista(d.alerts)).filter((a) => !conocidas.has(a.id) && slotIds.has(a.slot_id)).map(alertaDesdeDashboard),
  ].sort((a, b) => tiempo(a.creada) - tiempo(b.creada))

  const reemplazos = slots
    .map((s) => reemplazoDesdeBackend(s, snap.detalles.get(s.id), snap.ofertas.get(s.id)))
    .filter((r): r is Reemplazo => !!r)

  const eventos = snap.eventos
    .filter((e) => !e.slot_id || slotIds.has(e.slot_id))
    .sort((a, b) => tiempo(a.occurred_at) - tiempo(b.occurred_at))
    .map(eventoDesdeApi)

  const porFecha = agrupar(filas, (f) => f.fecha)
  const revisiones: Revision[] = [...tablas.values()]
    .filter((t) => entero(t.reviewed_revision, 0) > 0 && isoONull(t.reviewed_at))
    .map((t) => ({ fecha: t.service_date, at: t.reviewed_at as string, filas: porFecha.get(t.service_date)?.length ?? 0 }))
  const jornadasCerradas = [...new Set([...tablas.values()].filter((t) => t.status === 'closed').map((t) => t.service_date))]

  const tablaActiva = [...tablas.values()].find((t) => t.service_date === fechaActiva)
  const config = tablaActiva ? configDesdeTabla(tablaActiva, base.config) : base.config

  return {
    version: 1,
    filas,
    candidatos: snap.candidatos
      .slice()
      .sort((a, b) => entero(a.priority, 99) - entero(b.priority, 99) || entero(a.list_order, 1) - entero(b.list_order, 1))
      .map(candidatoDesdeApi),
    intentos,
    alertas,
    reemplazos,
    eventos,
    revisiones,
    config,
    jornadasCerradas,
  }
}

// ---------- UI → contrato ----------

export type Resultado<T> = { ok: true; valor: T } | { ok: false; error: string }

const RE_HORA = /^([01][0-9]|2[0-3]):[0-5][0-9]$/

function pacienteDesdeFila(f: Pick<Fila, 'paciente' | 'telefono' | 'nacimiento'>, identityCode: string | null | undefined): Resultado<PatientInput> {
  const full_name = f.paciente.trim().replace(/\s+/g, ' ')
  if (!full_name) return { ok: false, error: 'Falta el nombre del paciente.' }
  const phone_e164 = normalizarTelefonoE164(f.telefono)
  if (!phone_e164) return { ok: false, error: `El teléfono de ${full_name} no es un móvil chileno válido (+56 9 XXXX XXXX).` }
  const birth_date = fechaApi(f.nacimiento)
  if (!birth_date) return { ok: false, error: `Falta la fecha de nacimiento de ${full_name}: el backend la exige para registrar al paciente.` }
  return {
    ok: true,
    valor: { full_name, phone_e164, birth_date, identity_code: identityCode || codigoIdentidadFicticio(`${full_name}|${birth_date}`), authorized_representative: null },
  }
}

/** Fila completa → cuerpo de POST /tables/{id}/slots. */
export function filaACreateSlot(f: Fila, opts: { camasDisponibles: boolean; identityCode?: string; procedimiento?: string }): Resultado<CreateSlotRequest> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.fecha)) return { ok: false, error: 'Falta la fecha de la cirugía.' }
  if (!RE_HORA.test(f.hora)) return { ok: false, error: 'Falta la hora de inicio (HH:MM).' }
  if (f.duracion == null || f.duracion <= 0) return { ok: false, error: 'Falta la duración en minutos.' }
  if (!f.pabellon.trim()) return { ok: false, error: 'Falta el pabellón.' }
  const specialty = especialidadCodigo(f.especialidad)
  if (!specialty) return { ok: false, error: 'Falta la especialidad.' }
  const paciente = pacienteDesdeFila(f, opts.identityCode ?? f.backend?.identityCode)
  if (!paciente.ok) return paciente
  return {
    ok: true,
    valor: {
      external_row_id: f.backend?.externalRowId ?? null,
      service_date: f.fecha,
      operating_room: f.pabellon.trim(),
      block_code: bloqueDesdePabellon(f.pabellon, f.backend?.blockCode),
      start_time: f.hora,
      duration_minutes: Math.round(f.duracion),
      specialty,
      procedure_name: opts.procedimiento || f.backend?.procedureName || f.especialidad.trim(),
      preop_instructions: f.indicaciones.trim(),
      patient: paciente.valor,
      requirements: { requires_bed: false, bed_type: null, bed_available: opts.camasDisponibles, required_supplies: [], supplies_available: true },
    },
  }
}

/**
 * Cambios de una fila del backend → cuerpo de PATCH /slots/{id}.
 * Devuelve `valor: null` si el cambio no tiene equivalente en el backend (por ejemplo, la comuna).
 */
export function filaAUpdateSlot(f: Fila, patch: Partial<Fila>): Resultado<UpdateSlotRequest | null> {
  const meta = f.backend
  if (!meta) return { ok: false, error: 'La fila no viene del backend.' }
  const cambia = <K extends keyof Fila>(k: K) => k in patch && patch[k] !== f[k]
  if (cambia('fecha')) return { ok: false, error: 'En el backend un cupo no se mueve a otro día: elimínalo y créalo en la nueva fecha.' }
  const body: UpdateSlotRequest = { expected_version: meta.slotVersion }
  let algo = false
  if (cambia('hora')) {
    if (!RE_HORA.test(patch.hora ?? '')) return { ok: false, error: 'Escribe la hora como 08:30.' }
    body.start_time = patch.hora
    algo = true
  }
  if (cambia('duracion')) {
    if (patch.duracion == null || patch.duracion <= 0) return { ok: false, error: 'La duración debe ser mayor que cero.' }
    body.duration_minutes = Math.round(patch.duracion)
    algo = true
  }
  if (cambia('pabellon')) {
    const sala = (patch.pabellon ?? '').trim()
    if (!sala) return { ok: false, error: 'Falta el pabellón.' }
    body.operating_room = sala
    body.block_code = bloqueDesdePabellon(sala, meta.blockCode)
    algo = true
  }
  if (cambia('especialidad')) {
    const code = especialidadCodigo(patch.especialidad)
    if (!code) return { ok: false, error: 'Falta la especialidad.' }
    body.specialty = code
    algo = true
  }
  if (cambia('indicaciones')) {
    body.preop_instructions = (patch.indicaciones ?? '').trim()
    algo = true
  }
  if (cambia('paciente') || cambia('telefono') || cambia('nacimiento')) {
    const p = pacienteDesdeFila({ ...f, ...patch }, meta.identityCode)
    if (!p.ok) return p
    body.patient = p.valor
    algo = true
  }
  return { ok: true, valor: algo ? body : null }
}

function preparacionIso(fecha: string): string | null {
  const iso = fechaApi(fecha)
  return iso ? isoLocal(iso, '23:59') : null
}

/** Candidato completo → cuerpo de POST /candidates. */
export function candidatoACreate(c: Candidato): Resultado<CreateCandidateRequest> {
  const paciente = pacienteDesdeFila({ paciente: c.nombre, telefono: c.telefono, nacimiento: c.nacimiento }, c.backend?.identityCode)
  if (!paciente.ok) return paciente
  const specialty = especialidadCodigo(c.especialidad)
  if (!specialty) return { ok: false, error: 'Falta la especialidad.' }
  if (!c.bloques.length) return { ok: false, error: 'Indica al menos un pabellón compatible.' }
  if (c.duracion == null || c.duracion <= 0) return { ok: false, error: 'Falta la duración en minutos.' }
  const prep = preparacionIso(c.preparacionHasta)
  if (!prep) return { ok: false, error: 'Falta la fecha de vigencia de la preparación.' }
  return {
    ok: true,
    valor: {
      external_candidate_id: c.backend?.externalCandidateId ?? null,
      patient: paciente.valor,
      specialty,
      compatible_blocks: [...new Set(c.bloques.map((b) => bloqueDesdePabellon(b)))],
      estimated_duration_minutes: Math.round(c.duracion),
      preparation_valid_until: prep,
      required_notice_margin_minutes: Math.max(0, Math.round((Number.isFinite(c.avisoMinimoHoras) ? c.avisoMinimoHoras : 24) * 60)),
      requires_bed: c.requiereCama,
      bed_type: null,
      required_supplies: c.insumos
        .split(/[,|]/)
        .map((x) => x.trim())
        .filter(Boolean),
      priority: Math.max(1, Math.round(Number.isFinite(c.prioridad) ? c.prioridad : 99)),
      is_reserve: c.reserva,
    },
  }
}

/** Cambios de un candidato del backend → cuerpo de PATCH /candidates/{id}. */
export function candidatoAUpdate(c: Candidato, patch: Partial<Candidato>): Resultado<UpdateCandidateRequest | null> {
  const meta = c.backend
  if (!meta) return { ok: false, error: 'El candidato no viene del backend.' }
  const cambia = <K extends keyof Candidato>(k: K) => k in patch && JSON.stringify(patch[k]) !== JSON.stringify(c[k])
  if (cambia('nombre') || cambia('telefono') || cambia('nacimiento'))
    return { ok: false, error: 'El backend no permite cambiar nombre, teléfono ni nacimiento de un preparado ya registrado.' }
  const body: UpdateCandidateRequest = { expected_version: meta.candidateVersion }
  let algo = false
  if (cambia('especialidad')) {
    const code = especialidadCodigo(patch.especialidad)
    if (!code) return { ok: false, error: 'Falta la especialidad.' }
    body.specialty = code
    algo = true
  }
  if (cambia('bloques')) {
    const b = patch.bloques ?? []
    if (!b.length) return { ok: false, error: 'Indica al menos un pabellón compatible.' }
    body.compatible_blocks = [...new Set(b.map((x) => bloqueDesdePabellon(x)))]
    algo = true
  }
  if (cambia('duracion')) {
    if (patch.duracion == null || patch.duracion <= 0) return { ok: false, error: 'La duración debe ser mayor que cero.' }
    body.estimated_duration_minutes = Math.round(patch.duracion)
    algo = true
  }
  if (cambia('preparacionHasta')) {
    const prep = preparacionIso(patch.preparacionHasta ?? '')
    if (!prep) return { ok: false, error: 'Falta la fecha de vigencia de la preparación.' }
    body.preparation_valid_until = prep
    algo = true
  }
  if (cambia('avisoMinimoHoras')) {
    body.required_notice_margin_minutes = Math.max(0, Math.round((patch.avisoMinimoHoras ?? 0) * 60))
    algo = true
  }
  if (cambia('requiereCama')) {
    body.requires_bed = !!patch.requiereCama
    algo = true
  }
  if (cambia('insumos')) {
    body.required_supplies = (patch.insumos ?? '')
      .split(/[,|]/)
      .map((x) => x.trim())
      .filter(Boolean)
    algo = true
  }
  if (cambia('prioridad')) {
    body.priority = Math.max(1, Math.round(patch.prioridad ?? 99))
    algo = true
  }
  if (cambia('reserva')) {
    body.is_reserve = !!patch.reserva
    algo = true
  }
  return { ok: true, valor: algo ? body : null }
}

// ---------- CSV de importación (plantillas del contrato) ----------

export const COLUMNAS_CSV_TABLA = [
  'external_row_id',
  'service_date',
  'start_time',
  'duration_minutes',
  'operating_room',
  'block_code',
  'specialty',
  'procedure_name',
  'patient_full_name',
  'patient_phone_e164',
  'patient_birth_date',
  'patient_identity_code',
  'representative_name',
  'representative_phone_e164',
  'representative_relationship',
  'requires_bed',
  'bed_type',
  'required_supplies',
  'bed_available',
  'supplies_available',
  'preop_instructions',
] as const

export const COLUMNAS_CSV_PREPARADOS = [
  'external_candidate_id',
  'patient_full_name',
  'patient_phone_e164',
  'patient_birth_date',
  'patient_identity_code',
  'representative_name',
  'representative_phone_e164',
  'representative_relationship',
  'specialty',
  'compatible_blocks',
  'estimated_duration_minutes',
  'preparation_valid_until',
  'required_notice_margin_minutes',
  'requires_bed',
  'bed_type',
  'required_supplies',
  'priority',
  'is_reserve',
] as const

function celdaCsv(v: string | number | boolean | null | undefined): string {
  const s = v == null ? '' : String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function csv(columnas: readonly string[], filas: Record<string, string | number | boolean | null>[]): string {
  return [columnas.join(','), ...filas.map((f) => columnas.map((c) => celdaCsv(f[c])).join(','))].join('\r\n') + '\r\n'
}

/** Filas leídas del CSV de la UI → CSV `surgical_table` del contrato (el backend valida cada fila). */
export function filasACsvTabla(filas: Fila[], camasDisponibles: boolean): string {
  return csv(
    COLUMNAS_CSV_TABLA,
    filas.map((f) => {
      const tel = normalizarTelefonoE164(f.telefono) ?? f.telefono
      const nac = fechaApi(f.nacimiento) ?? f.nacimiento
      return {
        external_row_id: idExterno('UI', [f.fecha, f.hora, f.pabellon, tel].join('|')),
        service_date: f.fecha,
        start_time: f.hora,
        duration_minutes: f.duracion ?? '',
        operating_room: f.pabellon,
        block_code: bloqueDesdePabellon(f.pabellon),
        specialty: especialidadCodigo(f.especialidad),
        procedure_name: f.especialidad,
        patient_full_name: f.paciente,
        patient_phone_e164: tel,
        patient_birth_date: nac,
        patient_identity_code: codigoIdentidadFicticio(`${f.paciente.trim()}|${nac}`),
        representative_name: '',
        representative_phone_e164: '',
        representative_relationship: '',
        requires_bed: false,
        bed_type: '',
        required_supplies: '',
        bed_available: camasDisponibles,
        supplies_available: true,
        preop_instructions: f.indicaciones,
      }
    }),
  )
}

/** Preparados leídos del CSV de la UI → CSV `prepared_candidates` del contrato. */
export function candidatosACsv(cands: Candidato[]): string {
  return csv(
    COLUMNAS_CSV_PREPARADOS,
    cands.map((c) => {
      const tel = normalizarTelefonoE164(c.telefono) ?? c.telefono
      const nac = fechaApi(c.nacimiento) ?? c.nacimiento
      return {
        external_candidate_id: idExterno('UIC', `${c.nombre.trim().toLowerCase()}|${tel}`),
        patient_full_name: c.nombre,
        patient_phone_e164: tel,
        patient_birth_date: nac,
        patient_identity_code: codigoIdentidadFicticio(`${c.nombre.trim()}|${nac}`),
        representative_name: '',
        representative_phone_e164: '',
        representative_relationship: '',
        specialty: especialidadCodigo(c.especialidad),
        compatible_blocks: [...new Set(c.bloques.map((b) => bloqueDesdePabellon(b)))].join('|'),
        estimated_duration_minutes: c.duracion ?? '',
        preparation_valid_until: preparacionIso(c.preparacionHasta) ?? c.preparacionHasta,
        required_notice_margin_minutes: Math.max(0, Math.round((Number.isFinite(c.avisoMinimoHoras) ? c.avisoMinimoHoras : 24) * 60)),
        requires_bed: c.requiereCama,
        bed_type: '',
        required_supplies: c.insumos
          .split(/[,|]/)
          .map((x) => x.trim())
          .filter(Boolean)
          .join('|'),
        priority: Math.max(1, Math.round(Number.isFinite(c.prioridad) ? c.prioridad : 99)),
        is_reserve: c.reserva,
      }
    }),
  )
}
