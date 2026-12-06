import type { Alerta, Candidato, Estado, Fila, Intento, Proposito, Reemplazo } from './types'
import { getState, setState } from './store'
import { uid } from './seed'
import { abrirReemplazoEn, elegibilidad, evento, nuevaAlerta } from './actions'
import { conversacionAviso, conversacionCitacion, conversacionConfirmacion, conversacionSondeo } from './guion'
import { fechaLarga, horaDe, minutos, ultimoDigito } from './format'
import { tieneErrores, validarFila } from './validation'

// Simulación de llamadas mientras no exista el backend con ElevenLabs y Twilio.
// Respeta las mismas reglas: se registra el intento antes de marcar, un intento
// a la vez por persona, reintentos dentro de la ventana y corte configurable.
// En la simulación, el último dígito del teléfono decide la respuesta.

const T_MARCAR = 1400
const T_LINEA = 650
const T_SIN_CONTACTO = 1800

const timers = new Set<ReturnType<typeof setTimeout>>()
function later(ms: number, fn: () => void) {
  const t = setTimeout(() => {
    timers.delete(t)
    fn()
  }, ms)
  timers.add(t)
}

const ahora = () => new Date().toISOString()

export type Respuesta = { ok: boolean; mensaje: string }

function pasoElCorte(s: Estado, at = new Date()): boolean {
  if (!/^\d{2}:\d{2}$/.test(s.config.corte)) return false
  return at.getHours() * 60 + at.getMinutes() >= minutos(s.config.corte)
}

function patchIntento(id: string, patch: Partial<Intento>) {
  setState((s) => ({ ...s, intentos: s.intentos.map((i) => (i.id === id ? { ...i, ...patch } : i)) }))
}

function intentoActivo(s: Estado, filaId: string, candidatoId: string | null = null) {
  return s.intentos.find(
    (i) => i.filaId === filaId && i.candidatoId === candidatoId && (i.estado === 'marcando' || i.estado === 'en_curso'),
  )
}

function crearIntento(_s: Estado, p: { filaId: string; candidatoId: string | null; proposito: Proposito; destinatario: string; telefono: string; numero: number }): Intento {
  return {
    id: uid(),
    ...p,
    previsto: ahora(),
    inicio: ahora(),
    fin: null,
    estado: 'marcando',
    resultado: null,
    datos: null,
    cita: null,
    condicion: null,
    transcripcion: [],
  }
}

/** Recorre la conversación línea por línea, como llega desde el proveedor. */
function reproducir(intentoId: string, lineas: Intento['transcripcion'], alTerminar: () => void) {
  if (!lineas.length) {
    later(T_SIN_CONTACTO, alTerminar)
    return
  }
  patchIntento(intentoId, { estado: 'en_curso' })
  lineas.forEach((l, idx) => {
    later(T_LINEA * (idx + 1), () => {
      const i = getState().intentos.find((x) => x.id === intentoId)
      if (!i || i.estado !== 'en_curso') return
      patchIntento(intentoId, { transcripcion: [...i.transcripcion, l] })
    })
  })
  later(T_LINEA * (lineas.length + 1), alTerminar)
}

function vigente(intentoId: string): Intento | null {
  const i = getState().intentos.find((x) => x.id === intentoId)
  if (!i || i.estado === 'cancelado' || i.estado === 'incierto' || i.estado === 'completado') return null
  return i
}

// ---------- Confirmación ----------

