import type { Alerta, Candidato, DatosGuion, EscenarioDemo, Estado, Extraccion, Fila, Intento, Linea, Proposito, Reemplazo } from './types'
import { esRemoto, getState, resetDemo, setState } from './store'
import { AYUNO, nuevaFila, uid } from './seed'
import { abrirReemplazoEn, alQuedarEnRiesgo, criteriosCandidato, elegibilidad, evento, nuevaAlerta } from './actions'
import { especialidadCodigo, fechaApi, normalizarTelefonoE164 } from './apiMapper'
import {
  apiAprobarReemplazo,
  apiAvisarCambio,
  apiCancelarDemo,
  apiInyectarJurado,
  apiLlamar,
  apiLlamarVarias,
  apiMantenerOriginal,
  apiOfrecerReserva,
  apiRevisarIncierto,
  apiRonda,
  apiSondear,
  despachar,
  elegibilidadBackend,
  filasLlamables,
  iniciarBackendBridge,
  modoApi,
  pendientesDeRonda,
  prevalidarAprobacion,
  prevalidarLlamada,
  prevalidarSondeo,
} from './backendBridge'
import {
  ACCION_CAMPO,
  ETIQUETA_ESCENARIO,
  conversacionAviso,
  conversacionCitacion,
  conversacionConfirmacion,
  conversacionSondeo,
  motivoEnFrase,
  type ResultadoConversacion,
} from './guion'
import { fechaLarga, horaDe, minutos, nextWorkday, parseTelefono, ultimoDigito } from './format'
import { tieneErrores, validarFila } from './validation'

// Simulación de llamadas cuando el backend local (ElevenLabs y Twilio) no está.
// Respeta las mismas reglas: se registra el intento antes de marcar, un intento
// a la vez por persona, reintentos dentro de la ventana y corte configurable.
// En la simulación, el escenario de la fila (si lo hay) o el último dígito del
// teléfono decide la respuesta.
//
// Con el backend conectado (modoApi()), estas mismas funciones envían la
// operación a la API y el temporizador local queda en pausa: los reintentos,
// el sondeo automático y las citaciones los orquesta el backend.

// Ritmo de la demo en vivo: ágil, pero se alcanza a leer cada línea.
const T_MARCAR = 1100
const T_LINEA = 700
const T_SIN_CONTACTO = 1400
const T_ESCUCHA = 450 // la persona termina de hablar antes de clasificar
const T_PENSAR = 350 // pausa breve de clasificación
const T_RESPIRO = 200 // tras actualizar la cápsula, antes de la siguiente línea
const T_AUTO_SONDEO = 800

const CLASIFICANDO = 'Clasificando respuesta...'

const ACCION_MARCAR: Record<Proposito, string> = {
  confirmacion: 'Marcando al paciente...',
  aviso_cambio: 'Marcando al paciente...',
  sondeo: 'Marcando al candidato...',
  citacion: 'Marcando al candidato...',
}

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
  setState((s) => (s.intentos.some((i) => i.id === id) ? { ...s, intentos: s.intentos.map((i) => (i.id === id ? { ...i, ...patch } : i)) } : s))
}

function intentoActivo(s: Estado, filaId: string, candidatoId: string | null = null) {
  return s.intentos.find(
    (i) => i.filaId === filaId && i.candidatoId === candidatoId && (i.estado === 'marcando' || i.estado === 'en_curso'),
  )
}

function crearIntento(
  _s: Estado,
  p: { filaId: string; candidatoId: string | null; proposito: Proposito; destinatario: string; telefono: string; numero: number; escenarioDemo?: EscenarioDemo },
): Intento {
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
    estadoVoz: 'marcando',
    accionActual: ACCION_MARCAR[p.proposito],
  }
}

// ---------- Reproducción en vivo ----------

/** Cápsulas al empezar a hablar: todas en espera hasta que se consulte cada punto. */
function datosEnVivo(p: Proposito): DatosGuion {
  return p === 'confirmacion'
    ? { identidad: false, identidadEstado: 'idle', ayunoEstado: 'idle', medicamentosEstado: 'idle', examenesEstado: 'idle' }
    : { identidad: false, identidadEstado: 'idle' }
}

