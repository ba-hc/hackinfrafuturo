// Laboratorio de pruebas (#/pruebas): los dos flujos principales, conectados al
// backend local real (127.0.0.1:8000). Aquí viven los datos sintéticos por
// defecto, las guías de qué decir en cada llamada y la lectura de lo que
// responde el backend. Las llamadas las hace el backend (Twilio + ElevenLabs) y la
// extracción la hace Mistral en el backend; el navegador solo consulta y decide.
//
// Teléfonos: números de prueba autorizados por el equipo. Nunca datos de pacientes.

import type { Alert, CaseStatus, ContactAttempt, ConversationalOutcome, ReplacementOffer, SlotStatus } from './api'
import type { LabCandidato, LabCupo, LabPersona, LabSnapshot } from './backendBridge'
import { lineasDesdeTranscript } from './apiMapper'
import { nextWorkday } from './format'
import type { Linea } from './types'

// ---------- Datos sintéticos por defecto ----------

export const ESPECIALIDADES_LAB: { codigo: string; etiqueta: string }[] = [
  { codigo: 'general_surgery', etiqueta: 'Cirugía general' },
  { codigo: 'traumatology', etiqueta: 'Traumatología' },
  { codigo: 'urology', etiqueta: 'Urología' },
  { codigo: 'gynecology', etiqueta: 'Ginecología' },
  { codigo: 'ophthalmology', etiqueta: 'Oftalmología' },
  { codigo: 'otolaryngology', etiqueta: 'Otorrinolaringología' },
  { codigo: 'pediatric_surgery', etiqueta: 'Cirugía infantil' },
]

const benjamin = (codigo: string): LabPersona => ({ nombre: 'Benjamín Henríquez', telefonoE164: '+56937330143', nacimiento: '1990-03-14', codigo })

/** Flujo 1: Benjamín confirma su cirugía de las 09:00 en Pabellón 1. */
export function cupoFlujo1(): LabCupo {
  return {
    fecha: nextWorkday(),
    hora: '09:00',
    pabellon: 'Pabellón 1',
    bloque: 'PAB-1-M',
    especialidad: 'general_surgery',
    duracion: 60,
    procedimiento: 'Colecistectomía laparoscópica',
    indicaciones: 'Ayuno desde las 22:00 del día anterior. Traer exámenes de sangre.',
    paciente: benjamin('FICT-001001'),
  }
}

/** Flujo 2: cupo de Benjamín de las 10:30 en Pabellón 2, que no podrá usar. */
export function cupoFlujo2(): LabCupo {
  return {
    fecha: nextWorkday(),
    hora: '10:30',
    pabellon: 'Pabellón 2',
    bloque: 'PAB-2-M',
    especialidad: 'general_surgery',
    duracion: 60,
    procedimiento: 'Hernioplastía inguinal',
    indicaciones: 'Ayuno desde las 22:00 del día anterior. Suspender anticoagulante 7 días antes.',
    paciente: benjamin('FICT-001002'),
  }
}

/** Flujo 2: Jorge Slimming, preparado 100 % compatible con PAB-2-M y primero de la lista. */
export function candidatoFlujo2(): LabCandidato {
  return {
    persona: { nombre: 'Jorge Slimming', telefonoE164: '+56926474022', nacimiento: '1988-07-22', codigo: 'FICT-002001' },
    especialidad: 'general_surgery',
    bloques: ['PAB-2-M'],
    duracion: 60,
    prioridad: 1,
    vigenciaDias: 30,
  }
}

// ---------- Validación del formulario ----------

const RE_TEL = /^\+569[0-9]{8}$/
const RE_SINTETICO = /^\+56900000[0-9]{3}$/
const RE_CODIGO = /^FICT-[0-9]{6}$/
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/
const RE_HORA = /^([01][0-9]|2[0-3]):[0-5][0-9]$/

function errorPersona(p: LabPersona, quien: string): string | null {
  if (!p.nombre.trim()) return `Falta el nombre de ${quien}.`
  if (!RE_TEL.test(p.telefonoE164)) return `El teléfono de ${quien} debe ser un móvil chileno +569XXXXXXXX.`
  if (RE_SINTETICO.test(p.telefonoE164)) return `El teléfono de ${quien} es del rango sintético +56 9 0000 0xxx: el backend real no lo marca.`
  if (!RE_FECHA.test(p.nacimiento)) return `Falta la fecha de nacimiento de ${quien}.`
  if (!RE_CODIGO.test(p.codigo)) return `El código de ${quien} debe tener el formato FICT-000000.`
  return null
}