export function llamar(filaId: string): Respuesta {
  const s = getState()
  const f = s.filas.find((x) => x.id === filaId)
  if (!f) return { ok: false, mensaje: 'La fila ya no existe.' }
  if (f.estadoCirugia !== 'programada') return { ok: false, mensaje: 'La cirugía está suspendida o ya se marcó como realizada.' }
  if (s.jornadasCerradas.includes(f.fecha)) return { ok: false, mensaje: 'La jornada de esta cirugía ya está cerrada.' }
  if (intentoActivo(s, filaId)) return { ok: true, mensaje: `Ya hay una llamada en curso con ${f.paciente}.` }
  if (s.intentos.some((i) => i.filaId === filaId && i.estado === 'incierto'))
    return { ok: false, mensaje: 'Hay un intento incierto con esta persona. Revísalo antes de volver a marcar.' }
  if (tieneErrores(validarFila(f, s.filas))) return { ok: false, mensaje: `Corrige la fila de ${f.paciente || 'esta cirugía'} antes de llamar: tiene datos con error.` }

  const numero = f.intentos + 1
  const intento = crearIntento(s, { filaId, candidatoId: null, proposito: 'confirmacion', destinatario: f.paciente, telefono: f.telefono, numero })
  // Intento antes que llamada: queda registrado antes de marcar.
  setState((st) => ({
    ...st,
    intentos: [...st.intentos, intento],
    filas: st.filas.map((x) => (x.id === filaId ? { ...x, estadoContacto: 'llamando', intentos: numero, proximoIntento: null, actualizado: ahora() } : x)),
    eventos: [...st.eventos, evento('llamada', 'Agente', `Llama a ${f.paciente} para confirmar (intento ${numero} de ${st.config.maxIntentos}).`, filaId)],
  }))

  later(T_MARCAR, () => {
    if (!vigente(intento.id)) return
    const fila = getState().filas.find((x) => x.id === filaId)
    if (!fila) return patchIntento(intento.id, { estado: 'cancelado' })
    const res = conversacionConfirmacion(fila, ultimoDigito(fila.telefono), numero)
    reproducir(intento.id, res.lineas, () => {
      if (!vigente(intento.id)) return
      cerrarConfirmacion(intento.id, filaId, res)
    })
  })
  return { ok: true, mensaje: `Llamando a ${f.paciente}.` }
}

function cerrarConfirmacion(intentoId: string, filaId: string, res: ReturnType<typeof conversacionConfirmacion>) {
  setState((s) => {
    const f = s.filas.find((x) => x.id === filaId)
    if (!f) return s
    const intentos = s.intentos.map((i) =>
      i.id === intentoId ? { ...i, estado: 'completado' as const, fin: ahora(), resultado: res.resultado, datos: res.datos, cita: res.cita } : i,
    )
    let fila: Fila = { ...f, actualizado: ahora() }
    let alertas = s.alertas
    let reemplazos = s.reemplazos
    const eventos = [...s.eventos]
    const alerta = (a: Omit<Alerta, 'id' | 'creada' | 'estado' | 'decision' | 'nota' | 'resuelta'>) => {
      alertas = [...alertas, nuevaAlerta(a)]
    }
    switch (res.resultado) {
      case 'confirma':
        fila.estadoContacto = 'confirmada'
        eventos.push(evento('llamada', 'Agente', `${f.paciente} confirma su asistencia. Identidad comprobada. Medicamentos: ${res.datos?.medicamentos ?? '—'}. Exámenes: ${res.datos?.examenes ?? '—'}.`, filaId))
        break
      case 'ocupado':
      case 'no_contesta':
      case 'corte': {
        const motivo = res.resultado === 'ocupado' ? 'línea ocupada' : 'no contesta'
        if (f.intentos < s.config.maxIntentos && !pasoElCorte(s)) {
          const prox = new Date(Date.now() + s.config.intervaloMin * 60000).toISOString()
          fila.estadoContacto = 'reintento'
          fila.proximoIntento = prox
          eventos.push(evento('llamada', 'Agente', `Sin contacto con ${f.paciente} (${motivo}). Próximo intento a las ${horaDe(prox)}.`, filaId))
        } else {
          fila.estadoContacto = 'no_confirmada'
          fila.proximoIntento = null
          fila.estadoCupo = 'en_riesgo'
          reemplazos = abrirReemplazoEn({ ...s, reemplazos }, fila, 'no_confirmada')
          alerta({ filaId, intentoId, tipo: 'no_confirmada', motivo: `Sin contacto después de ${f.intentos} ${f.intentos === 1 ? 'intento' : 'intentos'}. Queda no confirmada.`, cita: null, prioridad: 'normal' })
          eventos.push(evento('alerta', 'Sistema', `${f.paciente} queda no confirmada: sin contacto al agotar los intentos. El cupo queda en riesgo.`, filaId))
        }
        break
      }
      case 'posterga':
        fila.estadoContacto = 'posterga'
        fila.estadoCupo = 'en_riesgo'
        reemplazos = abrirReemplazoEn({ ...s, reemplazos }, fila, 'posterga')
        alerta({ filaId, intentoId, tipo: 'posterga', motivo: 'No puede asistir. Prefiere la semana siguiente.', cita: res.cita, prioridad: 'normal' })
        eventos.push(evento('llamada', 'Agente', `${f.paciente} posterga su cirugía. El cupo queda en riesgo y se abre la búsqueda de reemplazo.`, filaId))
        break
      case 'rechaza':
        fila.estadoContacto = 'rechaza'
        alerta({ filaId, intentoId, tipo: 'rechaza', motivo: 'Duda sobre operarse. Pide hablar con su médico.', cita: res.cita, prioridad: 'normal' })
        eventos.push(evento('alerta', 'Agente', `${f.paciente} pide hablar con su médico antes de operarse. Pasa a revisión humana; la asignación no cambia.`, filaId))
        break
      case 'alerta':
        fila.estadoContacto = 'alerta'
        alerta({ filaId, intentoId, tipo: 'alerta', motivo: 'Anticoagulante sin suspender.', cita: res.cita, prioridad: 'normal' })
        eventos.push(evento('alerta', 'Agente', `Alerta en la llamada con ${f.paciente}: anticoagulante sin suspender. Coordinación decide mantener o suspender.`, filaId))
        break
      case 'riesgo_grave':
        fila.estadoContacto = 'riesgo_grave'
        alerta({ filaId, intentoId, tipo: 'riesgo_grave', motivo: 'Riesgo grave declarado en la llamada. El guion automático se cortó.', cita: res.cita, prioridad: 'urgente' })
        eventos.push(evento('alerta', 'Agente', `Riesgo grave en la llamada con ${f.paciente}. Revisión humana prioritaria.`, filaId))
        break
    }
    return { ...s, intentos, alertas, reemplazos, eventos, filas: s.filas.map((x) => (x.id === filaId ? fila : x)) }
  })
}