function aplicarExtraccion(d: DatosGuion | null, x: Extraccion): DatosGuion {
  const b: DatosGuion = d ?? { identidad: false }
  switch (x.campo) {
    case 'identidad':
      return { ...b, identidadEstado: x.estado, identidad: x.estado === 'ok' ? true : x.estado === 'warn' ? false : b.identidad }
    case 'ayuno':
      return { ...b, ayunoEstado: x.estado, ayuno: x.valor ?? b.ayuno }
    case 'medicamentos':
      return { ...b, medicamentosEstado: x.estado, medicamentos: x.valor ?? b.medicamentos }
    case 'examenes':
      return { ...b, examenesEstado: x.estado, examenes: x.valor ?? b.examenes }
  }
}

/** Aplica una respuesta clasificada a la cápsula y deja el evento en el stream. */
function registrarExtraccion(intentoId: string, x: Extraccion) {
  setState((s) => {
    const i = s.intentos.find((y) => y.id === intentoId)
    if (!i) return s
    return {
      ...s,
      intentos: s.intentos.map((y) => (y.id === intentoId ? { ...y, datos: aplicarExtraccion(y.datos, x) } : y)),
      eventos: x.evento ? [...s.eventos, evento('llamada', 'Eloísa', x.evento, i.filaId)] : s.eventos,
    }
  })
}

/**
 * Recorre la conversación línea por línea, como llega desde el proveedor.
 * En cada línea actualiza la voz (hablando / escuchando / pensando), la acción
 * en curso y las cápsulas del guion. `alTerminar` siempre se llama, también si
 * el intento se cancela a mitad de camino; quien lo recibe revisa si sigue vigente.
 */
function reproducir(intentoId: string, lineas: Linea[], alTerminar: () => void) {
  const terminar = () => {
    patchIntento(intentoId, { estadoVoz: null, accionActual: null })
    alTerminar()
  }
  if (!lineas.length) {
    later(T_SIN_CONTACTO, terminar)
    return
  }
  const inicial = getState().intentos.find((x) => x.id === intentoId)
  if (!inicial) return alTerminar()
  patchIntento(intentoId, { estado: 'en_curso', datos: inicial.datos ?? datosEnVivo(inicial.proposito) })

  const enCurso = () => {
    const i = getState().intentos.find((x) => x.id === intentoId)
    return i && i.estado === 'en_curso' ? i : null
  }

  const paso = (idx: number): void => {
    const i = enCurso()
    if (!i) return terminar()
    if (idx >= lineas.length) {
      // Antes de registrar el resultado, Eloísa clasifica la llamada completa.
      patchIntento(intentoId, { estadoVoz: 'pensando', accionActual: CLASIFICANDO })
      return later(T_PENSAR, terminar)
    }
    const l = lineas[idx]
    const x = l.extraccion

    if (l.quien === 'agente') {
      const consulta = x?.estado === 'extracting' ? ACCION_CAMPO[x.campo] : null
      patchIntento(intentoId, {
        transcripcion: [...i.transcripcion, l],
        estadoVoz: 'hablando',
        accionActual: l.accion ?? consulta ?? i.accionActual ?? null,
        datos: x ? aplicarExtraccion(i.datos, x) : i.datos,
      })
      return later(T_LINEA, () => paso(idx + 1))
    }

    patchIntento(intentoId, { transcripcion: [...i.transcripcion, l], estadoVoz: 'escuchando', ...(l.accion ? { accionActual: l.accion } : {}) })
    if (!x) return later(T_LINEA, () => paso(idx + 1))
    if (!x.pensando) {
      registrarExtraccion(intentoId, x)
      return later(T_LINEA, () => paso(idx + 1))
    }
    // Respuesta clave: escucha, piensa un instante y recién entonces actualiza la cápsula.
    later(T_ESCUCHA, () => {
      if (!enCurso()) return terminar()
      patchIntento(intentoId, { estadoVoz: 'pensando', accionActual: CLASIFICANDO })
      later(T_PENSAR, () => {
        if (!enCurso()) return terminar()
        registrarExtraccion(intentoId, x)
        later(T_RESPIRO, () => paso(idx + 1))
      })
    })
  }
  later(T_LINEA, () => paso(0))
}

function vigente(intentoId: string): Intento | null {
  const i = getState().intentos.find((x) => x.id === intentoId)
  if (!i || i.estado === 'cancelado' || i.estado === 'incierto' || i.estado === 'completado') return null
  return i
}

// ---------- Sondeo automático ----------

/**
 * Cupo en riesgo: Eloísa busca reemplazo y consulta disponibilidad sola. El
 * sondeo no asigna ni promete nada; aprobar sigue siendo decisión de coordinación.
 */