export function errorCupo(c: LabCupo): string | null {
  if (!RE_FECHA.test(c.fecha)) return 'Falta la fecha de servicio.'
  if (!RE_HORA.test(c.hora)) return 'La hora debe tener el formato HH:MM.'
  if (!c.pabellon.trim()) return 'Falta el pabellón.'
  if (!c.bloque.trim()) return 'Falta el bloque.'
  if (!/^[a-z][a-z0-9_]*$/.test(c.especialidad)) return 'Falta la especialidad.'
  if (!Number.isFinite(c.duracion) || c.duracion < 1) return 'La duración debe ser mayor que cero.'
  if (!c.procedimiento.trim()) return 'Falta el procedimiento.'
  if (!c.indicaciones.trim()) return 'Faltan las indicaciones del guion.'
  return errorPersona(c.paciente, 'el paciente')
}

export function errorCandidato(c: LabCandidato): string | null {
  return errorPersona(c.persona, 'el preparado')
}

// ---------- Textos para las guías ----------

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

/** '1990-03-14' → '14 de marzo de 1990'. */
export function fechaEnPalabras(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return iso
  return `${Number(m[3])} de ${MESES[Number(m[2]) - 1] ?? m[2]} de ${m[1]}`
}

/** '+56937330143' → '+56 9 3733 0143'. */
export function telefonoVisible(e164: string): string {
  return RE_TEL.test(e164) ? `+56 9 ${e164.slice(4, 8)} ${e164.slice(8)}` : e164
}

export function primerNombre(nombre: string): string {
  return nombre.trim().split(/\s+/)[0] || nombre
}

/** Hora del ayuno citada en las indicaciones ('22:00'), si la hay. */
function horaAyuno(indicaciones: string): string | null {
  return indicaciones.match(/ayuno[^.]*?(\d{1,2}:\d{2})/i)?.[1] ?? null
}

export interface Frase {
  /** Lo que pregunta Eloísa (resumen). */
  momento: string
  /** Lo que conviene decir, textual. */
  decir: string
}

export function guiaFlujo1(c: LabCupo): Frase[] {
  const p = c.paciente
  const ayuno = horaAyuno(c.indicaciones) ?? '22:00'
  return [
    { momento: 'Identidad', decir: `«Sí, soy ${p.nombre}. Nací el ${fechaEnPalabras(p.nacimiento)}.» Si pide el código: «${p.codigo}».` },
    { momento: 'Ayuno', decir: `«Entendido: ayuno desde las ${ayuno} del día anterior.» (repite la indicación con tus palabras)` },
    { momento: 'Asistencia', decir: `«Sí, confirmo que voy a asistir a las ${c.hora}.»` },
    { momento: 'Medicamentos', decir: '«No tengo medicamentos pendientes de suspender.»' },
    { momento: 'Exámenes', decir: '«Sí, tengo listos mis exámenes de sangre.»' },
  ]
}

export interface LlamadaGuia {
  titulo: string
  telefono: string
  frases: Frase[]
  esperado: string
}

export function guiaFlujo2(c: LabCupo, cand: LabCandidato): LlamadaGuia[] {
  const p = c.paciente
  const j = cand.persona
  const ayuno = horaAyuno(c.indicaciones) ?? '22:00'
  return [
    {
      titulo: `Llamada a ${primerNombre(p.nombre)}`,
      telefono: telefonoVisible(p.telefonoE164),
      frases: [
        { momento: 'Identidad', decir: `«Soy ${p.nombre}, nací el ${fechaEnPalabras(p.nacimiento)}.» Código si lo pide: «${p.codigo}».` },
        { momento: 'Opción A · alerta', decir: '«Sigo tomando el anticoagulante, nadie me dijo que lo suspendiera.» o «Desayuné hoy y tengo fiebre.»' },
        { momento: 'Opción B · postergación', decir: '«No puedo asistir ese día, necesito postergar.»' },
      ],
      esperado: `A deja una alerta abierta para revisión humana; B registra la postergación. En ambos casos el backend deja el cupo en riesgo y empieza a sondear a ${primerNombre(j.nombre)}.`,
    },
    {
      titulo: `Sondeo a ${primerNombre(j.nombre)}`,
      telefono: telefonoVisible(j.telefonoE164),
      frases: [
        {
          momento: 'Disponibilidad',
          decir: `«Soy ${j.nombre}, nací el ${fechaEnPalabras(j.nacimiento)}, mi código es ${j.codigo}. Sí, tengo disponibilidad para asistir.»`,
        },
      ],
      esperado: 'La oferta pasa a «Disponible» y se habilita la aprobación.',
    },
    {
      titulo: `Citación a ${primerNombre(j.nombre)}`,
      telefono: telefonoVisible(j.telefonoE164),
      frases: [{ momento: 'Ratificación', decir: `«Sí, confirmo que asistiré, con ayuno desde las ${ayuno} del día anterior.»` }],
      esperado: `El cupo queda reasignado a ${j.nombre}.`,
    },
  ]
}