export function llamarVarias(ids: string[]): { llamadas: number; omitidas: number } {
  const s = getState()
  const set = new Set(ids)
  const filas = s.filas.filter((f) => set.has(f.id) && f.estadoContacto === 'pendiente' && f.estadoCirugia === 'programada')
  let llamadas = 0
  let omitidas = 0
  filas.forEach((f) => {
    if (tieneErrores(validarFila(f, s.filas))) {
      omitidas++
      return
    }
    later(llamadas * 900, () => llamar(f.id))
    llamadas++
  })
  return { llamadas, omitidas }
}

/** Un intento incierto se revisa antes de volver a marcar. */
export function revisarIncierto(intentoId: string) {
  setState((s) => {
    const i = s.intentos.find((x) => x.id === intentoId)
    if (!i || i.estado !== 'incierto') return s
    return {
      ...s,
      intentos: s.intentos.map((x) => (x.id === intentoId ? { ...x, estado: 'cancelado', fin: ahora() } : x)),
      filas: s.filas.map((f) => (f.id === i.filaId && f.estadoContacto === 'revision' ? { ...f, estadoContacto: 'pendiente' } : f)),
      alertas: s.alertas.map((a) => (a.intentoId === intentoId && a.estado === 'abierta' ? { ...a, estado: 'resuelta', decision: 'resuelta', resuelta: ahora(), nota: 'Revisado: se puede volver a marcar.' } : a)),
      eventos: [...s.eventos, evento('decision', 'Coordinación', `Revisó el intento incierto con ${i.destinatario}. Se puede volver a marcar.`, i.filaId)],
    }
  })
}

// ---------- Avisos de cambio ----------

export function avisarCambio(filaId: string): Respuesta {
  const s = getState()
  const f = s.filas.find((x) => x.id === filaId)
  if (!f) return { ok: false, mensaje: 'La fila ya no existe.' }
  if (intentoActivo(s, filaId)) return { ok: true, mensaje: `Ya hay una llamada en curso con ${f.paciente}.` }
  const texto = `Le llamo para avisarle un cambio en su cirugía: ahora es el ${fechaLarga(f.fecha).toLowerCase()} a las ${f.hora}, en ${f.pabellon}. Las indicaciones no cambian.`
  const intento = crearIntento(s, { filaId, candidatoId: null, proposito: 'aviso_cambio', destinatario: f.paciente, telefono: f.telefono, numero: 1 })
  setState((st) => ({ ...st, intentos: [...st.intentos, intento], eventos: [...st.eventos, evento('llamada', 'Agente', `Llama a ${f.paciente} para avisar un cambio de horario.`, filaId)] }))
  later(T_MARCAR, () => {
    if (!vigente(intento.id)) return
    const res = conversacionAviso(f.paciente, f.nacimiento, f.comuna, texto)
    reproducir(intento.id, res.lineas, () => {
      setState((st) => ({
        ...st,
        intentos: st.intentos.map((i) => (i.id === intento.id ? { ...i, estado: 'completado', fin: ahora(), resultado: 'informado', datos: res.datos } : i)),
        filas: st.filas.map((x) => (x.id === filaId ? { ...x, avisoCambio: 'hecho' } : x)),
        eventos: [...st.eventos, evento('llamada', 'Agente', `${f.paciente} recibió el aviso del cambio.`, filaId)],
      }))
    })
  })
  return { ok: true, mensaje: `Avisando el cambio a ${f.paciente}.` }
}