function programarSondeo(filaId: string) {
  // Con backend, el sondeo automático lo inicia el backend (auto_probe_on_at_risk).
  if (esRemoto()) return
  later(T_AUTO_SONDEO, () => {
    const s = getState()
    const f = s.filas.find((x) => x.id === filaId)
    const r = s.reemplazos.find((x) => x.filaId === filaId && x.estado === 'buscando' && !x.aprobado)
    if (!f || !r || f.estadoCupo !== 'en_riesgo' || s.jornadasCerradas.includes(f.fecha)) return
    setState((st) => ({ ...st, eventos: [...st.eventos, evento('sistema', 'Eloísa', 'Buscando reemplazo compatible en lista de preparados...', filaId)] }))
    const res = sondear(r.id)
    if (!res.ok) setState((st) => ({ ...st, eventos: [...st.eventos, evento('sistema', 'Eloísa', `${res.mensaje} Coordinación revisa los descartes.`, filaId)] }))
  })
}

// Suspensiones y cupos marcados en riesgo desde actions.ts también disparan el sondeo.
alQuedarEnRiesgo(programarSondeo)

// ---------- Confirmación ----------

export function llamar(filaId: string): Respuesta {
  if (modoApi()) {
    const pre = prevalidarLlamada(filaId)
    if (pre) return pre
    const f = getState().filas.find((x) => x.id === filaId)
    return despachar(apiLlamar(filaId), `Llamando a ${f?.paciente ?? 'la persona'}.`)
  }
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
  const intento = crearIntento(s, {
    filaId,
    candidatoId: null,
    proposito: 'confirmacion',
    destinatario: f.paciente,
    telefono: f.telefono,
    numero,
    ...(f.escenarioDemo ? { escenarioDemo: f.escenarioDemo } : {}),
  })
  // Intento antes que llamada: queda registrado antes de marcar.
  setState((st) => ({
    ...st,
    intentos: [...st.intentos, intento],
    filas: st.filas.map((x) => (x.id === filaId ? { ...x, estadoContacto: 'llamando', intentos: numero, proximoIntento: null, actualizado: ahora() } : x)),
    eventos: [...st.eventos, evento('llamada', 'Eloísa', `Llama a ${f.paciente} para confirmar (intento ${numero} de ${st.config.maxIntentos}).`, filaId)],
  }))

  later(T_MARCAR, () => {
    if (!vigente(intento.id)) return
    const fila = getState().filas.find((x) => x.id === filaId)
    if (!fila) return patchIntento(intento.id, { estado: 'cancelado', estadoVoz: null, accionActual: null })
    const res = conversacionConfirmacion(fila, ultimoDigito(fila.telefono), numero, fila.escenarioDemo)
    reproducir(intento.id, res.lineas, () => {
      if (!vigente(intento.id)) return
      cerrarConfirmacion(intento.id, filaId, res)
    })
  })
  return { ok: true, mensaje: `Llamando a ${f.paciente}.` }
}