// ---------- Lectura de lo que responde el backend ----------

export type Tono = 'ok' | 'warn' | 'bad' | 'info' | 'live' | 'idle'
export interface Etiqueta {
  texto: string
  tono: Tono
}

const PROPOSITOS_CONFIRMACION = new Set<ContactAttempt['purpose']>(['notice', 'confirmation', 'notice_and_confirmation'])
const EN_LINEA = new Set<ContactAttempt['technical_status']>(['dispatching', 'initiated', 'in_progress'])

const ultimo = <T>(xs: T[]): T | null => (xs.length ? xs[xs.length - 1] : null)

/** Último intento de aviso y confirmación al paciente original del cupo. */
export function llamadaOriginal(s: LabSnapshot): ContactAttempt | null {
  const original = s.slot.original_case_id
  return ultimo(s.intentos.filter((a) => PROPOSITOS_CONFIRMACION.has(a.purpose) && (!original || !a.case_id || a.case_id === original) && !a.candidate_id))
}

export function etapaIntento(a: ContactAttempt | null): Etiqueta {
  if (!a) return { texto: 'Sin llamada todavía', tono: 'idle' }
  switch (a.technical_status) {
    case 'scheduled':
      return a.attempt_number > 1 ? { texto: `Reintento ${a.attempt_number} programado`, tono: 'info' } : { texto: 'En cola para marcar', tono: 'info' }
    case 'dispatching':
    case 'initiated':
      return { texto: 'Marcando', tono: 'live' }
    case 'in_progress':
      return { texto: 'En curso', tono: 'live' }
    case 'completed':
      return { texto: 'Completado', tono: 'ok' }
    case 'busy':
      return { texto: 'Ocupado', tono: 'warn' }
    case 'no_answer':
      return { texto: 'No contesta', tono: 'warn' }
    case 'voicemail_or_no_conversation':
      return { texto: 'Buzón o sin conversación', tono: 'warn' }
    case 'call_dropped':
      return { texto: 'Llamada cortada', tono: 'warn' }
    case 'provider_failed':
      return { texto: 'Falló el proveedor', tono: 'bad' }
    case 'dispatch_uncertain':
      return { texto: 'Despacho incierto: revisar antes de volver a marcar', tono: 'bad' }
    case 'cancelled':
      return { texto: 'Cancelado', tono: 'idle' }
    case 'recorded_manually':
      return { texto: 'Registrado a mano', tono: 'info' }
  }
}

export function enLinea(a: ContactAttempt | null): boolean {
  return !!a && EN_LINEA.has(a.technical_status)
}

const RESULTADO: Record<ConversationalOutcome, Etiqueta> = {
  confirmed: { texto: 'Confirmó', tono: 'ok' },
  postponed: { texto: 'Pide postergar', tono: 'warn' },
  rejected: { texto: 'Rechaza', tono: 'warn' },
  no_contact: { texto: 'Sin contacto', tono: 'warn' },
  alert: { texto: 'Alerta para revisión humana', tono: 'warn' },
  critical_risk: { texto: 'Riesgo grave', tono: 'bad' },
}