function avisarOriginal(r: Reemplazo, cupo: Fila) {
  const s = getState()
  const intento = crearIntento(s, { filaId: cupo.id, candidatoId: null, proposito: 'aviso_cambio', destinatario: r.original.paciente, telefono: r.original.telefono, numero: 1 })
  setState((st) => ({ ...st, intentos: [...st.intentos, intento] }))
  later(T_MARCAR, () => {
    if (!vigente(intento.id)) return
    // Sin datos clínicos: solo el cambio y que queda pendiente de reagendar.
    const res = conversacionAviso(r.original.paciente, r.original.nacimiento, r.original.comuna, 'Le llamo para avisarle que su hora quirúrgica se reasignó. Usted mantiene su lugar en la lista y coordinación le llamará para reagendar.')
    reproducir(intento.id, res.lineas, () => {
      setState((st) => ({
        ...st,
        intentos: st.intentos.map((i) => (i.id === intento.id ? { ...i, estado: 'completado', fin: ahora(), resultado: 'informado', datos: res.datos } : i)),
        eventos: [...st.eventos, evento('llamada', 'Agente', `${r.original.paciente} recibió el aviso: su hora se reasignó y queda pendiente de reagendar.`, cupo.id)],
      }))
    })
  })
}

// ---------- Sondeo, aprobación y citación ----------

export function sondear(reemplazoId: string): Respuesta {
  const s = getState()
  const r = s.reemplazos.find((x) => x.id === reemplazoId)
  if (!r) return { ok: false, mensaje: 'El caso ya no existe.' }
  const f = s.filas.find((x) => x.id === r.filaId)
  if (!f) return { ok: false, mensaje: 'El cupo ya no existe.' }
  if (r.aprobado) return { ok: false, mensaje: 'Este cupo ya tiene un reemplazo aprobado.' }
  const { elegibles } = elegibilidad(f, s)
  const cola = elegibles.filter((c) => !r.respuestas[c.id] || ['pendiente', 'sin_contacto'].includes(r.respuestas[c.id]))
  if (!cola.length) return { ok: false, mensaje: 'No quedan candidatos elegibles por consultar.' }
  setState((st) => ({
    ...st,
    reemplazos: st.reemplazos.map((x) => (x.id === reemplazoId ? { ...x, estado: 'sondeando' } : x)),
    eventos: [...st.eventos, evento('llamada', 'Agente', `Consulta disponibilidad a ${cola.length} ${cola.length === 1 ? 'candidato' : 'candidatos'} para el cupo de ${f.hora} en ${f.pabellon}, en orden de prioridad.`, f.id)],
  }))
  const siguiente = (idx: number) => {
    const st = getState()
    const rr = st.reemplazos.find((x) => x.id === reemplazoId)
    if (!rr || rr.estado !== 'sondeando') return
    if (idx >= cola.length) {
      setState((x) => ({ ...x, reemplazos: x.reemplazos.map((y) => (y.id === reemplazoId ? { ...y, estado: 'decidir' } : y)) }))
      return
    }
    sondearUno(reemplazoId, cola[idx], () => siguiente(idx + 1))
  }
  siguiente(0)
  return { ok: true, mensaje: `Consultando disponibilidad a ${cola.length} ${cola.length === 1 ? 'candidato' : 'candidatos'}.` }
}

function setRespuesta(reemplazoId: string, cId: string, v: Reemplazo['respuestas'][string], condicion?: string | null) {
  setState((s) => ({
    ...s,
    reemplazos: s.reemplazos.map((r) =>
      r.id === reemplazoId
        ? { ...r, respuestas: { ...r.respuestas, [cId]: v }, condiciones: condicion ? { ...r.condiciones, [cId]: condicion } : r.condiciones }
        : r,
    ),
  }))
}