function cerrarConfirmacion(intentoId: string, filaId: string, res: ResultadoConversacion) {
  setState((s) => {
    const f = s.filas.find((x) => x.id === filaId)
    if (!f) return s
    const intentos = s.intentos.map((i) =>
      i.id === intentoId
        ? { ...i, estado: 'completado' as const, fin: ahora(), resultado: res.resultado, datos: res.datos, cita: res.cita, estadoVoz: null, accionActual: null }
        : i,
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
        eventos.push(evento('llamada', 'Eloísa', `${f.paciente} confirma su asistencia. Identidad comprobada. Medicamentos: ${res.datos?.medicamentos ?? '—'}. Exámenes: ${res.datos?.examenes ?? '—'}.`, filaId))
        break
      case 'ocupado':
      case 'no_contesta':
      case 'corte': {
        const motivo = res.resultado === 'ocupado' ? 'línea ocupada' : 'no contesta'
        if (f.intentos < s.config.maxIntentos && !pasoElCorte(s)) {
          const prox = new Date(Date.now() + s.config.intervaloMin * 60000).toISOString()
          fila.estadoContacto = 'reintento'
          fila.proximoIntento = prox
          eventos.push(evento('llamada', 'Eloísa', `Sin contacto con ${f.paciente} (${motivo}). Próximo intento a las ${horaDe(prox)}.`, filaId))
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
        alerta({ filaId, intentoId, tipo: 'posterga', motivo: res.motivo ?? 'No puede asistir. Prefiere la semana siguiente.', cita: res.cita, prioridad: res.prioridad ?? 'normal' })
        eventos.push(evento('llamada', 'Eloísa', `${f.paciente} posterga su cirugía. El cupo queda en riesgo y se abre la búsqueda de reemplazo.`, filaId))
        break
      case 'rechaza':
        fila.estadoContacto = 'rechaza'
        alerta({ filaId, intentoId, tipo: 'rechaza', motivo: res.motivo ?? 'Duda sobre operarse. Pide hablar con su médico.', cita: res.cita, prioridad: res.prioridad ?? 'normal' })
        eventos.push(evento('alerta', 'Eloísa', `${f.paciente} pide hablar con su médico antes de operarse. Pasa a revisión humana; la asignación no cambia.`, filaId))
        break
      case 'alerta': {
        const motivo = res.motivo ?? 'Alerta registrada en la llamada.'
        fila.estadoContacto = 'alerta'
        alerta({ filaId, intentoId, tipo: 'alerta', motivo, cita: res.cita, prioridad: res.prioridad ?? 'normal' })
        eventos.push(evento('alerta', 'Eloísa', `Alerta en la llamada con ${f.paciente} (${motivoEnFrase(motivo)}). Coordinación decide mantener o suspender.`, filaId))
        break
      }
      case 'riesgo_grave':
        fila.estadoContacto = 'riesgo_grave'
        alerta({ filaId, intentoId, tipo: 'riesgo_grave', motivo: res.motivo ?? 'Riesgo grave declarado en la llamada. El guion automático se cortó.', cita: res.cita, prioridad: 'urgente' })
        eventos.push(evento('alerta', 'Eloísa', `Riesgo grave en la llamada con ${f.paciente}. Revisión humana prioritaria.`, filaId))
        break
    }
    return { ...s, intentos, alertas, reemplazos, eventos, filas: s.filas.map((x) => (x.id === filaId ? fila : x)) }
  })
  if (getState().filas.find((x) => x.id === filaId)?.estadoCupo === 'en_riesgo') programarSondeo(filaId)
}

function encolarLlamadas(filas: Fila[], todas: Fila[]): { llamadas: number; omitidas: number } {
  let llamadas = 0
  let omitidas = 0
  filas.forEach((f) => {
    if (tieneErrores(validarFila(f, todas))) {
      omitidas++
      return
    }
    later(llamadas * 900, () => llamar(f.id))
    llamadas++
  })
  return { llamadas, omitidas }
}

export function llamarVarias(ids: string[]): { llamadas: number; omitidas: number } {
  if (modoApi()) {
    const { llamables, omitidas } = filasLlamables(ids)
    if (llamables.length) despachar(apiLlamarVarias(ids), '')
    return { llamadas: llamables.length, omitidas }
  }
  const s = getState()
  const set = new Set(ids)
  return encolarLlamadas(
    s.filas.filter((f) => set.has(f.id) && f.estadoContacto === 'pendiente' && f.estadoCirugia === 'programada'),
    s.filas,
  )
}

/** Llama, en orden de hora, a todas las cirugías pendientes y programadas de una fecha. */
export function iniciarRondaAutonoma(fecha: string): { llamadas: number; mensaje: string } {
  const s = getState()
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fechaLarga(fecha).toLowerCase() : fecha
  if (s.jornadasCerradas.includes(fecha)) return { llamadas: 0, mensaje: `La jornada del ${dia} ya está cerrada.` }
  if (modoApi()) {
    const n = pendientesDeRonda(fecha).length
    if (!n) return { llamadas: 0, mensaje: `No quedan cirugías pendientes de llamar el ${dia}.` }
    despachar(apiRonda(fecha), '')
    return { llamadas: n, mensaje: `Ronda autónoma: ${n} ${n === 1 ? 'llamada' : 'llamadas'} para el ${dia}, en orden de hora.` }
  }
  const pendientes = s.filas
    .filter((f) => f.fecha === fecha && f.estadoContacto === 'pendiente' && f.estadoCirugia === 'programada')
    .sort((a, b) => (a.hora || '99:99').localeCompare(b.hora || '99:99') || a.pabellon.localeCompare(b.pabellon))
  if (!pendientes.length) return { llamadas: 0, mensaje: `No quedan cirugías pendientes de llamar el ${dia}.` }
  const { llamadas, omitidas } = encolarLlamadas(pendientes, s.filas)
  const fuera = omitidas ? `; ${omitidas === 1 ? '1 fila tiene' : `${omitidas} filas tienen`} datos por corregir y queda fuera` : ''
  if (!llamadas) return { llamadas: 0, mensaje: `No se pudo llamar a nadie el ${dia}${fuera}.` }
  const mensaje = `Ronda autónoma: ${llamadas} ${llamadas === 1 ? 'llamada' : 'llamadas'} para el ${dia}, en orden de hora${fuera}.`
  setState((st) => ({ ...st, eventos: [...st.eventos, evento('sistema', 'Eloísa', mensaje)] }))
  return { llamadas, mensaje }
}

/** Igual que llamar(), pero espera la respuesta real del backend (para mostrar el resultado exacto). */
export function llamarConRespuesta(filaId: string): Promise<Respuesta> {
  return modoApi() ? apiLlamar(filaId) : Promise.resolve(llamar(filaId))
}

/** Igual que iniciarRondaAutonoma(), pero espera la respuesta real del backend. */
export function iniciarRondaConRespuesta(fecha: string): Promise<{ ok: boolean; llamadas: number; mensaje: string }> {
  if (modoApi()) return apiRonda(fecha)
  const r = iniciarRondaAutonoma(fecha)
  return Promise.resolve({ ok: r.llamadas > 0, ...r })
}

/** Un intento incierto se revisa antes de volver a marcar. */
export function revisarIncierto(intentoId: string) {
  if (modoApi()) {
    despachar(apiRevisarIncierto(intentoId), '')
    return
  }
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

// ---------- Prueba en vivo con el jurado ----------

export interface JuradoInput {
  nombre: string
  telefono: string
  escenario?: EscenarioDemo
}

/** Datos ficticios del jurado para registrarlo (Eloísa no los pide en la llamada). */
export const IDENTIDAD_JURADO = { nacimiento: '12-05-1980', comuna: 'Providencia' } as const
/** Código ficticio (no es un RUT) que el backend exige al registrar al jurado. */
export const CODIGO_JURADO = 'FICT-120580'

const BLOQUE_JURADO = { hora: '09:30', pabellon: 'Pabellón 2', especialidad: 'Cirugía general', duracion: 60 } as const

/** Día 1 del escenario: el próximo día hábil si tiene cirugías; si no, el primer día con datos (igual que el tablero). */
function diaDemo(s: Estado): string {
  const prox = nextWorkday()
  return s.filas.some((f) => f.fecha === prox) ? prox : s.filas[0]?.fecha || prox
}

const TELEFONO_INVALIDO = 'Usa un móvil chileno: +56 9 y 8 dígitos, por ejemplo +56 9 1234 5678.'

export type ResultadoJurado = { ok: boolean; filaId: string; mensaje: string }

/**
 * Deja a la persona del jurado en el cupo de las 09:30 en Pabellón 2 y la llama.
 * - Modo backend: crea la tabla del día si falta, crea o actualiza el cupo con el
 *   nombre y el móvil en E.164 y llama con POST /slots/{id}/contact. Un número del
 *   rango sintético (+56900000xxx) responde 422 y se explica sin marcar.
 * - Modo local: simulación con el escenario elegido. Si la fila ya se había
 *   probado, limpia sus alertas, reemplazos y compromisos antes de volver a llamar.
 */
export async function inyectarJuradoYLlamar(input: JuradoInput): Promise<ResultadoJurado> {
  const nombre = input.nombre.trim().replace(/\s+/g, ' ')
  if (!nombre) return { ok: false, filaId: '', mensaje: 'Escribe el nombre de la persona que recibirá la llamada.' }
  if (modoApi()) {
    const e164 = normalizarTelefonoE164(input.telefono)
    if (!e164) return { ok: false, filaId: '', mensaje: TELEFONO_INVALIDO }
    return apiInyectarJurado({
      nombre,
      telefonoE164: e164,
      nacimiento: fechaApi(IDENTIDAD_JURADO.nacimiento) ?? '1980-05-12',
      codigo: CODIGO_JURADO,
      hora: BLOQUE_JURADO.hora,
      pabellon: BLOQUE_JURADO.pabellon,
      especialidad: especialidadCodigo(BLOQUE_JURADO.especialidad),
      duracion: BLOQUE_JURADO.duracion,
    })
  }
  return inyectarJuradoLocal(nombre, input)
}

export function prepararDemoLocal(input: JuradoInput): ResultadoJurado {
  const nombre = input.nombre.trim().replace(/\s+/g, ' ')
  if (!nombre) return { ok: false, filaId: '', mensaje: 'Escribe el nombre de la persona que recibirá la llamada.' }
  return inyectarJuradoLocal(nombre, input, false)
}

function inyectarJuradoLocal(nombre: string, input: JuradoInput, llamarAhora = true): ResultadoJurado {
  const telefono = parseTelefono(input.telefono)
  if (!telefono) return { ok: false, filaId: '', mensaje: TELEFONO_INVALIDO }
  const escenario: EscenarioDemo = input.escenario ?? 'riesgo_anticoagulante'

  const s0 = getState()
  const fecha = diaDemo(s0)
  if (s0.jornadasCerradas.includes(fecha)) return { ok: false, filaId: '', mensaje: `La jornada del ${fechaLarga(fecha).toLowerCase()} está cerrada. Reábrela para llamar.` }
  const existente = s0.filas.find((f) => f.fecha === fecha && f.hora === BLOQUE_JURADO.hora && f.pabellon === BLOQUE_JURADO.pabellon)
  const filaId = existente?.id ?? uid()

  setState((s) => {
    const previa = s.filas.find((f) => f.id === filaId)
    const base = previa ?? nuevaFila({ id: filaId })
    const fila: Fila = {
      ...base,
      fecha,
      ...BLOQUE_JURADO,
      paciente: nombre,
      telefono,
      ...IDENTIDAD_JURADO,
      indicaciones: base.indicaciones || `${AYUNO} Traer exámenes de sangre.`,
      escenarioDemo: escenario,
      estadoContacto: 'pendiente',
      estadoCirugia: 'programada',
      estadoCupo: 'asignado',
      intentos: 0,
      proximoIntento: null,
      original: null,
      avisoCambio: null,
      actualizado: ahora(),
    }
    return {
      ...s,
      filas: previa ? s.filas.map((f) => (f.id === filaId ? fila : f)) : [...s.filas, fila],
      // Lo que quedaba en vuelo o incierto de una prueba anterior no bloquea la nueva llamada.
      intentos: s.intentos.map((i) =>
        i.filaId === filaId && ['programado', 'marcando', 'en_curso', 'incierto'].includes(i.estado)
          ? { ...i, estado: 'cancelado' as const, fin: i.fin ?? ahora(), estadoVoz: null, accionActual: null }
          : i,
      ),
      alertas: s.alertas.filter((a) => a.filaId !== filaId),
      reemplazos: s.reemplazos.filter((r) => r.filaId !== filaId),
      // Asignación única: quien quedó comprometido con este cupo en otra prueba lo libera.
      candidatos: s.candidatos.map((c) => (c.compromiso === filaId ? { ...c, compromiso: null } : c)),
      eventos: [
        ...s.eventos,
        evento('sistema', 'Coordinación', `Prueba en vivo: ${nombre} queda en el cupo de las ${BLOQUE_JURADO.hora} en ${BLOQUE_JURADO.pabellon}. Escenario: ${ETIQUETA_ESCENARIO[escenario].toLowerCase()}.`, filaId),
      ],
    }
  })

  if (!llamarAhora) {
    return { ok: true, filaId, mensaje: 'Pacientes cargados. Listo para iniciar la demo.' }
  }
  const r = llamar(filaId)
  return { ok: r.ok, filaId, mensaje: r.ok ? `Llamando a ${nombre}: cupo de las ${BLOQUE_JURADO.hora} en ${BLOQUE_JURADO.pabellon}.` : r.mensaje }
}

// ---------- Avisos de cambio ----------

export function avisarCambio(filaId: string): Respuesta {
  const s = getState()
  const f = s.filas.find((x) => x.id === filaId)
  if (!f) return { ok: false, mensaje: 'La fila ya no existe.' }
  if (modoApi()) return despachar(apiAvisarCambio(filaId), `Avisando el cambio a ${f.original?.paciente ?? f.paciente}.`)
  if (intentoActivo(s, filaId)) return { ok: true, mensaje: `Ya hay una llamada en curso con ${f.paciente}.` }
  const texto = `Le llamo por un cambio en su cirugía: ahora es el ${fechaLarga(f.fecha).toLowerCase()} a las ${f.hora}, en ${f.pabellon}. Las indicaciones no cambian.`
  const intento = crearIntento(s, { filaId, candidatoId: null, proposito: 'aviso_cambio', destinatario: f.paciente, telefono: f.telefono, numero: 1 })
  setState((st) => ({ ...st, intentos: [...st.intentos, intento], eventos: [...st.eventos, evento('llamada', 'Eloísa', `Llama a ${f.paciente} para avisar un cambio de horario.`, filaId)] }))
  later(T_MARCAR, () => {
    if (!vigente(intento.id)) return
    const res = conversacionAviso(f.paciente, texto)
    reproducir(intento.id, res.lineas, () => {
      if (!vigente(intento.id)) return
      setState((st) => ({
        ...st,
        intentos: st.intentos.map((i) => (i.id === intento.id ? { ...i, estado: 'completado', fin: ahora(), resultado: 'informado', datos: res.datos } : i)),
        filas: st.filas.map((x) => (x.id === filaId ? { ...x, avisoCambio: 'hecho' } : x)),
        eventos: [...st.eventos, evento('llamada', 'Eloísa', `${f.paciente} recibió el aviso del cambio.`, filaId)],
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
    const res = conversacionAviso(r.original.paciente, 'Le aviso que su hora quirúrgica se reasignó. Mantiene su lugar en la lista y coordinación le llamará para reagendar.')
    reproducir(intento.id, res.lineas, () => {
      if (!vigente(intento.id)) return
      setState((st) => ({
        ...st,
        intentos: st.intentos.map((i) => (i.id === intento.id ? { ...i, estado: 'completado', fin: ahora(), resultado: 'informado', datos: res.datos } : i)),
        eventos: [...st.eventos, evento('llamada', 'Eloísa', `${r.original.paciente} recibió el aviso: su hora se reasignó y queda pendiente de reagendar.`, cupo.id)],
      }))
    })
  })
}

// ---------- Sondeo, aprobación y citación ----------

/** Compatibilidad determinista de un candidato con un cupo: seis criterios, cada uno pesa lo mismo. */
export function compatibilidadCandidato(f: Fila, c: Candidato, s: Estado = getState()): { porcentaje: number; compatible: boolean; razones: string[] } {
  const criterios = criteriosCandidato(f, c, s)
  const cumplidos = criterios.filter((x) => x.ok)
  const fallidos = criterios.filter((x) => !x.ok)
  // En modo backend también cuentan el compromiso y la disponibilidad que informa el backend.
  const razonesApi = f.backend ? elegibilidadBackend(f.id)?.razones.get(c.id) : undefined
  const otroCompromiso =
    c.compromiso !== f.id && (!!c.compromiso || !!razonesApi?.has('active_commitment_conflict'))
  const noDisponible = !!razonesApi?.has('candidate_unavailable')
  return {
    porcentaje: Math.round((cumplidos.length / criterios.length) * 100),
    // Asignación única: con otro compromiso activo no se puede aprobar aunque calce.
    compatible: !fallidos.length && !otroCompromiso && !noDisponible,
    // Primero lo que impide la asignación, luego lo que calza.
    razones: [
      ...(otroCompromiso ? ['Ya tiene otro cupo asignado'] : []),
      ...(noDisponible ? ['No está disponible'] : []),
      ...fallidos.map((x) => x.razon),
      ...cumplidos.map((x) => x.razon),
    ],
  }
}

export function sondear(reemplazoId: string): Respuesta {
  if (modoApi()) {
    const pre = prevalidarSondeo(reemplazoId)
    if (pre) return pre
    return despachar(apiSondear(reemplazoId), 'Consultando disponibilidad a los candidatos elegibles, en orden de prioridad.')
  }
  const s = getState()
  const r = s.reemplazos.find((x) => x.id === reemplazoId)
  if (!r) return { ok: false, mensaje: 'El caso ya no existe.' }
  const f = s.filas.find((x) => x.id === r.filaId)
  if (!f) return { ok: false, mensaje: 'El cupo ya no existe.' }
  if (r.aprobado) return { ok: false, mensaje: 'Este cupo ya tiene un reemplazo aprobado.' }
  if (r.estado === 'ratificado' || r.estado === 'cerrado_original') return { ok: false, mensaje: 'Este caso ya está cerrado.' }
  // Idempotente: el sondeo automático y el botón no abren dos rondas en paralelo.
  if (r.estado === 'sondeando') return { ok: true, mensaje: 'Ya se está consultando disponibilidad para este cupo.' }
  const { elegibles } = elegibilidad(f, s)
  const cola = elegibles.filter((c) => !r.respuestas[c.id] || ['pendiente', 'sin_contacto'].includes(r.respuestas[c.id]))
  if (!cola.length) return { ok: false, mensaje: 'No quedan candidatos elegibles por consultar.' }
  setState((st) => ({
    ...st,
    reemplazos: st.reemplazos.map((x) => (x.id === reemplazoId ? { ...x, estado: 'sondeando' } : x)),
    eventos: [...st.eventos, evento('llamada', 'Eloísa', `Consulta disponibilidad a ${cola.length} ${cola.length === 1 ? 'candidato' : 'candidatos'} para el cupo de ${f.hora} en ${f.pabellon}, en orden de prioridad.`, f.id)],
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
      setState((st) => ({ ...st, eventos: [...st.eventos, evento('llamada', 'Eloísa', `Sondeo: ${c.nombre} ${texto[v]}.`, cupo.id)] }))
      alTerminar()
    })
  })
}

export function aprobarReemplazo(reemplazoId: string, aprobadoId: string, suplentes: string[]): Respuesta & { repetido?: boolean } {
  if (modoApi()) {
    // Aprobación transaccional e idempotente en el backend (Idempotency-Key + expected_version).
    const pre = prevalidarAprobacion(reemplazoId)
    if (pre) return pre
    const nombre = getState().candidatos.find((x) => x.id === aprobadoId)?.nombre ?? 'el candidato'
    return despachar(apiAprobarReemplazo(reemplazoId, aprobadoId, suplentes), `Reemplazo aprobado. Citando a ${nombre}.`)
  }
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
  setState((st) => ({ ...st, intentos: [...st.intentos, intento], eventos: [...st.eventos, evento('llamada', 'Eloísa', `Llama a ${c.nombre} para citarle (intento ${previos + 1}).`, cupo.id)] }))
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
        setState((st) => ({ ...st, eventos: [...st.eventos, evento('llamada', 'Eloísa', `Sin contacto con ${c.nombre} para la citación. ${Date.now() < venc ? `Reintenta antes del plazo (${horaDe(rr.citacionVence)}).` : ''}`, cupo.id)] }))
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
    intentos: st.intentos.map((i) => (i.candidatoId === cerrada && i.filaId === r.filaId && (i.estado === 'marcando' || i.estado === 'en_curso') ? { ...i, estado: 'cancelado', estadoVoz: null, accionActual: null } : i)),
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
            escenarioDemo: undefined,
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
  if (modoApi()) {
    const nombre = s.candidatos.find((x) => x.id === candidatoId)?.nombre ?? 'la reserva'
    return despachar(apiOfrecerReserva(reemplazoId, candidatoId), `Citando a ${nombre}.`)
  }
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
  if (modoApi()) {
    // Tras aprobar, el backend no desplaza al candidato: registra la reaparición y abre una alerta.
    const p = apiMantenerOriginal(reemplazoId)
    if (r.aprobado) {
      despachar(p, '')
      return { ok: false, mensaje: 'El reemplazo ya está aprobado: el caso del original se deriva a la bandeja de alertas.' }
    }
    return despachar(p, `${r.original.paciente} mantiene su hora. Sondeo cerrado.`)
  }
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
  // Consulta /api/v1/health; si el backend responde, el tablero pasa a modo backend.
  iniciarBackendBridge()
  // Al recargar, una llamada que estaba en curso queda incierta: se revisa antes de volver a marcar.
  setState((s) => {
    const enVuelo = s.intentos.filter((i) => i.estado === 'marcando' || i.estado === 'en_curso')
    if (!enVuelo.length && !s.reemplazos.some((r) => r.estado === 'sondeando')) return s
    const ids = new Set(enVuelo.map((i) => i.id))
    const confirmaciones = enVuelo.filter((i) => i.proposito === 'confirmacion' && i.filaId)
    const filasRevision = new Set(confirmaciones.map((i) => i.filaId))
    return {
      ...s,
      intentos: s.intentos.map((i) => (ids.has(i.id) ? { ...i, estado: i.proposito === 'confirmacion' ? 'incierto' : 'cancelado', estadoVoz: null, accionActual: null } : i)),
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
  // Con backend, reintentos, cortes y plazos de citación los maneja su scheduler.
  if (esRemoto()) return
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
      vencidas.forEach((f) => programarSondeo(f.id))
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

/** Cancela la demo activa: detiene intentos y limpia todo el estado para empezar de nuevo. */
export async function cancelarDemoConRespuesta(slotId?: string | null): Promise<Respuesta> {
  if (modoApi()) return apiCancelarDemo(slotId)

  for (const t of timers) clearTimeout(t)
  timers.clear()
  resetDemo()
  return { ok: true, mensaje: 'Demo cancelada y tablero reiniciado.' }
}