/** Resultado conversacional, o el estado de la extracción si Mistral aún no responde. */
export function resultadoIntento(a: ContactAttempt | null): Etiqueta | null {
  if (!a) return null
  if (a.conversational_outcome) {
    const base = RESULTADO[a.conversational_outcome]
    if (a.conversational_outcome === 'confirmed' && a.purpose === 'availability_probe')
      return { texto: a.extracted_payload?.conditional_availability_notes ? 'Disponible con condiciones' : 'Disponible', tono: 'ok' }
    if (a.conversational_outcome === 'confirmed' && a.purpose === 'citation') return { texto: 'Confirma la citación', tono: 'ok' }
    return base
  }
  if (a.technical_status === 'completed' && a.extraction_status === 'pending') return { texto: 'Mistral analizando la transcripción…', tono: 'live' }
  if (a.extraction_status === 'invalid_schema') return { texto: 'Mistral no devolvió un resultado válido: queda para revisión', tono: 'bad' }
  return null
}

export function lineasDe(a: ContactAttempt | null): Linea[] {
  return lineasDesdeTranscript(a?.transcript)
}

export interface Capsula {
  campo: 'Identidad' | 'Asistencia' | 'Ayuno' | 'Medicamentos' | 'Exámenes'
  valor: string
  tono: Tono
}

/** Datos estructurados que Mistral extrajo de la conversación. */
export function capsulasExtraidas(a: ContactAttempt | null): Capsula[] {
  const p = a?.extracted_payload ?? null
  const prep = p?.reported_preparation ?? null
  const alerta = a?.conversational_outcome === 'alert' || a?.conversational_outcome === 'critical_risk'
  const sinDato = (campo: Capsula['campo']): Capsula => ({ campo, valor: 'Sin dato', tono: 'idle' })
  const identidad: Capsula =
    p?.identity_verified === true
      ? { campo: 'Identidad', valor: p.answered_by_type === 'authorized_representative' ? 'Verificada (representante)' : 'Verificada', tono: 'ok' }
      : p?.identity_verified === false
        ? { campo: 'Identidad', valor: 'No verificada', tono: 'warn' }
        : sinDato('Identidad')
  const asistencia: Capsula =
    prep?.attendance_confirmed === true
      ? { campo: 'Asistencia', valor: 'Confirma que asistirá', tono: 'ok' }
      : prep?.attendance_confirmed === false
        ? { campo: 'Asistencia', valor: p?.alternative_availability ? `No asistirá · ${p.alternative_availability}` : 'No asistirá', tono: 'warn' }
        : p?.alternative_availability
          ? { campo: 'Asistencia', valor: p.alternative_availability, tono: 'warn' }
          : sinDato('Asistencia')
  const ayuno: Capsula =
    prep?.fasting_understood === true
      ? { campo: 'Ayuno', valor: prep.key_instruction_repeated ? 'Repite la indicación' : 'Entiende el ayuno', tono: 'ok' }
      : prep?.fasting_understood === false
        ? { campo: 'Ayuno', valor: 'No cumple o no entiende el ayuno', tono: 'warn' }
        : sinDato('Ayuno')
  const medicamentos: Capsula = prep?.medications_reported ? { campo: 'Medicamentos', valor: prep.medications_reported, tono: alerta ? 'warn' : 'ok' } : sinDato('Medicamentos')
  const examenes: Capsula =
    prep?.labs_ready === true
      ? { campo: 'Exámenes', valor: 'Listos', tono: 'ok' }
      : prep?.labs_ready === false
        ? { campo: 'Exámenes', valor: 'Pendientes', tono: 'warn' }
        : sinDato('Exámenes')
  return [identidad, asistencia, ayuno, medicamentos, examenes]
}

export function estadoCupo(status: SlotStatus, caso: CaseStatus | null | undefined): Etiqueta {
  switch (status) {
    case 'scheduled':
      if (caso === 'contact_in_progress') return { texto: 'Contactando', tono: 'live' }
      if (caso === 'alert_review') return { texto: 'Alerta en revisión', tono: 'warn' }
      return { texto: 'Pendiente de confirmar', tono: 'info' }
    case 'confirmed':
      return { texto: 'Confirmada', tono: 'ok' }
    case 'at_risk':
      return { texto: 'En riesgo', tono: 'warn' }
    case 'reassignment_pending':
      return { texto: 'Reasignación en curso', tono: 'live' }
    case 'reassigned':
      return { texto: 'Reasignado', tono: 'ok' }
    case 'completed':
      return { texto: 'Realizada', tono: 'ok' }
    case 'suspended':
      return { texto: 'Suspendida', tono: 'bad' }
  }
}