function sondearUno(reemplazoId: string, c: Candidato, alTerminar: () => void) {
  const s = getState()
  const r = s.reemplazos.find((x) => x.id === reemplazoId)!
  const cupo = s.filas.find((x) => x.id === r.filaId)!
  const previos = s.intentos.filter((i) => i.candidatoId === c.id && i.proposito === 'sondeo' && i.filaId === cupo.id).length
  const intento = crearIntento(s, { filaId: cupo.id, candidatoId: c.id, proposito: 'sondeo', destinatario: c.nombre, telefono: c.telefono, numero: previos + 1 })
  setState((st) => ({ ...st, intentos: [...st.intentos, intento] }))
  setRespuesta(reemplazoId, c.id, 'llamando')
  later(T_MARCAR, () => {
    if (!vigente(intento.id)) return alTerminar()
    const res = conversacionSondeo(c, ultimoDigito(c.telefono), cupo)
    reproducir(intento.id, res.lineas, () => {
      if (!vigente(intento.id)) return alTerminar()
      patchIntento(intento.id, { estado: 'completado', fin: ahora(), resultado: res.resultado, datos: res.datos, cita: res.cita, condicion: res.condicion ?? null })
      const v = res.resultado === 'disponible' ? 'disponible' : res.resultado === 'condicion' ? 'condicion' : res.resultado === 'no_disponible' ? 'no_disponible' : 'sin_contacto'
      setRespuesta(reemplazoId, c.id, v, res.condicion)
      const texto: Record<string, string> = {
        disponible: 'tiene disponibilidad',
        condicion: `tiene disponibilidad con condición: ${res.condicion}`,
        no_disponible: 'no tiene disponibilidad',
        sin_contacto: 'no contesta',
      }
      setState((st) => ({ ...st, eventos: [...st.eventos, evento('llamada', 'Agente', `Sondeo: ${c.nombre} ${texto[v]}.`, cupo.id)] }))
      alTerminar()
    })
  })
}

export function aprobarReemplazo(reemplazoId: string, aprobadoId: string, suplentes: string[]): Respuesta & { repetido?: boolean } {
  const s = getState()
  const r = s.reemplazos.find((x) => x.id === reemplazoId)
  if (!r) return { ok: false, mensaje: 'El caso ya no existe.' }
  // Idempotente: una aprobación repetida devuelve el resultado guardado.
  if (r.aprobado) {
    const c = s.candidatos.find((x) => x.id === r.aprobado)
    return { ok: true, repetido: true, mensaje: `Este cupo ya estaba aprobado para ${c?.nombre ?? 'otro candidato'}. No se duplicó la asignación.` }
  }
  const f = s.filas.find((x) => x.id === r.filaId)
  if (!f || f.estadoCupo !== 'en_riesgo') return { ok: false, mensaje: 'El cupo ya no está en riesgo.' }
  const e = elegibilidad(f, s)
  const ok = [...e.elegibles, ...e.reserva]
  const c = ok.find((x) => x.id === aprobadoId)
  if (!c) return { ok: false, mensaje: 'Ese candidato ya no es elegible para este cupo.' }
  if (c.compromiso && c.compromiso !== f.id) return { ok: false, mensaje: `${c.nombre} ya tiene otro compromiso activo.` }
  const sup = suplentes.filter((id) => id !== aprobadoId && ok.some((x) => x.id === id))
  const vence = new Date(Date.now() + s.config.plazoCitacionMin * 60000).toISOString()
  const nombres = sup.map((id) => s.candidatos.find((x) => x.id === id)?.nombre).filter(Boolean)
  setState((st) => ({
    ...st,
    reemplazos: st.reemplazos.map((x) => (x.id === reemplazoId ? { ...x, aprobado: aprobadoId, suplentes: sup, estado: 'citando', ofertaActual: aprobadoId, citacionVence: vence } : x)),
    candidatos: st.candidatos.map((x) => (x.id === aprobadoId ? { ...x, compromiso: f.id } : x)),
    eventos: [
      ...st.eventos,
      evento('decision', 'Coordinación', `Aprobó a ${c.nombre} como reemplazo del cupo de ${f.hora} en ${f.pabellon}${nombres.length ? `. Suplentes en orden: ${nombres.join(', ')}` : ''}.`, f.id),
    ],
  }))
  citar(reemplazoId)
  return { ok: true, mensaje: `Reemplazo aprobado. Citando a ${c.nombre}.` }
}

function citar(reemplazoId: string) {
  const s = getState()
  const r = s.reemplazos.find((x) => x.id === reemplazoId)
  if (!r || !r.ofertaActual) return
  const c = s.candidatos.find((x) => x.id === r.ofertaActual)
  const cupo = s.filas.find((x) => x.id === r.filaId)
  if (!c || !cupo) return
  if (intentoActivo(s, cupo.id, c.id)) return
  const previos = s.intentos.filter((i) => i.candidatoId === c.id && i.proposito === 'citacion' && i.filaId === cupo.id).length
  const intento = crearIntento(s, { filaId: cupo.id, candidatoId: c.id, proposito: 'citacion', destinatario: c.nombre, telefono: c.telefono, numero: previos + 1 })
  setState((st) => ({ ...st, intentos: [...st.intentos, intento], eventos: [...st.eventos, evento('llamada', 'Agente', `Llama a ${c.nombre} para citarle (intento ${previos + 1}).`, cupo.id)] }))
  later(T_MARCAR, () => {
    if (!vigente(intento.id)) return
    const res = conversacionCitacion(c, ultimoDigito(c.telefono), cupo)
    reproducir(intento.id, res.lineas, () => {
      if (!vigente(intento.id)) return
      patchIntento(intento.id, { estado: 'completado', fin: ahora(), resultado: res.resultado, datos: res.datos, cita: res.cita })
      const rr = getState().reemplazos.find((x) => x.id === reemplazoId)
      // Una aceptación tardía de una oferta ya cerrada queda en el historial y no cambia el cupo.
      if (!rr || rr.ofertaActual !== c.id || rr.estado !== 'citando') {
        setState((st) => ({ ...st, eventos: [...st.eventos, evento('llamada', 'Sistema', `Respuesta tardía de ${c.nombre} a una oferta cerrada. No cambia el cupo.`, cupo.id)] }))
        return
      }
      if (res.resultado === 'confirma') ratificar(reemplazoId)
      else if (res.resultado === 'declina') cerrarOferta(reemplazoId, `${c.nombre} declina la citación`)
      else {
        const venc = rr.citacionVence ? new Date(rr.citacionVence).getTime() : 0
        setState((st) => ({ ...st, eventos: [...st.eventos, evento('llamada', 'Agente', `Sin contacto con ${c.nombre} para la citación. ${Date.now() < venc ? `Reintenta antes del plazo (${horaDe(rr.citacionVence)}).` : ''}`, cupo.id)] }))
        if (Date.now() < venc) later(Math.min(15000, Math.max(4000, (venc - Date.now()) / 2)), () => citar(reemplazoId))
      }
    })
  })
}

function cerrarOferta(reemplazoId: string, motivo: string) {
  const s = getState()
  const r = s.reemplazos.find((x) => x.id === reemplazoId)
  if (!r || !r.ofertaActual) return
  const cerrada = r.ofertaActual
  const cerradas = [...r.ofertasCerradas, cerrada]
  const sig = r.suplentes.find((id) => !cerradas.includes(id)) ?? null
  const cupo = s.filas.find((x) => x.id === r.filaId)
  const sigC = sig ? s.candidatos.find((x) => x.id === sig) : null
  // Se cierra la oferta anterior antes de citar al siguiente suplente.
  setState((st) => ({
    ...st,
    candidatos: st.candidatos.map((c) => (c.id === cerrada ? { ...c, compromiso: null } : c.id === sig ? { ...c, compromiso: r.filaId } : c)),
    intentos: st.intentos.map((i) => (i.candidatoId === cerrada && i.filaId === r.filaId && (i.estado === 'marcando' || i.estado === 'en_curso') ? { ...i, estado: 'cancelado' } : i)),
    reemplazos: st.reemplazos.map((x) =>
      x.id === reemplazoId
        ? { ...x, ofertasCerradas: cerradas, ofertaActual: sig, estado: sig ? 'citando' : 'agotado', citacionVence: sig ? new Date(Date.now() + st.config.plazoCitacionMin * 60000).toISOString() : null }
        : x,
    ),
    eventos: [
      ...st.eventos,
      evento('decision', 'Sistema', `${motivo}. Se cierra su oferta.${sigC ? ` Se ofrece el cupo a ${sigC.nombre}, siguiente suplente aprobado.` : ' No quedan suplentes: coordinación decide si usa la reserva compatible.'}`, cupo?.id ?? null),
    ],
  }))
  if (sig) citar(reemplazoId)
}