export function estadoOferta(o: ReplacementOffer | null): Etiqueta {
  if (!o) return { texto: 'Sin oferta todavía', tono: 'idle' }
  switch (o.status) {
    case 'probe_pending':
      return { texto: 'Sondeo en cola', tono: 'info' }
    case 'probe_in_progress':
      return { texto: 'Sondeo en curso', tono: 'live' }
    case 'probe_available':
      return o.conditional_availability_notes ? { texto: 'Disponible con condiciones', tono: 'ok' } : { texto: 'Disponible', tono: 'ok' }
    case 'probe_declined':
      return { texto: 'No disponible', tono: 'warn' }
    case 'probe_no_contact':
      return { texto: 'Sin contacto en el sondeo', tono: 'warn' }
    case 'approved_queued_backup':
      return { texto: 'Suplente en espera', tono: 'info' }
    case 'citation_in_progress':
      return { texto: 'Citación en curso', tono: 'live' }
    case 'citation_confirmed':
      return { texto: 'Citación confirmada', tono: 'ok' }
    case 'citation_declined':
      return { texto: 'Declinó la citación', tono: 'warn' }
    case 'citation_expired':
      return { texto: 'Citación vencida', tono: 'warn' }
    case 'closed_obsolete':
      return { texto: 'Oferta cerrada', tono: 'idle' }
  }
}

// ---------- Flujo 2: pasos derivados del backend ----------

export type EstadoPaso = 'pendiente' | 'activo' | 'hecho' | 'error'

/** Acciones de coordinación disponibles; se evalúan por separado (una alerta abierta no bloquea la aprobación). */
export interface AccionesFlujo2 {
  pasarARiesgo: boolean
  iniciarSondeo: boolean
  aprobar: boolean
}

export interface Flujo2 {
  original: ContactAttempt | null
  alertaAbierta: Alert | null
  alertaResuelta: Alert | null
  oferta: ReplacementOffer | null
  intentoSondeo: ContactAttempt | null
  intentoCitacion: ContactAttempt | null
  /** Ofertas abiertas a otros preparados (el sondeo automático llama a todos los compatibles). */
  otrasOfertas: ReplacementOffer[]
  pasos: [EstadoPaso, EstadoPaso, EstadoPaso, EstadoPaso, EstadoPaso]
  acciones: AccionesFlujo2
  /** El original confirmó: el cupo no quedó en riesgo y no hay reemplazo que buscar. */
  originalConfirmo: boolean
  reasignado: boolean
}

const ABIERTA = (a: Alert) => a.status === 'open' || a.status === 'in_review'
const FALLO_LLAMADA = new Set<ContactAttempt['technical_status']>(['busy', 'no_answer', 'voicemail_or_no_conversation', 'call_dropped', 'provider_failed', 'dispatch_uncertain'])
const OFERTA_SONDEO_ACTIVA = new Set<ReplacementOffer['status']>(['probe_pending', 'probe_in_progress'])
const OFERTA_REINTENTABLE = new Set<ReplacementOffer['status']>(['probe_declined', 'probe_no_contact', 'closed_obsolete'])
const OFERTA_CITACION_FALLIDA = new Set<ReplacementOffer['status']>(['citation_declined', 'citation_expired'])
const OFERTA_ABIERTA = new Set<ReplacementOffer['status']>(['probe_pending', 'probe_in_progress', 'probe_available', 'approved_queued_backup', 'citation_in_progress'])
const EN_REEMPLAZO = new Set<SlotStatus>(['at_risk', 'reassignment_pending', 'reassigned'])

export function derivarFlujo2(s: LabSnapshot, candidateId: string | null): Flujo2 {
  const slot = s.slot
  const original = llamadaOriginal(s)
  const alertas = s.alertas
  const alertaAbierta = ultimo(alertas.filter(ABIERTA))
  const alertaResuelta = ultimo(alertas.filter((a) => !ABIERTA(a)))
  const ofertas = (s.ofertas?.offers ?? []).slice()
  const delCandidato = ofertas.filter((o) => o.candidate_id === candidateId).sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at))
  const oferta = ultimo(delCandidato)
  const intentoSondeo = ultimo(s.intentos.filter((a) => a.purpose === 'availability_probe' && a.candidate_id === candidateId))
  const intentoCitacion = ultimo(s.intentos.filter((a) => a.purpose === 'citation' && a.candidate_id === candidateId))
  const otrasOfertas = ofertas.filter((o) => o.candidate_id !== candidateId && OFERTA_ABIERTA.has(o.status))
  const aprobada = !!s.ofertas?.approval || oferta?.stage === 'citation'
  const reasignado = slot.status === 'reassigned' && oferta?.status === 'citation_confirmed'
  const originalConfirmo = slot.status === 'confirmed' && original?.conversational_outcome === 'confirmed'

  // Paso 1: llamada al original.
  let p1: EstadoPaso = 'pendiente'
  if (original) {
    if (EN_REEMPLAZO.has(slot.status) || original.conversational_outcome) p1 = 'hecho'
    else if (FALLO_LLAMADA.has(original.technical_status)) p1 = 'error'
    else p1 = 'activo'
  }

  // Paso 2: decisión de coordinación (pasar a riesgo y sondear).
  let p2: EstadoPaso = 'pendiente'
  if (alertaAbierta) p2 = 'activo'
  else if (oferta || aprobada || slot.status === 'reassignment_pending' || slot.status === 'reassigned') p2 = 'hecho'
  else if (slot.status === 'at_risk') p2 = alertaResuelta || original?.conversational_outcome === 'postponed' ? 'hecho' : 'activo'

  // Paso 3: sondeo al preparado.
  let p3: EstadoPaso = 'pendiente'
  if (oferta) {
    if (oferta.status === 'probe_available' || oferta.stage === 'citation') p3 = 'hecho'
    else if (OFERTA_SONDEO_ACTIVA.has(oferta.status)) p3 = 'activo'
    else if (OFERTA_REINTENTABLE.has(oferta.status)) p3 = 'error'
  }

  // Paso 4: aprobación de coordinación.
  let p4: EstadoPaso = 'pendiente'
  if (aprobada || slot.status === 'reassignment_pending' || slot.status === 'reassigned') p4 = 'hecho'
  else if (oferta?.status === 'probe_available' && slot.status === 'at_risk') p4 = 'activo'

  // Paso 5: citación y ratificación.
  let p5: EstadoPaso = 'pendiente'
  if (reasignado) p5 = 'hecho'
  else if (oferta && OFERTA_CITACION_FALLIDA.has(oferta.status)) p5 = 'error'
  else if (oferta?.status === 'citation_in_progress' || slot.status === 'reassignment_pending') p5 = 'activo'

  const cerrado = slot.status === 'suspended' || slot.status === 'completed' || slot.status === 'reassigned' || slot.status === 'reassignment_pending'
  const enRiesgoSinAprobar = slot.status === 'at_risk' && !s.ofertas?.approval
  const acciones: AccionesFlujo2 = {
    pasarARiesgo: !!alertaAbierta && !cerrado,
    iniciarSondeo: enRiesgoSinAprobar && !!candidateId && (!oferta || OFERTA_REINTENTABLE.has(oferta.status)),
    aprobar: enRiesgoSinAprobar && !!candidateId && oferta?.status === 'probe_available',
  }

  return {
    original,
    alertaAbierta,
    alertaResuelta,
    oferta,
    intentoSondeo,
    intentoCitacion,
    otrasOfertas,
    pasos: [p1, p2, p3, p4, p5],
    acciones,
    originalConfirmo,
    reasignado,
  }
}

// ---------- Memoria del laboratorio (sobrevive al ir y volver del escenario) ----------

export interface EjecucionLab {
  slotId: string
  fecha: string
  hora: string
  candidateId: string | null
  iniciada: string
  avisos: string[]
}

export interface MemoriaLab {
  pestana: 1 | 2
  form1: LabCupo
  form2: LabCupo
  cand2: LabCandidato
  flujo1: EjecucionLab | null
  flujo2: EjecucionLab | null
}

const CLAVE = 'eloisa:laboratorio:flujos:v1'

function inicial(): MemoriaLab {
  return { pestana: 1, form1: cupoFlujo1(), form2: cupoFlujo2(), cand2: candidatoFlujo2(), flujo1: null, flujo2: null }
}

const esObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown, def: string) => (typeof v === 'string' ? v : def)
const num = (v: unknown, def: number) => (typeof v === 'number' && Number.isFinite(v) ? v : def)