function ratificar(reemplazoId: string) {
  const s = getState()
  const r = s.reemplazos.find((x) => x.id === reemplazoId)
  if (!r || !r.ofertaActual) return
  const c = s.candidatos.find((x) => x.id === r.ofertaActual)
  const f = s.filas.find((x) => x.id === r.filaId)
  if (!c || !f) return
  setState((st) => ({
    ...st,
    filas: st.filas.map((x) =>
      x.id === f.id
        ? {
            ...x,
            paciente: c.nombre,
            telefono: c.telefono,
            nacimiento: c.nacimiento,
            comuna: c.comuna,
            estadoContacto: 'confirmada',
            estadoCirugia: 'programada',
            estadoCupo: 'reasignado',
            intentos: 0,
            proximoIntento: null,
            original: { paciente: r.original.paciente, telefono: r.original.telefono },
            avisoCambio: null,
            actualizado: ahora(),
          }
        : x,
    ),
    reemplazos: st.reemplazos.map((x) => (x.id === reemplazoId ? { ...x, estado: 'ratificado', cerrado: ahora() } : x)),
    eventos: [...st.eventos, evento('decision', 'Sistema', `${c.nombre} confirma la citación. Cupo de ${f.hora} en ${f.pabellon} reasignado. ${r.original.paciente} queda pendiente de reagendar.`, f.id)],
  }))
  avisarOriginal(r, f)
}

export function ofrecerReserva(reemplazoId: string, candidatoId: string): Respuesta {
  const s = getState()
  const r = s.reemplazos.find((x) => x.id === reemplazoId)
  if (!r || r.estado !== 'agotado') return { ok: false, mensaje: 'La reserva se usa solo cuando se agotan los suplentes.' }
  const f = s.filas.find((x) => x.id === r.filaId)
  const c = s.candidatos.find((x) => x.id === candidatoId)
  if (!f || !c) return { ok: false, mensaje: 'No encontré el cupo o el candidato.' }
  if (c.compromiso && c.compromiso !== f.id) return { ok: false, mensaje: `${c.nombre} ya tiene otro compromiso activo.` }
  setState((st) => ({
    ...st,
    candidatos: st.candidatos.map((x) => (x.id === candidatoId ? { ...x, compromiso: f.id } : x)),
    reemplazos: st.reemplazos.map((x) => (x.id === reemplazoId ? { ...x, estado: 'citando', ofertaActual: candidatoId, suplentes: [...x.suplentes, candidatoId], citacionVence: new Date(Date.now() + st.config.plazoCitacionMin * 60000).toISOString() } : x)),
    eventos: [...st.eventos, evento('decision', 'Coordinación', `Decidió ofrecer el cupo a ${c.nombre}, de la reserva compatible.`, f.id)],
  }))
  citar(reemplazoId)
  return { ok: true, mensaje: `Citando a ${c.nombre}.` }
}

export function mantenerOriginal(reemplazoId: string): Respuesta {
  const s = getState()
  const r = s.reemplazos.find((x) => x.id === reemplazoId)
  if (!r) return { ok: false, mensaje: 'El caso ya no existe.' }
  const f = s.filas.find((x) => x.id === r.filaId)
  if (!f) return { ok: false, mensaje: 'El cupo ya no existe.' }
  if (r.aprobado) {
    // Después de aprobar, el original no desplaza al candidato: se deriva a coordinación.
    setState((st) => ({
      ...st,
      alertas: [...st.alertas, nuevaAlerta({ filaId: f.id, intentoId: null, tipo: 'original_reaparece', motivo: `${r.original.paciente} quiere recuperar su hora, pero el reemplazo ya está aprobado.`, cita: null, prioridad: 'normal' })],
      eventos: [...st.eventos, evento('alerta', 'Sistema', `${r.original.paciente} reaparece después de la aprobación. Se deriva a coordinación sin desplazar al candidato.`, f.id)],
    }))
    return { ok: false, mensaje: 'El reemplazo ya está aprobado: el caso del original se deriva a la bandeja de alertas.' }
  }
  setState((st) => ({
    ...st,
    filas: st.filas.map((x) => (x.id === f.id ? { ...x, estadoContacto: 'confirmada', estadoCupo: 'asignado', estadoCirugia: 'programada', actualizado: ahora() } : x)),
    reemplazos: st.reemplazos.map((x) => (x.id === reemplazoId ? { ...x, estado: 'cerrado_original', cerrado: ahora() } : x)),
    alertas: st.alertas.map((a) => (a.filaId === f.id && a.estado === 'abierta' && ['posterga', 'no_confirmada'].includes(a.tipo) ? { ...a, estado: 'resuelta', decision: 'mantener', resuelta: ahora(), nota: 'El paciente original recupera su hora.' } : a)),
    eventos: [...st.eventos, evento('decision', 'Coordinación', `${r.original.paciente} recupera su hora. Se cierra el sondeo del cupo de ${f.hora} en ${f.pabellon}.`, f.id)],
  }))
  return { ok: true, mensaje: `${r.original.paciente} mantiene su hora. Sondeo cerrado.` }
}