function leerPersona(v: unknown, def: LabPersona): LabPersona {
  if (!esObj(v)) return def
  return { nombre: str(v.nombre, def.nombre), telefonoE164: str(v.telefonoE164, def.telefonoE164), nacimiento: str(v.nacimiento, def.nacimiento), codigo: str(v.codigo, def.codigo) }
}

function leerCupo(v: unknown, def: LabCupo): LabCupo {
  if (!esObj(v)) return def
  // Una fecha de servicio ya pasada vuelve al próximo día hábil.
  const fecha = str(v.fecha, def.fecha)
  return {
    fecha: RE_FECHA.test(fecha) && fecha >= hoyLocal() ? fecha : def.fecha,
    hora: str(v.hora, def.hora),
    pabellon: str(v.pabellon, def.pabellon),
    bloque: str(v.bloque, def.bloque),
    especialidad: str(v.especialidad, def.especialidad),
    duracion: num(v.duracion, def.duracion),
    procedimiento: str(v.procedimiento, def.procedimiento),
    indicaciones: str(v.indicaciones, def.indicaciones),
    paciente: leerPersona(v.paciente, def.paciente),
  }
}

function leerCandidato(v: unknown, def: LabCandidato): LabCandidato {
  if (!esObj(v)) return def
  const persona = leerPersona(v.persona, def.persona)
  // Migra el teléfono antiguo de prueba en sesiones ya abiertas.
  const personaActualizada = persona.telefonoE164 === '+56926475022' ? { ...persona, telefonoE164: def.persona.telefonoE164 } : persona
  return {
    persona: personaActualizada,
    especialidad: str(v.especialidad, def.especialidad),
    bloques: Array.isArray(v.bloques) && v.bloques.every((b) => typeof b === 'string') && v.bloques.length ? (v.bloques as string[]) : def.bloques,
    duracion: num(v.duracion, def.duracion),
    prioridad: num(v.prioridad, def.prioridad),
    vigenciaDias: num(v.vigenciaDias, def.vigenciaDias),
  }
}

function leerEjecucion(v: unknown): EjecucionLab | null {
  if (!esObj(v) || typeof v.slotId !== 'string' || !v.slotId) return null
  return {
    slotId: v.slotId,
    fecha: str(v.fecha, ''),
    hora: str(v.hora, ''),
    candidateId: typeof v.candidateId === 'string' ? v.candidateId : null,
    iniciada: str(v.iniciada, new Date().toISOString()),
    avisos: Array.isArray(v.avisos) ? v.avisos.filter((x): x is string => typeof x === 'string') : [],
  }
}

function hoyLocal(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function cargar(): MemoriaLab {
  const def = inicial()
  try {
    const raw = sessionStorage.getItem(CLAVE)
    const v: unknown = raw ? JSON.parse(raw) : null
    if (!esObj(v)) return def
    return {
      pestana: v.pestana === 2 ? 2 : 1,
      form1: leerCupo(v.form1, def.form1),
      form2: leerCupo(v.form2, def.form2),
      cand2: leerCandidato(v.cand2, def.cand2),
      flujo1: leerEjecucion(v.flujo1),
      flujo2: leerEjecucion(v.flujo2),
    }
  } catch {
    return def
  }
}

let memoria: MemoriaLab = cargar()
const oyentes = new Set<() => void>()

export function getMemoriaLab(): MemoriaLab {
  return memoria
}

export function suscribirMemoriaLab(l: () => void): () => void {
  oyentes.add(l)
  return () => {
    oyentes.delete(l)
  }
}

export function actualizarMemoriaLab(fn: (m: MemoriaLab) => MemoriaLab) {
  const next = fn(memoria)
  if (next === memoria) return
  memoria = next
  try {
    sessionStorage.setItem(CLAVE, JSON.stringify(memoria))
  } catch {
    /* sin espacio: sigue en memoria */
  }
  oyentes.forEach((l) => l())
}

/** Vuelve a los datos sintéticos por defecto de un flujo y olvida su seguimiento. */
export function restablecerFlujo(n: 1 | 2) {
  const def = inicial()
  actualizarMemoriaLab((m) => (n === 1 ? { ...m, form1: def.form1, flujo1: null } : { ...m, form2: def.form2, cand2: def.cand2, flujo2: null }))
}