// ---------- Temporizador ----------

let iniciado = false

export function iniciarSimulacion() {
  if (iniciado) return
  iniciado = true
  // Al recargar, una llamada que estaba en curso queda incierta: se revisa antes de volver a marcar.
  setState((s) => {
    const enVuelo = s.intentos.filter((i) => i.estado === 'marcando' || i.estado === 'en_curso')
    if (!enVuelo.length && !s.reemplazos.some((r) => r.estado === 'sondeando')) return s
    const ids = new Set(enVuelo.map((i) => i.id))
    const confirmaciones = enVuelo.filter((i) => i.proposito === 'confirmacion' && i.filaId)
    const filasRevision = new Set(confirmaciones.map((i) => i.filaId))
    return {
      ...s,
      intentos: s.intentos.map((i) => (ids.has(i.id) ? { ...i, estado: i.proposito === 'confirmacion' ? 'incierto' : 'cancelado' } : i)),
      filas: s.filas.map((f) => (filasRevision.has(f.id) ? { ...f, estadoContacto: 'revision' } : f)),
      reemplazos: s.reemplazos.map((r) =>
        r.estado === 'sondeando'
          ? { ...r, estado: 'decidir', respuestas: Object.fromEntries(Object.entries(r.respuestas).map(([k, v]) => [k, v === 'llamando' ? 'pendiente' : v])) }
          : r,
      ),
      alertas: [
        ...s.alertas,
        ...confirmaciones.map((i) =>
          nuevaAlerta({ filaId: i.filaId!, intentoId: i.id, tipo: 'incierto', motivo: 'La llamada quedó incierta al cerrar el tablero. Revisa antes de volver a marcar.', cita: null, prioridad: 'normal' }),
        ),
      ],
    }
  })
  setInterval(tick, 1000)
}

function tick() {
  const s = getState()
  const now = Date.now()
  // Reintentos vencidos
  for (const f of s.filas) {
    if (f.estadoContacto === 'reintento' && f.proximoIntento && new Date(f.proximoIntento).getTime() <= now) llamar(f.id)
  }
  // Corte: sin contacto pasa a no confirmada y se cancelan los intentos pendientes.
  if (pasoElCorte(s)) {
    const vencidas = s.filas.filter((f) => f.estadoContacto === 'reintento')
    if (vencidas.length) {
      setState((st) => {
        let reemplazos = st.reemplazos
        const filas = st.filas.map((f) => {
          if (f.estadoContacto !== 'reintento') return f
          const nf: Fila = { ...f, estadoContacto: 'no_confirmada', proximoIntento: null, estadoCupo: 'en_riesgo' }
          reemplazos = abrirReemplazoEn({ ...st, reemplazos }, nf, 'no_confirmada')
          return nf
        })
        return {
          ...st,
          filas,
          reemplazos,
          alertas: [...st.alertas, ...vencidas.map((f) => nuevaAlerta({ filaId: f.id, intentoId: null, tipo: 'no_confirmada', motivo: `Llegó la hora de corte (${st.config.corte}) sin contacto. Queda no confirmada.`, cita: null, prioridad: 'normal' }))],
          eventos: [...st.eventos, ...vencidas.map((f) => evento('alerta', 'Sistema', `Corte de las ${st.config.corte}: ${f.paciente} queda no confirmada y su cupo en riesgo.`, f.id))],
        }
      })
    }
  }
  // Plazo de citación vencido: se avanza al siguiente suplente.
  for (const r of s.reemplazos) {
    if (r.estado === 'citando' && r.citacionVence && new Date(r.citacionVence).getTime() <= now && r.ofertaActual) {
      if (intentoActivo(s, r.filaId, r.ofertaActual)) continue
      const c = s.candidatos.find((x) => x.id === r.ofertaActual)
      cerrarOferta(r.id, `Venció el plazo de citación de ${c?.nombre ?? 'la persona citada'}`)
    }
  }
}
