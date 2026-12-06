// Puente entre el tablero y el backend local (OpenAPI v1.1.0).
//
// Al iniciar consulta GET /api/v1/health con un plazo corto. Si responde, el
// tablero pasa a modo 'api': muestra lo que dice el backend, lo refresca por
// polling cada 3 s (o según poll_after_seconds tras un 202) y envía cada
// mutación con Idempotency-Key y expected_version. Si no responde, se queda en
// modo 'local' con el simulador intacto y sin ruido: reconectarBackend() lo
// vuelve a intentar a pedido.
//
// No importa actions.ts ni sim.ts: ellos llaman aquí cuando modoApi() es true.

import { useSyncExternalStore } from 'react'
import {
  ApiError,
  crearApiClient,
  mensajeError,
  nuevoUuid,
  resolverBaseUrl,
  type Alert,
  type ApiClient,
  type ApiEvent,
  type Candidate,
  type ContactAttempt,
  type DashboardDailyResponse,
  type DashboardSlotItem,
  type OfferStatus,
  type PatientInput,
  type SlotCandidatesResponse,
  type SlotDecisionType,
  type SlotOffersResponse,
  type SlotRequirements,
  type SurgicalSlotDetail,
  type SurgicalTable,
  type UpdateCandidateRequest,
} from './api'
import {
  accionResolucion,
  candidatoACreate,
  candidatoAUpdate,
  candidatosACsv,
  diasDesdeHoyChile,
  estadoDesdeBackend,
  fechaDeIso,
  filaACreateSlot,
  filaAUpdateSlot,
  filasACsvTabla,
  horaDeIsoLocal,
  indexarElegibilidad,
  isoChile,
  politicaAutomatica,
  politicaDesdeConfig,
  politicaVigenteParaPrueba,
  telefonoLegible,
  tiempo,
  type ElegibilidadBackend,
  type InstantaneaBackend,
} from './apiMapper'
import { activarModoRemoto, desactivarModoRemoto, esRemoto, getState, setState } from './store'
import type { Alerta, Candidato, Config, Estado, Fila, Reemplazo } from './types'
import { addDays, fechaLarga, nextWorkday, today } from './format'
import { AYUNO, nuevaFila, nuevoCandidato } from './seed'

export type Respuesta = { ok: boolean; mensaje: string }

// ---------- Estado de conexión ----------

export type EstadoConexion = 'conectado' | 'local' | 'conectando' | 'error'

export interface BackendStatus {
  estado: EstadoConexion
  modo: 'api' | 'local'
  /** host:puerto del backend, por ejemplo 127.0.0.1:8000. */
  host: string
  url: string
  /** Motivo legible del último problema, si lo hay. */
  mensaje: string | null
  version: string | null
  ultimaSync: string | null
}

const POLL_MS = 3000
const HEALTH_TIMEOUT_MS = 3500
const FALLOS_ANTES_DE_SOLTAR = 3
const LIMITE = 200

const baseUrl = resolverBaseUrl()
const api: ApiClient | null = baseUrl.ok ? crearApiClient(baseUrl.url) : null
const HOST = baseUrl.ok ? baseUrl.host : '127.0.0.1:8000'

let status: BackendStatus = {
  estado: baseUrl.ok ? 'conectando' : 'local',
  modo: 'local',
  host: HOST,
  url: baseUrl.url,
  mensaje: baseUrl.ok ? null : baseUrl.motivo,
  version: null,
  ultimaSync: null,
}
const oyentesStatus = new Set<() => void>()

function setStatus(patch: Partial<BackendStatus>) {
  status = { ...status, ...patch }
  oyentesStatus.forEach((l) => l())
}

export function getBackendStatus(): BackendStatus {
  return status
}

/** Estado de la conexión con el backend para la UI. */
export function useBackendStatus(): BackendStatus {
  return useSyncExternalStore(
    (l) => {
      oyentesStatus.add(l)
      return () => oyentesStatus.delete(l)
    },
    () => status,
  )
}

/** true cuando el tablero muestra datos del backend y las mutaciones van a la API. */
export function modoApi(): boolean {
  return status.modo === 'api' && esRemoto()
}

// ---------- Avisos para la UI (toasts) ----------

export interface AvisoBackend {
  mensaje: string
  tono: 'ok' | 'bad' | 'info'
}

const oyentesAvisos = new Set<(a: AvisoBackend) => void>()

export function suscribirAvisosBackend(fn: (a: AvisoBackend) => void): () => void {
  oyentesAvisos.add(fn)
  return () => {
    oyentesAvisos.delete(fn)
  }
}

function avisar(mensaje: string, tono: AvisoBackend['tono'] = 'bad') {
  oyentesAvisos.forEach((f) => f({ mensaje, tono }))
}

// ---------- Caché de lo que respondió el backend ----------

const dias = new Map<string, DashboardDailyResponse>()
const detalles = new Map<string, SurgicalSlotDetail>()
const elegibilidades = new Map<string, ElegibilidadBackend>()
const ofertas = new Map<string, SlotOffersResponse>()
const porTabla = new Map<string, { intentos: ContactAttempt[]; alertas: Alert[]; eventos: ApiEvent[] }>()
let candidatosApi: Candidate[] = []

// Cambios del tablero que aún no confirma el backend.
const borradoresFilas = new Map<string, Fila>()
const borradoresCandidatos = new Map<string, Candidato>()
const parchesFilas = new Map<string, Partial<Fila>>()
const parchesCandidatos = new Map<string, Partial<Candidato>>()
const filasOcultas = new Set<string>()

function limpiarCaches() {
  dias.clear()
  detalles.clear()
  elegibilidades.clear()
  ofertas.clear()
  porTabla.clear()
  candidatosApi = []
  borradoresFilas.clear()
  borradoresCandidatos.clear()
  parchesFilas.clear()
  parchesCandidatos.clear()
  filasOcultas.clear()
}

/** Elegibilidad calculada por el backend para un cupo (la usan elegibilidad() y criteriosCandidato()). */
export function elegibilidadBackend(slotId: string): ElegibilidadBackend | undefined {
  return modoApi() ? elegibilidades.get(slotId) : undefined
}

function tablaDe(fecha: string): SurgicalTable | undefined {
  return dias.get(fecha)?.tables?.[0]
}

function tablaPorId(id: string): SurgicalTable | undefined {
  for (const d of dias.values()) for (const t of d.tables ?? []) if (t.id === id) return t
  return undefined
}

function slotPorId(id: string): DashboardSlotItem | undefined {
  for (const d of dias.values()) for (const s of d.slots ?? []) if (s.id === id) return s
  return undefined
}

// ---------- Fecha activa y cupo en foco ----------

let fechaActiva = ''
let foco: string | null = null

function fechaInicial(): string {
  try {
    const g = sessionStorage.getItem('cq:fecha')
    if (g && /^\d{4}-\d{2}-\d{2}$/.test(g)) return g
  } catch {
    /* sin sessionStorage */
  }
  return nextWorkday()
}

/** El tablero cambió de día: en modo api se sincroniza ese día de inmediato. */
export function fijarFechaBackend(fecha: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha === fechaActiva) return
  fechaActiva = fecha
  if (modoApi()) void sincronizar()
}

/** Cupo seleccionado en el escenario: se refresca su detalle, elegibilidad y ofertas en cada ciclo. */
export function enfocarCupoBackend(slotId: string | null) {
  if (slotId === foco) return
  foco = slotId
  if (modoApi() && slotId && slotPorId(slotId) && !detalles.has(slotId)) void sincronizar()
}

// ---------- Sincronización ----------

let generacion = 0
let fallos = 0
let timer: ReturnType<typeof setTimeout> | null = null
let enCurso: Promise<void> | null = null
let siguiente: Promise<void> | null = null

function cliente(): ApiClient {
  if (!api) throw new ApiError(0, 'INVALID_BASE_URL', baseUrl.ok ? 'Backend no configurado.' : baseUrl.motivo)
  return api
}

/** Ofertas que todavía pueden cambiar sin que cambie la versión del cupo. */
const OFERTAS_VIVAS = new Set<OfferStatus>(['probe_pending', 'probe_in_progress', 'probe_available', 'approved_queued_backup', 'citation_in_progress'])

async function refrescarCupo(c: ApiClient, s: DashboardSlotItem): Promise<void> {
  const prev = detalles.get(s.id)
  const enFlujo = s.status === 'at_risk' || s.status === 'reassignment_pending' || s.status === 'reassigned'
  const activo = s.status === 'at_risk' || s.status === 'reassignment_pending' || s.id === foco
  const casoPrevio = prev?.cases?.find((x) => x.id === s.case_id)?.status ?? null
  const tareas: Promise<unknown>[] = []
  if (!prev || prev.version !== s.version || activo || casoPrevio !== s.case_status) tareas.push(c.getSlot(s.id).then((d) => detalles.set(s.id, d)))

  const acciones = s.allowed_actions ?? []
  if (activo && (acciones.includes('view_candidates') || acciones.includes('approve_replacement') || acciones.includes('probe_candidates')))
    tareas.push(c.listSlotCandidates(s.id).then((r) => elegibilidades.set(s.id, indexarElegibilidad(r))))

  // Un sondeo que pasa a disponible o una citación que avanza no cambian la versión del
  // cupo: mientras el cupo esté en riesgo, en reasignación o con ofertas abiertas, sus
  // ofertas se consultan en cada ciclo. Un cupo reasignado se vuelve a consultar cuando
  // cambia de versión (por ejemplo, al ratificarse la citación).
  const prevOf = ofertas.get(s.id)
  const ofertasVivas = !!prevOf?.offers?.some((o) => OFERTAS_VIVAS.has(o.status))
  const versionCambio = !!prevOf && prevOf.slot_version !== s.version
  if ((activo && (enFlujo || acciones.includes('view_offers'))) || ofertasVivas || (enFlujo && !prevOf) || versionCambio)
    tareas.push(c.listSlotOffers(s.id).then((r) => ofertas.set(s.id, r)))

  // El detalle es complementario: si falla, se conserva el anterior.
  await Promise.allSettled(tareas)
}

/** Trae el día activo, sus intentos, alertas y eventos, los candidatos y el detalle de cada cupo. */
async function cargar(gen: number): Promise<void> {
  const c = cliente()
  if (!fechaActiva) fechaActiva = fechaInicial()
  const fecha = fechaActiva
  const [dash, cands] = await Promise.all([c.getDailyDashboard(fecha), c.listCandidates({ limit: LIMITE })])
  if (gen !== generacion) return
  const tablas = dash.tables ?? []
  const listas = await Promise.all(
    tablas.map(async (t) => {
      const [intentos, alertas, eventos] = await Promise.all([
        c.listAttempts({ table_id: t.id, limit: LIMITE }),
        c.listAlerts({ table_id: t.id, limit: LIMITE }),
        c.listEvents({ table_id: t.id, limit: LIMITE }),
      ])
      return { id: t.id, intentos: intentos.items ?? [], alertas: alertas.items ?? [], eventos: eventos.items ?? [] }
    }),
  )
  if (gen !== generacion) return
  // Solo se muestra el día activo: los días visitados antes no dejan alertas ni intentos viejos.
  for (const [d, previo] of dias) {
    if (d === fecha) continue
    for (const t of previo.tables ?? []) porTabla.delete(t.id)
    dias.delete(d)
  }
  // Las tablas que este día dejó de tener ya no aportan intentos ni alertas.
  for (const t of dias.get(fecha)?.tables ?? []) if (!tablas.some((x) => x.id === t.id)) porTabla.delete(t.id)
  dias.set(fecha, dash)
  candidatosApi = cands.items ?? []
  for (const l of listas) porTabla.set(l.id, { intentos: l.intentos, alertas: l.alertas, eventos: l.eventos })

  await Promise.all((dash.slots ?? []).map((s) => refrescarCupo(c, s)))
  if (gen !== generacion) return

  const vigentes = new Set([...dias.values()].flatMap((d) => (d.slots ?? []).map((s) => s.id)))
  for (const m of [detalles, elegibilidades, ofertas] as Map<string, unknown>[]) for (const k of [...m.keys()]) if (!vigentes.has(k)) m.delete(k)
}

function unicosPorId<T extends { id: string }>(xs: T[]): T[] {
  return [...new Map(xs.map((x) => [x.id, x])).values()]
}

/** Estado del tablero = backend + borradores y cambios en vuelo. */
function componer(): Estado {
  const base = getState()
  const tablas = [...porTabla.values()]
  const snap: InstantaneaBackend = {
    dias: [...dias.values()],
    detalles,
    ofertas,
    alertas: unicosPorId(tablas.flatMap((t) => t.alertas)),
    intentos: unicosPorId(tablas.flatMap((t) => t.intentos)),
    eventos: unicosPorId(tablas.flatMap((t) => t.eventos)),
    candidatos: candidatosApi,
  }
  const e = estadoDesdeBackend(snap, base, fechaActiva || fechaInicial())
  const filas = [
    ...e.filas.filter((f) => !filasOcultas.has(f.id)).map((f) => (parchesFilas.has(f.id) ? { ...f, ...parchesFilas.get(f.id) } : f)),
    ...borradoresFilas.values(),
  ]
  const candidatos = [...e.candidatos.map((c) => (parchesCandidatos.has(c.id) ? { ...c, ...parchesCandidatos.get(c.id) } : c)), ...borradoresCandidatos.values()]
  return { ...e, filas, candidatos, config: { ...e.config, camasDisponibles: base.config.camasDisponibles } }
}

/** Reutiliza los objetos que no cambiaron para no re-renderizar el tablero en cada ciclo. */
function reutilizar<T extends { id: string }>(prev: T[], next: T[]): T[] {
  const porId = new Map(prev.map((x) => [x.id, x]))
  let igual = prev.length === next.length
  const out = next.map((x, i) => {
    const p = porId.get(x.id)
    if (p && JSON.stringify(p) === JSON.stringify(x)) {
      if (prev[i] !== p) igual = false
      return p
    }
    igual = false
    return x
  })
  return igual ? prev : out
}

function mismo<T>(a: T, b: T): T {
  return JSON.stringify(a) === JSON.stringify(b) ? a : b
}

function aplicar(next: Estado) {
  setState((prev) => {
    const r: Estado = {
      ...prev,
      filas: reutilizar(prev.filas, next.filas),
      candidatos: reutilizar(prev.candidatos, next.candidatos),
      intentos: reutilizar(prev.intentos, next.intentos),
      alertas: reutilizar(prev.alertas, next.alertas),
      reemplazos: reutilizar(prev.reemplazos, next.reemplazos),
      eventos: reutilizar(prev.eventos, next.eventos),
      revisiones: mismo(prev.revisiones, next.revisiones),
      config: mismo(prev.config, next.config),
      jornadasCerradas: mismo(prev.jornadasCerradas, next.jornadasCerradas),
    }
    const cambio = (Object.keys(r) as (keyof Estado)[]).some((k) => r[k] !== prev[k])
    return cambio ? r : prev
  })
}

/** Recompone el tablero sin pedir nada al backend (borradores y cambios en vuelo). */
function recomponer() {
  if (modoApi()) aplicar(componer())
}

async function ejecutarSync(): Promise<void> {
  const gen = generacion
  try {
    await cargar(gen)
    if (gen !== generacion || !modoApi()) return
    fallos = 0
    aplicar(componer())
    setStatus({ estado: 'conectado', mensaje: null, ultimaSync: new Date().toISOString() })
  } catch (e) {
    if (gen !== generacion || !modoApi()) return
    fallos++
    if (fallos >= FALLOS_ANTES_DE_SOLTAR) soltarBackend(`${mensajeError(e)} Vuelve la simulación local.`)
  }
}

/** Sincroniza ya. Si hay una sincronización en curso, encadena una más (con lo que se acaba de enviar). */
export function sincronizar(): Promise<void> {
  if (!modoApi()) return Promise.resolve()
  if (!enCurso) {
    enCurso = ejecutarSync().finally(() => {
      enCurso = null
    })
    return enCurso
  }
  if (!siguiente)
    siguiente = enCurso.then(() => {
      siguiente = null
      return sincronizar()
    })
  return siguiente
}

const POLL_LIVE_MS = 1200

function hayLlamadaEnVivo(): boolean {
  for (const tabla of porTabla.values()) {
    for (const a of tabla.intentos) {
      if (ESTADO_INTENTO_ACTIVO.has(a.technical_status)) return true
    }
  }
  return false
}

function programar(ms?: number) {
  if (timer) clearTimeout(timer)
  timer = null
  if (!modoApi()) return
  const espera = ms ?? (hayLlamadaEnVivo() ? POLL_LIVE_MS : POLL_MS)
  timer = setTimeout(async () => {
    timer = null
    await sincronizar()
    // Si una respuesta 202 ya programó un ciclo más corto, se respeta.
    if (!timer) programar()
  }, espera)
}

/** Tras un 202 Accepted: refresca ahora y vuelve a consultar según poll_after_seconds. */
async function tras202(r: { poll_after_seconds?: number }) {
  await sincronizar()
  programar(Math.max(1, Math.round(r.poll_after_seconds ?? POLL_MS / 1000)) * 1000)
}

/** Vuelve al simulador local (backend caído o sin respuesta). */
function soltarBackend(mensaje: string) {
  generacion++
  if (timer) clearTimeout(timer)
  timer = null
  fallos = 0
  desactivarModoRemoto()
  limpiarCaches()
  setStatus({ estado: 'error', modo: 'local', mensaje })
  avisar(mensaje, 'bad')
}

// ---------- Conexión ----------

let iniciado = false
let conectando: Promise<void> | null = null

/** Se llama una vez al arrancar la app (desde iniciarSimulacion). */
export function iniciarBackendBridge() {
  if (iniciado) return
  iniciado = true
  void conectar(false)
}

/** Reintento manual desde Herramientas. */
export function reconectarBackend(): Promise<void> {
  return conectar(true)
}

function conectar(manual: boolean): Promise<void> {
  if (!api) {
    setStatus({ estado: 'local', modo: 'local', mensaje: baseUrl.ok ? null : baseUrl.motivo })
    if (manual && !baseUrl.ok) avisar(baseUrl.motivo, 'bad')
    return Promise.resolve()
  }
  if (conectando) return conectando
  const c = api
  const gen = ++generacion
  setStatus({ estado: 'conectando' })
  conectando = (async () => {
    let sano = false
    try {
      const salud = await c.getHealth(HEALTH_TIMEOUT_MS)
      sano = true
      if (gen !== generacion) return
      if (!esRemoto()) limpiarCaches()
      await cargar(gen)
      if (gen !== generacion) return
      const estado = componer()
      fallos = 0
      // Primero el modo y después el estado: así el primer render ya ve modoApi() === true.
      setStatus({
        estado: 'conectado',
        modo: 'api',
        version: salud.version ?? null,
        mensaje: salud.status === 'degraded' ? 'El backend informa un estado degradado.' : null,
        ultimaSync: new Date().toISOString(),
      })
      if (esRemoto()) aplicar(estado)
      else activarModoRemoto(estado)
      programar()
      if (manual) avisar(`Conectado al backend ${HOST}. El tablero muestra sus datos.`, 'ok')
    } catch (e) {
      if (gen !== generacion) return
      if (esRemoto()) {
        soltarBackend(`${mensajeError(e)} Vuelve la simulación local.`)
        return
      }
      // Sin backend al arrancar es lo normal: modo local, sin avisos.
      const sinRespuesta = !sano && e instanceof ApiError && e.sinConexion
      setStatus({ estado: sinRespuesta ? 'local' : 'error', modo: 'local', mensaje: sinRespuesta ? null : mensajeError(e) })
      if (manual)
        avisar(
          sinRespuesta ? `No hay respuesta en ${HOST}. Sigue la simulación local.` : `El backend respondió, pero no se pudo cargar el tablero: ${mensajeError(e)}`,
          'bad',
        )
    } finally {
      conectando = null
    }
  })()
  return conectando
}

// ---------- Utilidades de mutación ----------

const enVuelo = new Map<string, Promise<Respuesta>>()

/** Un doble clic reutiliza la misma operación (y la misma Idempotency-Key). */
function unaVez<T extends Respuesta>(firma: string, fn: (key: string) => Promise<T>): Promise<T> {
  const ya = enVuelo.get(firma) as Promise<T> | undefined
  if (ya) return ya
  const p = fn(nuevoUuid()).finally(() => enVuelo.delete(firma))
  enVuelo.set(firma, p)
  return p
}

/** Ejecuta una mutación y traduce cualquier error a un mensaje claro en español. */
async function conManejo(fn: () => Promise<string>, alConflicto?: () => Respuesta | null): Promise<Respuesta> {
  try {
    return { ok: true, mensaje: await fn() }
  } catch (e) {
    if (e instanceof ApiError && (e.status === 409 || e.code === 'NOT_FOUND')) {
      await sincronizar()
      const r = alConflicto?.()
      if (r) return r
    } else if (e instanceof ApiError && e.sinConexion) void sincronizar()
    return { ok: false, mensaje: mensajeError(e) }
  }
}

const listo = (r: Respuesta) => Promise.resolve(r)

/**
 * Para las funciones síncronas de actions.ts y sim.ts: responden de inmediato y,
 * si el backend rechaza, el aviso llega como toast (lo muestra MinimalHeader).
 */
export function despachar(p: Promise<Respuesta>, optimista: string, avisarExito = false): Respuesta {
  p.then(
    (r) => {
      if (!r.ok) avisar(r.mensaje, 'bad')
      else if (avisarExito && r.mensaje) avisar(r.mensaje, 'ok')
    },
    (e) => avisar(mensajeError(e), 'bad'),
  )
  return { ok: true, mensaje: optimista }
}

function fila(id: string): Fila | undefined {
  return getState().filas.find((f) => f.id === id)
}

function noGuardada(f: Fila): Respuesta {
  return { ok: false, mensaje: `La fila de ${f.paciente || 'esta cirugía'} aún no está guardada en el backend: completa sus datos primero.` }
}

const GUION_PREDETERMINADO =
  'Informar que la llamada es automatizada y grabada. Confirmar que habla con la persona citada, sin pedir datos de identidad. Leer fecha, hora, lugar e indicaciones del guion. Derivar dudas clínicas a coordinación.'

const tablasEnCreacion = new Map<string, Promise<SurgicalTable>>()

export interface OpcionesTabla {
  /**
   * Para pruebas en vivo: si la tabla existente ya venció, vence en menos de 90 min,
   * aún no abre su ventana o no sondea sola al quedar un cupo en riesgo, se le aplica
   * la política automática (PATCH /tables/{id}) antes de llamar.
   */
  asegurarVentana?: boolean
}

/**
 * Tabla diaria de una fecha: la cargada, la que exista en el backend o una nueva.
 *
 * Una tabla nueva lleva la política automática (politicaAutomatica): ventana desde las
 * 00:00 de hoy hasta las 23:59 del día de servicio o de mañana en America/Santiago,
 * reintento cada 1 min, 3 intentos, 15 min para responder la citación y sondeo
 * automático al quedar un cupo en riesgo.
 */
export function asegurarTablaParaFecha(fecha: string, opts: OpcionesTabla = {}): Promise<SurgicalTable> {
  const cargada = tablaDe(fecha)
  if (cargada && (!opts.asegurarVentana || cargada.status === 'closed' || politicaVigenteParaPrueba(cargada.retry_policy))) return Promise.resolve(cargada)
  const firma = `${fecha}:${opts.asegurarVentana ? 'ventana' : 'simple'}`
  const ya = tablasEnCreacion.get(firma)
  if (ya) return ya
  const c = cliente()
  const p = (async () => {
    const buscar = async () => (await c.listTables({ date: fecha, limit: 5 })).items?.find((t) => t.service_date === fecha)
    let tabla = await buscar()
    if (!tabla) {
      try {
        tabla = await c.createTable({
          title: `Tabla quirúrgica ${fechaLarga(fecha).toLowerCase()}`,
          service_date: fecha,
          mode: 'daily',
          script_guidance: GUION_PREDETERMINADO,
          retry_policy: politicaAutomatica(fecha),
        })
      } catch (e) {
        // Otra pestaña la creó entre medio.
        const otra = e instanceof ApiError && e.status === 409 ? await buscar() : undefined
        if (!otra) throw e
        tabla = otra
      }
    }
    if (opts.asegurarVentana && tabla.status !== 'closed' && !politicaVigenteParaPrueba(tabla.retry_policy)) {
      try {
        tabla = await c.updateTable(tabla.id, { expected_version: tabla.version, retry_policy: politicaAutomatica(fecha) })
      } catch (e) {
        // Otro cambio llegó antes: se reintenta una vez con la versión vigente.
        if (!(e instanceof ApiError && e.esConflictoVersion)) throw e
        const actual = await c.getTable(tabla.id)
        tabla = politicaVigenteParaPrueba(actual.retry_policy)
          ? actual
          : await c.updateTable(actual.id, { expected_version: actual.version, retry_policy: politicaAutomatica(fecha) })
      }
    }
    return tabla
  })().finally(() => tablasEnCreacion.delete(firma))
  tablasEnCreacion.set(firma, p)
  return p
}

async function versionTabla(tableId: string, conocida: number | null): Promise<number> {
  if (conocida) return conocida
  return (tablaPorId(tableId) ?? (await cliente().getTable(tableId))).version
}

// ---------- Llamadas ----------

/** Chequeo inmediato antes de llamar; null si se puede enviar al backend. */
export function prevalidarLlamada(filaId: string): Respuesta | null {
  const f = fila(filaId)
  if (!f) return { ok: false, mensaje: 'La fila ya no existe.' }
  if (!f.backend) return noGuardada(f)
  if (getState().intentos.some((i) => i.filaId === filaId && i.candidatoId === null && (i.estado === 'marcando' || i.estado === 'en_curso')))
    return { ok: true, mensaje: `Ya hay una llamada en curso con ${f.paciente}.` }
  if (!f.backend.allowedActions.includes('contact')) return { ok: false, mensaje: `El backend no permite llamar a ${f.paciente} en el estado actual del cupo.` }
  return null
}

export function apiLlamar(filaId: string): Promise<Respuesta> {
  const pre = prevalidarLlamada(filaId)
  if (pre) return listo(pre)
  const f = fila(filaId) as Fila
  const meta = f.backend!
  return unaVez(`contact:${f.id}:${meta.slotVersion}`, (key) =>
    conManejo(async () => {
      const r = await cliente().contactSlot(f.id, { expected_version: meta.slotVersion, purpose: 'notice_and_confirmation' }, key)
      await tras202(r)
      return `Llamando a ${f.paciente}.`
    }),
  )
}

/** Contacto por lote, agrupado por tabla diaria. */
async function contactarLote(filas: Fila[], firma: string): Promise<Respuesta & { llamadas: number }> {
  const grupos = new Map<string, Fila[]>()
  for (const f of filas) if (f.backend) grupos.set(f.backend.tableId, [...(grupos.get(f.backend.tableId) ?? []), f])
  let llamadas = 0
  const errores: string[] = []
  for (const [tableId, fs] of grupos) {
    const r = await unaVez(`${firma}:${tableId}`, (key) =>
      conManejo(async () => {
        const version = await versionTabla(tableId, fs[0].backend?.tableVersion ?? null)
        const res = await cliente().contactTableBatch(tableId, { expected_version: version, purpose: 'notice_and_confirmation', slot_ids: fs.map((f) => f.id) }, key)
        llamadas += res.attempts?.length ?? fs.length
        await tras202(res)
        return ''
      }),
    )
    if (!r.ok) errores.push(r.mensaje)
  }
  return { ok: !errores.length, mensaje: errores.join(' '), llamadas }
}

export function filasLlamables(ids: string[]): { llamables: Fila[]; omitidas: number } {
  const set = new Set(ids)
  const sel = getState().filas.filter((f) => set.has(f.id) && f.estadoContacto === 'pendiente' && f.estadoCirugia === 'programada')
  const llamables = sel.filter((f) => f.backend?.allowedActions.includes('contact'))
  return { llamables, omitidas: sel.length - llamables.length }
}

export async function apiLlamarVarias(ids: string[]): Promise<Respuesta> {
  const { llamables } = filasLlamables(ids)
  if (!llamables.length) return { ok: false, mensaje: 'No hay cirugías pendientes que el backend permita llamar.' }
  const r = await contactarLote(llamables, `batch:${llamables.map((f) => f.id).join(',')}`)
  return r.ok ? { ok: true, mensaje: `${r.llamadas} ${r.llamadas === 1 ? 'llamada encolada' : 'llamadas encoladas'} en el backend.` } : r
}

export function pendientesDeRonda(fecha: string): Fila[] {
  return getState()
    .filas.filter((f) => f.fecha === fecha && f.backend && f.estadoContacto === 'pendiente' && f.estadoCirugia === 'programada' && f.backend.allowedActions.includes('contact'))
    .sort((a, b) => (a.hora || '99:99').localeCompare(b.hora || '99:99') || a.pabellon.localeCompare(b.pabellon))
}

export async function apiRonda(fecha: string): Promise<{ ok: boolean; llamadas: number; mensaje: string }> {
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fechaLarga(fecha).toLowerCase() : fecha
  if (getState().jornadasCerradas.includes(fecha)) return { ok: false, llamadas: 0, mensaje: `La jornada del ${dia} ya está cerrada.` }
  const pendientes = pendientesDeRonda(fecha)
  if (!pendientes.length) return { ok: false, llamadas: 0, mensaje: `No quedan cirugías pendientes de llamar el ${dia}.` }
  const r = await contactarLote(pendientes, `ronda:${fecha}:${pendientes.map((f) => `${f.id}@${f.backend?.slotVersion}`).join(',')}`)
  if (!r.ok) return { ok: false, llamadas: r.llamadas, mensaje: r.mensaje }
  return { ok: true, llamadas: r.llamadas, mensaje: `Ronda autónoma: ${r.llamadas} ${r.llamadas === 1 ? 'llamada' : 'llamadas'} para el ${dia}, en orden de hora.` }
}

export function apiRevisarIncierto(intentoId: string): Promise<Respuesta> {
  const i = getState().intentos.find((x) => x.id === intentoId)
  if (!i?.backend) return listo({ ok: false, mensaje: 'El intento ya no existe en el backend.' })
  if (!i.backend.allowedActions.includes('resolve_uncertain')) return listo({ ok: true, mensaje: 'El intento ya estaba revisado.' })
  return unaVez(`uncertain:${intentoId}`, (key) =>
    conManejo(async () => {
      await cliente().resolveUncertainAttempt(intentoId, { resolution: 'not_delivered', notes: 'Revisado por coordinación: se puede volver a marcar.' }, key)
      await sincronizar()
      return `Intento con ${i.destinatario} revisado. Se puede volver a marcar.`
    }),
  )
}

export function apiAvisarCambio(filaId: string): Promise<Respuesta> {
  const f = fila(filaId)
  if (!f) return listo({ ok: false, mensaje: 'La fila ya no existe.' })
  const meta = f.backend
  if (!meta) return listo(noGuardada(f))
  const alOriginal = meta.assignmentOrigin !== 'original' && !!meta.originalCaseId
  const caseId = alOriginal ? meta.originalCaseId : meta.caseId
  const version = alOriginal ? meta.originalCaseVersion : meta.caseVersion
  if (!caseId || !version) return listo({ ok: false, mensaje: 'Aún no se carga el caso de este cupo. Intenta en unos segundos.' })
  const destinatario = alOriginal ? (f.original?.paciente ?? 'el paciente original') : f.paciente
  return unaVez(`notify:${caseId}:${version}`, (key) =>
    conManejo(async () => {
      const r = await cliente().notifyCaseChange(caseId, { expected_version: version, reason: 'Cambio de hora o cupo informado por coordinación.' }, key)
      await tras202(r)
      return `Avisando el cambio a ${destinatario}.`
    }),
  )
}

// ---------- Prueba en vivo con el jurado ----------

export interface JuradoBackend {
  nombre: string
  telefonoE164: string
  /** Fecha de nacimiento ficticia (YYYY-MM-DD) y código FICT-######. */
  nacimiento: string
  codigo: string
  hora: string
  pabellon: string
  especialidad: string
  duracion: number
}

/** Día del cupo de prueba: el que se está mirando si no es pasado; si no, el próximo día hábil. */
function fechaJurado(): string {
  const f = fechaActiva || fechaInicial()
  return f >= today() ? f : nextWorkday()
}

export async function apiInyectarJurado(j: JuradoBackend): Promise<{ ok: boolean; filaId: string; mensaje: string }> {
  const fecha = fechaJurado()
  const dia = fechaLarga(fecha).toLowerCase()
  if (getState().jornadasCerradas.includes(fecha)) return { ok: false, filaId: '', mensaje: `La jornada del ${dia} está cerrada en el backend.` }
  let slotId = ''
  try {
    const c = cliente()
    const tabla = await asegurarTablaParaFecha(fecha, { asegurarVentana: true })
    const dash = await c.getDailyDashboard(fecha)
    const existente = (dash.slots ?? []).find((s) => s.start_time === j.hora && s.operating_room === j.pabellon)
    const paciente: PatientInput = { full_name: j.nombre, phone_e164: j.telefonoE164, birth_date: j.nacimiento, identity_code: j.codigo, authorized_representative: null }
    const datos = {
      operating_room: j.pabellon,
      start_time: j.hora,
      duration_minutes: j.duracion,
      specialty: j.especialidad,
      procedure_name: 'Prueba en vivo con jurado',
      preop_instructions: `${AYUNO} Traer exámenes de sangre.`,
      patient: paciente,
    }
    const requisitos = { requires_bed: false, bed_type: null, bed_available: getState().config.camasDisponibles, required_supplies: [], supplies_available: true }
    let version: number
    if (existente && existente.allowed_actions.includes('edit')) {
      const s = await c.updateSlot(existente.id, { expected_version: existente.version, ...datos, block_code: existente.block_code || 'PAB-2-M' })
      slotId = s.id
      version = s.version
    } else if (existente && existente.allowed_actions.includes('delete')) {
      // El cupo no admite edición, pero sí eliminarlo: se rehace con la persona del jurado.
      await c.deleteSlot(existente.id, { expected_version: existente.version })
      const s = await c.createSlot(tabla.id, { ...datos, service_date: fecha, block_code: existente.block_code || 'PAB-2-M', external_row_id: null, requirements: requisitos })
      slotId = s.id
      version = s.version
    } else if (existente) {
      slotId = existente.id
      fechaActiva = fecha
      await sincronizar()
      return {
        ok: false,
        filaId: existente.id,
        mensaje: `El cupo de las ${j.hora} en ${j.pabellon} está en curso y el backend no permite reemplazar a la persona. Ciérralo o elige otro día.`,
      }
    } else {
      const s = await c.createSlot(tabla.id, { ...datos, service_date: fecha, block_code: 'PAB-2-M', external_row_id: null, requirements: requisitos })
      slotId = s.id
      version = s.version
    }
    // Intento antes que llamada: el backend registra el intento antes de llamar al proveedor.
    const r = await c.contactSlot(slotId, { expected_version: version, purpose: 'notice_and_confirmation', notes: 'Prueba en vivo con jurado.' })
    fechaActiva = fecha
    await tras202(r)
    return { ok: true, filaId: slotId, mensaje: `Llamando a ${j.nombre}: cupo de las ${j.hora} en ${j.pabellon}.` }
  } catch (e) {
    fechaActiva = fecha
    await sincronizar()
    if (e instanceof ApiError && e.esTelefonoSintetico)
      return {
        ok: false,
        filaId: slotId,
        mensaje:
          'En modo backend las llamadas son reales y el +56 9 0000 0xxx es un número de prueba: el backend no lo marca. Usa un móvil chileno real (+56 9 XXXX XXXX) fuera del rango +56900000xxx de una persona que autorice participar.',
      }
    return { ok: false, filaId: slotId, mensaje: mensajeError(e) }
  }
}

// ---------- Alertas y decisiones ----------

const NOTA_DECISION: Record<NonNullable<Alerta['decision']>, string> = {
  mantener: 'Coordinación decide mantener la cirugía.',
  suspender: 'Coordinación pasa el cupo a riesgo y busca reemplazo entre los preparados compatibles.',
  devolucion: 'Coordinación registró una devolución de llamada.',
  resuelta: 'Coordinación marcó la alerta como resuelta.',
}

/**
 * Resuelve una alerta en el backend. 'suspender' viaja como 'mark_at_risk' (ver
 * accionResolucion): el cupo queda en riesgo y el backend sondea reemplazos.
 * Si la alerta no está en el tablero visible (otro día), se consulta su versión.
 */
export function apiResolverAlerta(id: string, decision: NonNullable<Alerta['decision']>, nota: string): Promise<Respuesta> {
  const a = getState().alertas.find((x) => x.id === id)
  if (a?.estado === 'resuelta') return listo({ ok: true, mensaje: 'La alerta ya estaba resuelta.' })
  const versionConocida = a?.backend?.alertVersion ?? 0
  const yaResuelta = () => (getState().alertas.find((x) => x.id === id)?.estado === 'resuelta' ? { ok: true, mensaje: 'La alerta ya estaba resuelta.' } : null)
  return unaVez(`alert:${id}:${decision}`, (key) =>
    conManejo(async () => {
      const c = cliente()
      let version = versionConocida
      if (!version) {
        const actual = await c.getAlert(id)
        if (actual.status !== 'open' && actual.status !== 'in_review') return 'La alerta ya estaba resuelta.'
        version = actual.version
      }
      await c.resolveAlert(id, { expected_version: version, resolution_action: accionResolucion(decision), resolution_notes: nota.trim() || NOTA_DECISION[decision] }, key)
      await sincronizar()
      return NOTA_DECISION[decision]
    }, yaResuelta),
  )
}

const TEXTO_DECISION: Record<SlotDecisionType, (p: string) => string> = {
  keep_original: (p) => `${p} mantiene su cirugía.`,
  mark_slot_at_risk: (p) => `Cupo de ${p} marcado en riesgo. El backend inicia la búsqueda de reemplazo.`,
  suspend_slot: (p) => `Cirugía de ${p} suspendida.`,
  revert_postponement: (p) => `${p} recupera su hora. Se cierra el sondeo del cupo.`,
}

export function apiDecision(filaId: string, tipo: SlotDecisionType, motivo: string): Promise<Respuesta> {
  const f = fila(filaId)
  if (!f) return listo({ ok: false, mensaje: 'El cupo ya no existe.' })
  const meta = f.backend
  if (!meta) return listo(noGuardada(f))
  return unaVez(`decision:${f.id}:${tipo}:${meta.slotVersion}`, (key) =>
    conManejo(async () => {
      await cliente().createDecision(f.id, { expected_version: meta.slotVersion, decision_type: tipo, reason: motivo.trim() || 'Decisión de coordinación.' }, key)
      await sincronizar()
      return TEXTO_DECISION[tipo](f.paciente || 'la cirugía')
    }),
  )
}

/** Mantener al original: revierte la postergación si el backend lo permite; si no, mantiene la asignación. */
export function apiMantenerOriginal(reemplazoId: string): Promise<Respuesta> {
  const r = getState().reemplazos.find((x) => x.id === reemplazoId)
  if (!r) return listo({ ok: false, mensaje: 'El caso ya no existe.' })
  const f = fila(r.filaId)
  if (!f?.backend) return listo({ ok: false, mensaje: 'El cupo ya no existe.' })
  const tipo: SlotDecisionType = f.backend.allowedActions.includes('revert_postponement') ? 'revert_postponement' : 'keep_original'
  return apiDecision(f.id, tipo, `${r.original.paciente} quiere mantener su hora.`)
}

// ---------- Sondeo, aprobación y citación ----------

export function prevalidarSondeo(reemplazoId: string): Respuesta | null {
  const r = getState().reemplazos.find((x) => x.id === reemplazoId)
  if (!r) return { ok: false, mensaje: 'El caso ya no existe.' }
  if (r.aprobado) return { ok: false, mensaje: 'Este cupo ya tiene un reemplazo aprobado.' }
  if (r.estado === 'ratificado' || r.estado === 'cerrado_original') return { ok: false, mensaje: 'Este caso ya está cerrado.' }
  // Idempotente: el sondeo automático del backend y el botón no abren dos rondas.
  if (r.estado === 'sondeando') return { ok: true, mensaje: 'Ya se está consultando disponibilidad para este cupo.' }
  const meta = fila(r.filaId)?.backend
  if (!meta) return { ok: false, mensaje: 'El cupo ya no existe.' }
  if (!meta.allowedActions.includes('probe_candidates')) return { ok: false, mensaje: 'El backend no permite sondear este cupo en su estado actual.' }
  return null
}

export function apiSondear(reemplazoId: string): Promise<Respuesta> {
  const pre = prevalidarSondeo(reemplazoId)
  if (pre) return listo(pre)
  const r = getState().reemplazos.find((x) => x.id === reemplazoId) as Reemplazo
  const f = fila(r.filaId) as Fila
  const meta = f.backend!
  return unaVez(`probe:${f.id}:${meta.slotVersion}`, (key) =>
    conManejo(async () => {
      const res = await cliente().startSlotProbes(f.id, { expected_version: meta.slotVersion, candidate_ids: null }, key)
      await tras202(res)
      const n = res.offers?.length ?? 0
      return n ? `Consultando disponibilidad a ${n} ${n === 1 ? 'candidato' : 'candidatos'}.` : 'Sondeo encolado en el backend.'
    }),
  )
}

function nombreCandidato(id: string): string {
  return getState().candidatos.find((c) => c.id === id)?.nombre ?? 'el candidato'
}

function esReserva(id: string, slotId: string): boolean {
  const eb = elegibilidades.get(slotId)?.respuesta
  if (eb?.reserves?.some((x) => x.candidate_id === id)) return true
  return !!getState().candidatos.find((c) => c.id === id)?.reserva
}

/** Aprobación repetida o sin cupo: respuesta inmediata (idempotente), sin ir al backend. */
export function prevalidarAprobacion(reemplazoId: string): (Respuesta & { repetido?: boolean }) | null {
  const r = getState().reemplazos.find((x) => x.id === reemplazoId)
  if (!r) return { ok: false, mensaje: 'El caso ya no existe.' }
  if (r.aprobado) return { ok: true, repetido: true, mensaje: `Este cupo ya estaba aprobado para ${nombreCandidato(r.aprobado)}. No se duplicó la asignación.` }
  const meta = fila(r.filaId)?.backend
  if (!meta) return { ok: false, mensaje: 'El cupo ya no existe.' }
  if (!meta.allowedActions.includes('approve_replacement')) return { ok: false, mensaje: 'El cupo ya no está en riesgo: el backend no permite aprobar un reemplazo.' }
  return null
}

export function apiAprobarReemplazo(reemplazoId: string, aprobadoId: string, suplentes: string[], opts: { reserva?: boolean } = {}): Promise<Respuesta & { repetido?: boolean }> {
  if (!opts.reserva) {
    const pre = prevalidarAprobacion(reemplazoId)
    if (pre) return Promise.resolve(pre)
  }
  const r = getState().reemplazos.find((x) => x.id === reemplazoId)
  if (!r) return listo({ ok: false, mensaje: 'El caso ya no existe.' })
  const f = fila(r.filaId)
  const meta = f?.backend
  if (!f || !meta) return listo({ ok: false, mensaje: 'El cupo ya no existe.' })
  const backups = suplentes.filter((id) => id !== aprobadoId)
  const allowReserve = !!opts.reserva || [aprobadoId, ...backups].some((id) => esReserva(id, f.id))
  const nombre = nombreCandidato(aprobadoId)
  return unaVez(`approve:${f.id}:${aprobadoId}:${backups.join(',')}`, (key) =>
    conManejo(async () => {
      const res = await cliente().approveReplacement(
        f.id,
        {
          expected_version: meta.slotVersion,
          primary_candidate_id: aprobadoId,
          backup_candidate_ids: backups,
          allow_reserve: allowReserve,
          reason: opts.reserva ? 'Coordinación autoriza ofrecer el cupo a la reserva compatible.' : 'Aprobado por coordinación desde el tablero.',
        },
        key,
      )
      await tras202(res)
      return `${opts.reserva ? 'Reserva autorizada' : 'Reemplazo aprobado'}. Citando a ${nombre}.`
    }),
  )
}

export function apiOfrecerReserva(reemplazoId: string, candidatoId: string): Promise<Respuesta> {
  const r = getState().reemplazos.find((x) => x.id === reemplazoId)
  if (!r || r.estado !== 'agotado') return listo({ ok: false, mensaje: 'La reserva se usa solo cuando se agotan los suplentes.' })
  return apiAprobarReemplazo(reemplazoId, candidatoId, [], { reserva: true })
}

// ---------- Tabla quirúrgica ----------

function camas(): boolean {
  return getState().config.camasDisponibles
}

async function crearCupo(f: Fila, key?: string): Promise<string> {
  const body = filaACreateSlot(f, { camasDisponibles: camas() })
  if (!body.ok) throw new Error(body.error)
  const t = await asegurarTablaParaFecha(f.fecha)
  const s = await cliente().createSlot(t.id, { ...body.valor, service_date: t.service_date }, key)
  return s.id
}

/** Crea en el backend un borrador que ya está completo. */
async function guardarBorrador(id: string, conservarSiFalla: boolean): Promise<{ ok: boolean; mensaje: string; id: string | null }> {
  const b = borradoresFilas.get(id)
  if (!b) return { ok: false, mensaje: 'La fila ya no existe.', id: null }
  try {
    const nuevo = await unaVez(`create-slot:${id}`, async (key) => ({ ok: true, mensaje: await crearCupo(b, key) }))
    borradoresFilas.delete(id)
    await sincronizar()
    return { ok: true, mensaje: `Cirugía de ${b.paciente} guardada en el backend.`, id: nuevo.mensaje }
  } catch (e) {
    if (!conservarSiFalla) borradoresFilas.delete(id)
    recomponer()
    return { ok: false, mensaje: mensajeError(e), id: null }
  }
}

function completa(f: Fila): boolean {
  return filaACreateSlot(f, { camasDisponibles: camas() }).ok
}

/**
 * Agrega filas: las completas se crean en el backend; las incompletas quedan como
 * borrador en el tablero hasta que se completen (así funciona la grilla editable).
 */
export function apiAgregarFilas(parciales: Partial<Fila>[]): { ids: string[]; promesa: Promise<{ ok: boolean; mensaje: string; ids: string[] }> } {
  const nuevas = parciales.map((p) => nuevaFila({ ...p, backend: undefined }))
  for (const f of nuevas) borradoresFilas.set(f.id, f)
  recomponer()
  const promesa = (async () => {
    const aGuardar = nuevas.filter(completa)
    if (!aGuardar.length) return { ok: true, mensaje: 'Completa los datos de la fila para guardarla en el backend.', ids: nuevas.map((f) => f.id) }
    const res = await Promise.all(aGuardar.map((f) => guardarBorrador(f.id, false)))
    const ids = res.map((r) => r.id).filter((x): x is string => !!x)
    const errores = res.filter((r) => !r.ok).map((r) => r.mensaje)
    if (errores.length) return { ok: false, mensaje: errores.join(' '), ids }
    return { ok: true, mensaje: ids.length === 1 ? res[0].mensaje : `${ids.length} cirugías guardadas en el backend.`, ids }
  })()
  return { ids: nuevas.map((f) => f.id), promesa }
}

export async function apiEditarFilas(cambios: { id: string; patch: Partial<Fila> }[]): Promise<Respuesta> {
  const errores: string[] = []
  const tareas: Promise<void>[] = []
  let sinEquivalente = false
  for (const { id, patch } of cambios) {
    const borrador = borradoresFilas.get(id)
    if (borrador) {
      const next = { ...borrador, ...patch, actualizado: new Date().toISOString() }
      borradoresFilas.set(id, next)
      if (completa(next))
        tareas.push(
          guardarBorrador(id, true).then((r) => {
            if (!r.ok) errores.push(r.mensaje)
          }),
        )
      continue
    }
    const f = fila(id)
    if (!f?.backend) continue
    const body = filaAUpdateSlot(f, patch)
    if (!body.ok) {
      errores.push(`${f.paciente || 'Fila'}: ${body.error}`)
      continue
    }
    if (!body.valor) {
      sinEquivalente = true
      continue
    }
    const cuerpo = body.valor
    parchesFilas.set(id, { ...parchesFilas.get(id), ...patch })
    tareas.push(
      unaVez(`update-slot:${id}:${cuerpo.expected_version}:${JSON.stringify(cuerpo)}`, (key) =>
        conManejo(async () => {
          await cliente().updateSlot(id, cuerpo, key)
          return ''
        }),
      ).then((r) => {
        parchesFilas.delete(id)
        if (!r.ok) errores.push(`${f.paciente || 'Fila'}: ${r.mensaje}`)
      }),
    )
  }
  recomponer()
  await Promise.all(tareas)
  await sincronizar()
  recomponer()
  if (errores.length) return { ok: false, mensaje: errores.join(' ') }
  if (sinEquivalente) return { ok: true, mensaje: 'La comuna no se guarda en el backend.' }
  return { ok: true, mensaje: 'Cambios guardados en el backend.' }
}

export async function apiEliminarFilas(ids: string[]): Promise<Respuesta> {
  const errores: string[] = []
  const tareas: Promise<void>[] = []
  for (const id of ids) {
    if (borradoresFilas.delete(id)) continue
    const f = fila(id)
    const meta = f?.backend
    if (!f || !meta) continue
    if (!meta.allowedActions.includes('delete')) {
      errores.push(`El backend no permite eliminar el cupo de ${f.paciente || 'esta cirugía'} en su estado actual.`)
      continue
    }
    filasOcultas.add(id)
    tareas.push(
      unaVez(`delete-slot:${id}:${meta.slotVersion}`, (key) =>
        conManejo(async () => {
          await cliente().deleteSlot(id, { expected_version: meta.slotVersion }, key)
          return ''
        }),
      ).then((r) => {
        filasOcultas.delete(id)
        if (!r.ok) errores.push(`${f.paciente || 'Fila'}: ${r.mensaje}`)
      }),
    )
  }
  recomponer()
  await Promise.all(tareas)
  await sincronizar()
  recomponer()
  return errores.length ? { ok: false, mensaje: errores.join(' ') } : { ok: true, mensaje: ids.length === 1 ? 'Fila eliminada en el backend.' : `${ids.length} filas eliminadas en el backend.` }
}

export function apiCerrarCupo(filaId: string, estado: 'realizada' | 'suspendida' | 'programada'): Promise<Respuesta> {
  const f = fila(filaId)
  if (!f) return listo({ ok: false, mensaje: 'La fila ya no existe.' })
  const meta = f.backend
  if (!meta) return listo(noGuardada(f))
  if (f.estadoCirugia === estado) return listo({ ok: true, mensaje: 'Sin cambios.' })
  if (estado === 'programada') return listo({ ok: false, mensaje: 'El backend no permite reabrir una cirugía ya cerrada como realizada o suspendida.' })
  if (!meta.allowedActions.includes('close')) return listo({ ok: false, mensaje: `El backend no permite cerrar la cirugía de ${f.paciente} en su estado actual.` })
  const outcome = estado === 'realizada' ? 'completed' : 'suspended'
  return unaVez(`close-slot:${f.id}:${outcome}`, (key) =>
    conManejo(async () => {
      await cliente().closeSlot(f.id, { expected_version: meta.slotVersion, outcome, reason: null }, key)
      await sincronizar()
      return `Cirugía de ${f.paciente} marcada como ${estado}.`
    }),
  )
}

async function tablaParaFecha(fecha: string): Promise<SurgicalTable | null> {
  return tablaDe(fecha) ?? (await cliente().listTables({ date: fecha, limit: 5 })).items?.find((t) => t.service_date === fecha) ?? null
}

export function apiCerrarJornada(fecha: string, resumen: string): Promise<Respuesta> {
  return unaVez(`close-table:${fecha}`, (key) =>
    conManejo(async () => {
      const t = await tablaParaFecha(fecha)
      if (!t) throw new Error(`No hay una tabla del ${fechaLarga(fecha).toLowerCase()} en el backend.`)
      await cliente().closeTable(t.id, { expected_version: t.version, reason: resumen || null }, key)
      await sincronizar()
      return `Jornada del ${fechaLarga(fecha).toLowerCase()} cerrada en el backend.`
    }),
  )
}

export function apiRevisarTabla(fecha: string): Promise<Respuesta> {
  return unaVez(`review-table:${fecha}`, (key) =>
    conManejo(async () => {
      const t = await tablaParaFecha(fecha)
      if (!t) throw new Error(`No hay una tabla del ${fechaLarga(fecha).toLowerCase()} en el backend.`)
      await cliente().reviewTable(t.id, { expected_version: t.version, notes: null }, key)
      await sincronizar()
      return `Tabla del ${fechaLarga(fecha).toLowerCase()} revisada en el backend.`
    }),
  )
}

/** Reglas de llamadas: se guardan en la política de reintentos de la tabla del día visible. */
export function apiActualizarConfig(patch: Partial<Config>): Promise<Respuesta> {
  const claves: (keyof Config)[] = ['intervaloMin', 'maxIntentos', 'corte', 'plazoCitacionMin']
  if (!claves.some((k) => k in patch)) return listo({ ok: true, mensaje: '' })
  const fecha = fechaActiva || fechaInicial()
  const config = { ...getState().config, ...patch }
  return unaVez(`config:${fecha}:${JSON.stringify(config)}`, (key) =>
    conManejo(async () => {
      const t = await tablaParaFecha(fecha)
      if (!t) throw new Error(`No hay una tabla del ${fechaLarga(fecha).toLowerCase()} en el backend para guardar estas reglas.`)
      await cliente().updateTable(t.id, { expected_version: t.version, retry_policy: politicaDesdeConfig(fecha, config, t.retry_policy) }, key)
      await sincronizar()
      return 'Reglas de llamadas guardadas en el backend.'
    }),
  )
}

// ---------- Importación CSV (dos fases: preview y commit) ----------

function archivoCsv(contenido: string, nombre: string): File {
  const base = nombre.replace(/\.[^.]+$/, '') || 'importacion'
  return new File([contenido], `${base}.csv`, { type: 'text/csv' })
}

function resumenErrores(rows: { row_number: number; issues: { message: string }[] }[], total: number): string {
  const primeros = rows
    .filter((r) => r.issues?.length)
    .slice(0, 2)
    .map((r) => `fila ${r.row_number}: ${r.issues[0].message}`)
  return `El backend encontró ${total} ${total === 1 ? 'fila con error' : 'filas con error'} y no importó nada${primeros.length ? ` (${primeros.join('; ')})` : ''}.`
}

export function apiImportarFilas(filas: Fila[], archivo: string): Promise<Respuesta> {
  const csv = filasACsvTabla(filas, camas())
  return unaVez(`import-table:${csv}`, (key) =>
    conManejo(async () => {
      const c = cliente()
      const prev = await c.previewTableImport(archivoCsv(csv, archivo))
      if (prev.error_rows > 0) throw new Error(resumenErrores(prev.rows ?? [], prev.error_rows))
      const fechas = [...(prev.service_dates ?? [])].sort()
      const versiones: Record<string, number> = {}
      if (fechas.length) {
        const ts = await c.listTables({ start_date: fechas[0], limit: LIMITE })
        for (const t of ts.items ?? []) if (fechas.includes(t.service_date)) versiones[t.service_date] = t.version
      }
      const res = await c.commitTableImport({ preview_id: prev.preview_id, table_id: null, mode: 'daily', expected_versions_by_date: versiones }, key)
      await sincronizar()
      const n = res.imported_rows ?? 0
      const dup = res.skipped_duplicate_rows ?? 0
      return `Backend: ${n} ${n === 1 ? 'cirugía importada' : 'cirugías importadas'} desde ${archivo}${dup ? `; ${dup} ya estaban y no se duplicaron` : ''}.`
    }),
  )
}

export function apiImportarCandidatos(cands: Candidato[], archivo: string): Promise<Respuesta> {
  const csv = candidatosACsv(cands)
  return unaVez(`import-candidates:${csv}`, (key) =>
    conManejo(async () => {
      const c = cliente()
      const prev = await c.previewCandidatesImport(archivoCsv(csv, archivo))
      if (prev.error_rows > 0) throw new Error(resumenErrores(prev.rows ?? [], prev.error_rows))
      const res = await c.commitCandidatesImport({ preview_id: prev.preview_id }, key)
      await sincronizar()
      const n = res.imported_candidates ?? 0
      const dup = res.skipped_duplicate_candidates ?? 0
      return `Backend: ${n} ${n === 1 ? 'preparado importado' : 'preparados importados'} desde ${archivo}${dup ? `; ${dup} ya estaban` : ''}.`
    }),
  )
}

// ---------- Preparados ----------

function candidatoCompleto(c: Candidato): boolean {
  return candidatoACreate(c).ok
}

async function guardarCandidatoBorrador(id: string): Promise<Respuesta> {
  const b = borradoresCandidatos.get(id)
  if (!b) return { ok: false, mensaje: 'El preparado ya no existe.' }
  const body = candidatoACreate(b)
  if (!body.ok) return { ok: false, mensaje: body.error }
  return unaVez(`create-candidate:${id}`, (key) =>
    conManejo(async () => {
      await cliente().createCandidate(body.valor, key)
      borradoresCandidatos.delete(id)
      await sincronizar()
      return `${b.nombre} guardado en el backend.`
    }),
  )
}

export function apiAgregarCandidatos(parciales: Partial<Candidato>[]): { ids: string[]; promesa: Promise<Respuesta> } {
  const nuevos = parciales.map((p) => nuevoCandidato({ ...p, backend: undefined }))
  for (const c of nuevos) borradoresCandidatos.set(c.id, c)
  recomponer()
  const promesa = (async () => {
    const res = await Promise.all(nuevos.filter(candidatoCompleto).map((c) => guardarCandidatoBorrador(c.id)))
    recomponer()
    const errores = res.filter((r) => !r.ok).map((r) => r.mensaje)
    return errores.length ? { ok: false, mensaje: errores.join(' ') } : { ok: true, mensaje: '' }
  })()
  return { ids: nuevos.map((c) => c.id), promesa }
}

export async function apiEditarCandidatos(cambios: { id: string; patch: Partial<Candidato> }[]): Promise<Respuesta> {
  const errores: string[] = []
  const tareas: Promise<void>[] = []
  for (const { id, patch } of cambios) {
    const borrador = borradoresCandidatos.get(id)
    if (borrador) {
      const next = { ...borrador, ...patch }
      borradoresCandidatos.set(id, next)
      if (candidatoCompleto(next))
        tareas.push(
          guardarCandidatoBorrador(id).then((r) => {
            if (!r.ok) errores.push(r.mensaje)
          }),
        )
      continue
    }
    const c = getState().candidatos.find((x) => x.id === id)
    if (!c?.backend) continue
    const body = candidatoAUpdate(c, patch)
    if (!body.ok) {
      errores.push(`${c.nombre}: ${body.error}`)
      continue
    }
    if (!body.valor) continue
    const cuerpo = body.valor
    parchesCandidatos.set(id, { ...parchesCandidatos.get(id), ...patch })
    tareas.push(
      unaVez(`update-candidate:${id}:${JSON.stringify(cuerpo)}`, (key) =>
        conManejo(async () => {
          await cliente().updateCandidate(id, cuerpo, key)
          return ''
        }),
      ).then((r) => {
        parchesCandidatos.delete(id)
        if (!r.ok) errores.push(`${c.nombre}: ${r.mensaje}`)
      }),
    )
  }
  recomponer()
  await Promise.all(tareas)
  await sincronizar()
  recomponer()
  return errores.length ? { ok: false, mensaje: errores.join(' ') } : { ok: true, mensaje: 'Preparados actualizados en el backend.' }
}

export function apiEliminarCandidatos(ids: string[]): Promise<Respuesta> {
  let enBackend = 0
  for (const id of ids) {
    if (borradoresCandidatos.delete(id)) continue
    if (getState().candidatos.some((c) => c.id === id && c.backend)) enBackend++
  }
  recomponer()
  return listo(
    enBackend
      ? { ok: false, mensaje: `El backend no tiene una ruta para eliminar preparados: ${enBackend === 1 ? 'el preparado sigue' : `${enBackend} preparados siguen`} en la lista.` }
      : { ok: true, mensaje: '' },
  )
}

// ---------- Laboratorio: flujos reales contra el backend ----------
//
// Cada flujo usa solo rutas del contrato: tabla del día (con ventana vigente),
// cupo (POST /tables/{id}/slots o PATCH /slots/{id}), preparado (POST/PATCH
// /candidates), llamada (POST /slots/{id}/contact), resolución de alerta
// (POST /alerts/{id}/resolve con 'mark_at_risk'), sondeo (POST /slots/{id}/probes)
// y aprobación (POST /slots/{id}/approve-replacement). El backend registra cada
// intento antes de llamar y es quien marca, transcribe (ElevenLabs) y extrae (Mistral).

export interface LabPersona {
  nombre: string
  /** +569XXXXXXXX */
  telefonoE164: string
  /** YYYY-MM-DD */
  nacimiento: string
  /** FICT-###### */
  codigo: string
}

export interface LabCupo {
  /** YYYY-MM-DD */
  fecha: string
  /** HH:MM */
  hora: string
  pabellon: string
  bloque: string
  /** Código del contrato, por ejemplo general_surgery. */
  especialidad: string
  duracion: number
  procedimiento: string
  indicaciones: string
  paciente: LabPersona
}

export interface LabCandidato {
  persona: LabPersona
  especialidad: string
  bloques: string[]
  duracion: number
  prioridad: number
  /** Días de vigencia de la preparación desde hoy. */
  vigenciaDias: number
}

export interface LabInicio {
  ok: boolean
  mensaje: string
  slotId: string | null
  attemptId: string | null
  candidateId: string | null
  fecha: string
  /** Hora real del cupo (puede moverse si la pedida ya estaba ocupada). */
  hora: string
  avisos: string[]
}

export interface LabSnapshot {
  slot: SurgicalSlotDetail
  intentos: ContactAttempt[]
  alertas: Alert[]
  ofertas: SlotOffersResponse | null
  /** Elegibilidad calculada por el backend mientras el cupo está en riesgo. */
  elegibilidad: SlotCandidatesResponse | null
  candidato: Candidate | null
  at: string
}

interface CupoListo {
  slotId: string
  slotVersion: number
  hora: string
  avisos: string[]
}

const dos = (n: number) => String(n).padStart(2, '0')
const minutosDe = (h: string) => {
  const [a, b] = h.split(':').map(Number)
  return (a || 0) * 60 + (b || 0)
}
const hhmm = (m: number) => `${dos(Math.floor(m / 60))}:${dos(m % 60)}`

/** Primer inicio libre en el pabellón desde `desde`, sin solapar (el backend rechaza solapes aunque el cupo esté cerrado). */
function horaLibre(enSala: DashboardSlotItem[], desde: string, duracion: number): string | null {
  const ocupados = enSala.map((s) => {
    const ini = minutosDe(s.start_time)
    const finTexto = horaDeIsoLocal(s.scheduled_end_at)
    let fin = finTexto ? minutosDe(finTexto) : ini + 60
    if (fechaDeIso(s.scheduled_end_at) > s.service_date || fin <= ini) fin = 24 * 60
    return [ini, fin] as const
  })
  let ini = minutosDe(desde)
  for (let vuelta = 0; vuelta < 100; vuelta++) {
    const fin = ini + duracion
    if (fin > 23 * 60 + 59) return null
    const choques = ocupados.filter(([a, b]) => a < fin && b > ini)
    if (!choques.length) return hhmm(ini)
    ini = Math.max(...choques.map(([, b]) => b))
  }
  return null
}

function pacienteLab(p: LabPersona): PatientInput {
  return { full_name: p.nombre.trim(), phone_e164: p.telefonoE164, birth_date: p.nacimiento, identity_code: p.codigo, authorized_representative: null }
}

function primerNombre(nombre: string): string {
  return nombre.trim().split(/\s+/)[0] || nombre
}

function mensajeLab(e: unknown): string {
  if (e instanceof ApiError && e.esTelefonoSintetico)
    return 'El backend está en modo real y ese número pertenece al rango sintético +56 9 0000 0xxx: no lo marca. Usa un móvil chileno autorizado por la persona que contestará.'
  if (e instanceof ApiError && e.code === 'TIMEOUT')
    return 'El backend tardó en confirmar el despacho de la llamada. Revisa el seguimiento antes de volver a intentarlo: la llamada pudo haber salido.'
  return mensajeError(e)
}

/** El tablero pasa al día y cupo del laboratorio, para verlo en el escenario en vivo. */
function seguirEnTablero(fecha: string, slotId: string) {
  fechaActiva = fecha
  foco = slotId
}

/**
 * Crea o reutiliza el cupo del laboratorio en la tabla del día. Se reutiliza solo si
 * es de la misma persona y todavía no tiene llamadas (o tiene una en curso); si la hora
 * ya la ocupa una prueba anterior u otro cupo, se crea en el siguiente horario libre
 * del mismo pabellón para que la prueba parta limpia.
 */
async function prepararCupoLab(cupo: LabCupo): Promise<CupoListo> {
  const c = cliente()
  const dia = fechaLarga(cupo.fecha).toLowerCase()
  const tabla = await asegurarTablaParaFecha(cupo.fecha, { asegurarVentana: true })
  if (tabla.status === 'closed') throw new Error(`La jornada del ${dia} está cerrada en el backend: elige otra fecha de servicio.`)
  const avisos: string[] = []
  const dash = await c.getDailyDashboard(cupo.fecha)
  const enSala = (dash.slots ?? []).filter((s) => s.operating_room === cupo.pabellon)
  const requisitos: SlotRequirements = { requires_bed: false, bed_type: null, bed_available: true, required_supplies: [], supplies_available: true }
  const datos = {
    operating_room: cupo.pabellon,
    block_code: cupo.bloque,
    duration_minutes: cupo.duracion,
    specialty: cupo.especialidad,
    procedure_name: cupo.procedimiento,
    preop_instructions: cupo.indicaciones.trim(),
    patient: pacienteLab(cupo.paciente),
    requirements: requisitos,
  }

  const mismo = enSala.find((s) => s.start_time === cupo.hora && s.patient_phone_e164 === cupo.paciente.telefonoE164 && s.status === 'scheduled')
  if (mismo && mismo.case_status === 'contact_in_progress') {
    avisos.push(`Ya había una llamada en curso para el cupo de las ${cupo.hora}: se sigue esa misma, sin marcar de nuevo.`)
    return { slotId: mismo.id, slotVersion: mismo.version, hora: mismo.start_time, avisos }
  }
  if (mismo && (mismo.case_status === 'pending_contact' || mismo.case_status === null) && (mismo.allowed_actions ?? []).includes('edit')) {
    const s = await c.updateSlot(mismo.id, { expected_version: mismo.version, start_time: cupo.hora, ...datos })
    avisos.push(`Se reutilizó el cupo de las ${cupo.hora} en ${cupo.pabellon}, que aún no tenía llamadas.`)
    return { slotId: s.id, slotVersion: s.version, hora: s.start_time, avisos }
  }

  const hora = horaLibre(enSala, cupo.hora, cupo.duracion)
  if (!hora) throw new Error(`No queda un horario libre de ${cupo.duracion} min en ${cupo.pabellon} el ${dia} desde las ${cupo.hora}. Elige otra fecha de servicio u otra hora.`)
  if (hora !== cupo.hora)
    avisos.push(`Las ${cupo.hora} en ${cupo.pabellon} ya están ocupadas (una prueba anterior u otro cupo; el backend no permite solapar). El cupo nuevo quedó a las ${hora}.`)
  const s = await c.createSlot(tabla.id, { external_row_id: null, service_date: tabla.service_date, start_time: hora, ...datos })
  return { slotId: s.id, slotVersion: s.version, hora: s.start_time, avisos }
}

async function todosLosCandidatos(c: ApiClient): Promise<Candidate[]> {
  const out: Candidate[] = []
  for (let offset = 0; offset < 5000; offset += LIMITE) {
    const r = await c.listCandidates({ limit: LIMITE, offset })
    const items = r.items ?? []
    out.push(...items)
    if (!items.length || out.length >= (r.total ?? 0)) break
  }
  return out
}

/**
 * Deja al preparado del laboratorio disponible, compatible y primero de la lista
 * para el cupo. El backend no permite devolver a 'available' un preparado que ya
 * quedó asignado o comprometido, así que en ese caso se registra uno nuevo con los
 * mismos datos sintéticos. Sus registros anteriores aún disponibles pasan a reserva
 * (el sondeo automático no llama reservas) para que no reciba dos llamadas.
 */
async function asegurarCandidatoLab(cand: LabCandidato, cupo: { fecha: string; hora: string; duracion: number; especialidad: string; bloque: string }): Promise<{ id: string; avisos: string[] }> {
  const c = cliente()
  const avisos: string[] = []
  const p = cand.persona
  const nombre = primerNombre(p.nombre)
  const todos = await todosLosCandidatos(c)
  const esPersona = (x: Candidate) => x.patient?.phone_e164 === p.telefonoE164
  const mismosDatos = (x: Candidate) => x.patient?.full_name === p.nombre.trim() && x.patient?.birth_date === p.nacimiento && x.patient?.identity_code === p.codigo
  // La preparación debe seguir vigente después del inicio del cupo.
  const desdeHoy = diasDesdeHoyChile(cand.vigenciaDias)
  const trasCupo = addDays(cupo.fecha, 1)
  const vigencia = desdeHoy > trasCupo ? desdeHoy : trasCupo
  const ajustes = {
    specialty: cand.especialidad,
    compatible_blocks: [...new Set([cupo.bloque, ...cand.bloques])],
    estimated_duration_minutes: cand.duracion,
    preparation_valid_until: isoChile(vigencia, '23:59'),
    // Margen 0: nunca se descarta por aviso insuficiente, aunque la prueba sea a última hora.
    required_notice_margin_minutes: 0,
    requires_bed: false,
    required_supplies: [] as string[],
    priority: Math.max(1, Math.round(cand.prioridad)),
    is_reserve: false,
  }

  const libre = todos
    .filter((x) => esPersona(x) && mismosDatos(x) && x.status === 'available' && !x.active_commitment_slot_id)
    .sort((a, b) => b.list_order - a.list_order)[0]
  let elegido: Candidate
  if (libre) {
    const body: UpdateCandidateRequest = { expected_version: libre.version, ...ajustes }
    elegido = await c.updateCandidate(libre.id, body)
    avisos.push(`${nombre} ya estaba registrado y disponible: se actualizó su preparación (prioridad ${ajustes.priority}, bloque ${cupo.bloque}, aviso mínimo 0 min).`)
  } else {
    const previo = todos.find(esPersona)
    elegido = await c.createCandidate({
      external_candidate_id: `LAB-${primerNombre(p.nombre).toUpperCase().replace(/[^A-Z0-9]/g, '')}-${Date.now().toString(36).toUpperCase()}`,
      patient: pacienteLab(p),
      bed_type: null,
      ...ajustes,
    })
    avisos.push(
      !previo
        ? `${nombre} se registró como preparado disponible (prioridad ${ajustes.priority}, bloque ${cupo.bloque}).`
        : previo.status !== 'available'
          ? `${nombre} quedó en estado «${previo.status}» en una prueba anterior y el backend no permite devolverlo a disponible: se registró de nuevo como preparado disponible.`
          : `Había un registro de ${nombre} con otros datos de identidad: se registró uno nuevo con los datos del laboratorio.`,
    )
  }

  // Registros anteriores de la misma persona que siguen disponibles: a reserva, para no llamarla dos veces.
  for (const d of todos.filter((x) => esPersona(x) && x.id !== elegido.id && x.status === 'available' && !x.is_reserve)) {
    try {
      await c.updateCandidate(d.id, { expected_version: d.version, is_reserve: true, priority: 99 })
    } catch {
      /* si no se puede, el aviso de abajo lo deja visible */
      avisos.push(`Hay otro registro disponible de ${nombre}: podría recibir dos llamadas de sondeo.`)
    }
  }

  // Otros preparados que competirían por el cupo: quedan detrás de la prioridad del laboratorio.
  const inicio = tiempo(isoChile(cupo.fecha, cupo.hora))
  const compiten = todos.filter(
    (x) =>
      !esPersona(x) &&
      x.status === 'available' &&
      !x.is_reserve &&
      !x.active_commitment_slot_id &&
      x.specialty === cupo.especialidad &&
      (x.compatible_blocks ?? []).includes(cupo.bloque) &&
      x.estimated_duration_minutes <= cupo.duracion &&
      tiempo(x.preparation_valid_until) >= inicio &&
      inicio - Date.now() >= x.required_notice_margin_minutes * 60000,
  )
  for (const o of compiten.filter((x) => x.priority <= ajustes.priority)) {
    try {
      await c.updateCandidate(o.id, { expected_version: o.version, priority: ajustes.priority + 1 })
    } catch {
      /* el orden lo resuelve list_order; el aviso de abajo lo deja visible */
    }
  }
  if (compiten.length)
    avisos.push(
      `${compiten.length === 1 ? 'Otro preparado también es compatible' : `Otros ${compiten.length} preparados también son compatibles`} con ${cupo.bloque} y el sondeo automático del backend ${compiten.length === 1 ? 'lo llamará' : 'los llamará'} después de ${nombre}: ${compiten
        .map((x) => `${x.patient?.full_name ?? 'sin nombre'} (${telefonoLegible(x.patient?.phone_e164)})`)
        .join(', ')}.`,
    )
  return { id: elegido.id, avisos }
}

async function llamarCupoLab(cupo: LabCupo, preparar?: (listo: CupoListo) => Promise<{ id: string; avisos: string[] }>, nota = 'Laboratorio de pruebas.'): Promise<LabInicio> {
  let listo: CupoListo | null = null
  let candidateId: string | null = null
  const avisos: string[] = []
  try {
    listo = await prepararCupoLab(cupo)
    avisos.push(...listo.avisos)
    if (preparar) {
      const cand = await preparar(listo)
      candidateId = cand.id
      avisos.push(...cand.avisos)
    }
    // Intento antes que llamada: el backend registra el intento en SQLite y después marca.
    const r = await cliente().contactSlot(listo.slotId, { expected_version: listo.slotVersion, purpose: 'notice_and_confirmation', notes: nota })
    seguirEnTablero(cupo.fecha, listo.slotId)
    await tras202(r)
    return {
      ok: true,
      mensaje: `Llamando a ${primerNombre(cupo.paciente.nombre)} (${telefonoLegible(cupo.paciente.telefonoE164)}): cupo de las ${listo.hora} en ${cupo.pabellon}.`,
      slotId: listo.slotId,
      attemptId: r.attempt?.id ?? null,
      candidateId,
      fecha: cupo.fecha,
      hora: listo.hora,
      avisos,
    }
  } catch (e) {
    if (listo) seguirEnTablero(cupo.fecha, listo.slotId)
    void sincronizar()
    return { ok: false, mensaje: mensajeLab(e), slotId: listo?.slotId ?? null, attemptId: null, candidateId, fecha: cupo.fecha, hora: listo?.hora ?? cupo.hora, avisos }
  }
}

/** Flujo 1: tabla del día + cupo + llamada de aviso y confirmación. */
export function apiLabFlujo1(cupo: LabCupo): Promise<LabInicio> {
  return llamarCupoLab(cupo, undefined, 'Laboratorio · Flujo 1: confirmación exitosa.')
}

/** Flujo 2: tabla del día + cupo del original + preparado listo + llamada al original. */
export function apiLabFlujo2(cupo: LabCupo, candidato: LabCandidato): Promise<LabInicio> {
  return llamarCupoLab(
    cupo,
    (listo) => asegurarCandidatoLab(candidato, { fecha: cupo.fecha, hora: listo.hora, duracion: cupo.duracion, especialidad: cupo.especialidad, bloque: cupo.bloque }),
    'Laboratorio · Flujo 2: incidencia y reasignación.',
  )
}

/** Prepara la demo en vivo cargando cupo inicial y reemplazo sin disparar la llamada todavía. */
export async function apiPrepararDemoFlujo2(cupo: LabCupo, candidato: LabCandidato): Promise<LabInicio> {
  let listo: CupoListo | null = null
  let candidateId: string | null = null
  const avisos: string[] = []
  try {
    listo = await prepararCupoLab(cupo)
    avisos.push(...listo.avisos)
    const cand = await asegurarCandidatoLab(candidato, {
      fecha: cupo.fecha,
      hora: listo.hora,
      duracion: cupo.duracion,
      especialidad: cupo.especialidad,
      bloque: cupo.bloque,
    })
    candidateId = cand.id
    avisos.push(...cand.avisos)
    seguirEnTablero(cupo.fecha, listo.slotId)
    await sincronizar()
    return {
      ok: true,
      mensaje: 'Pacientes cargados. Listo para iniciar la demo.',
      slotId: listo.slotId,
      attemptId: null,
      candidateId,
      fecha: cupo.fecha,
      hora: listo.hora,
      avisos,
    }
  } catch (e) {
    if (listo) seguirEnTablero(cupo.fecha, listo.slotId)
    void sincronizar()
    return {
      ok: false,
      mensaje: mensajeLab(e),
      slotId: listo?.slotId ?? null,
      attemptId: null,
      candidateId,
      fecha: cupo.fecha,
      hora: listo?.hora ?? cupo.hora,
      avisos,
    }
  }
}

/** Estado completo del cupo del laboratorio, directo del backend (no depende del día visible en el tablero). */
export async function apiLabSnapshot(slotId: string, candidateId: string | null): Promise<LabSnapshot> {
  const c = cliente()
  const [slot, intentos, alertas, ofertasCupo, candidato] = await Promise.all([
    c.getSlot(slotId),
    c.listAttempts({ slot_id: slotId, limit: LIMITE }),
    c.listAlerts({ slot_id: slotId, limit: LIMITE }),
    c.listSlotOffers(slotId).catch(() => null),
    candidateId ? c.getCandidate(candidateId).catch(() => null) : Promise.resolve(null),
  ])
  const elegibilidad = slot.status === 'at_risk' ? await c.listSlotCandidates(slotId).catch(() => null) : null
  return {
    slot,
    intentos: (intentos.items ?? []).slice().sort((a, b) => tiempo(a.created_at) - tiempo(b.created_at)),
    alertas: (alertas.items ?? []).slice().sort((a, b) => tiempo(a.created_at) - tiempo(b.created_at)),
    ofertas: ofertasCupo,
    elegibilidad,
    candidato,
    at: new Date().toISOString(),
  }
}

/**
 * «Pasar a riesgo y sondear»: resuelve la alerta con la decisión 'suspender', que el
 * mapper envía como 'mark_at_risk'. El backend deja el cupo en 'at_risk' y ejecuta
 * auto_probe_on_at_risk sobre los preparados compatibles (el del laboratorio es el primero).
 */
export function apiLabPasarARiesgo(alertId: string, nota: string): Promise<Respuesta> {
  return apiResolverAlerta(alertId, 'suspender', nota)
}

/** Sondeo explícito a un preparado cuando el cupo ya está en riesgo y no hay sondeo abierto. */
export function apiLabSondear(slotId: string, candidateId: string, nombre: string): Promise<Respuesta> {
  return unaVez(`lab-probe:${slotId}:${candidateId}`, (key) =>
    conManejo(async () => {
      const c = cliente()
      const s = await c.getSlot(slotId)
      const r = await c.startSlotProbes(slotId, { expected_version: s.version, candidate_ids: [candidateId], notes: `Laboratorio · Flujo 2: sondeo de disponibilidad a ${nombre}.` }, key)
      await tras202(r)
      return `Sondeando la disponibilidad de ${nombre}.`
    }),
  )
}

/** Aprueba al preparado como reemplazo: el backend lo cita por teléfono de inmediato. */
export function apiLabAprobar(slotId: string, candidateId: string, nombre: string): Promise<Respuesta> {
  return unaVez(`lab-approve:${slotId}:${candidateId}`, (key) =>
    conManejo(async () => {
      const c = cliente()
      const s = await c.getSlot(slotId)
      const r = await c.approveReplacement(
        slotId,
        {
          expected_version: s.version,
          primary_candidate_id: candidateId,
          backup_candidate_ids: [],
          allow_reserve: false,
          reason: `Laboratorio · Flujo 2: coordinación aprueba a ${nombre} tras confirmar su disponibilidad.`,
        },
        key,
      )
      await tras202(r)
      return `Reemplazo aprobado. El backend está citando a ${nombre}.`
    }),
  )
}

const ESTADO_INTENTO_ACTIVO = new Set(['scheduled', 'dispatching', 'initiated', 'in_progress'])

/**
 * Cancela la demo activa y reinicia por completo el backend local:
 * detiene intentos pendientes/en curso, limpia todas las tablas SQLite via /demo/reset
 * y resetea las cachés del puente para dejar todo listo para una nueva demo.
 */
export function apiCancelarDemo(slotId?: string | null): Promise<Respuesta> {
  return unaVez(`cancel-demo:${slotId ?? 'all'}`, (key) =>
    conManejo(async () => {
      const c = cliente()
      const fecha = fechaActiva || fechaInicial()
      const dash = await c.getDailyDashboard(fecha)
      const objetivos = slotId
        ? [slotId]
        : (dash.slots ?? []).filter((s) => s.status !== 'completed' && s.status !== 'suspended').map((s) => s.id)

      let intentosCancelados = 0
      for (const sid of objetivos) {
        const atts = await c.listAttempts({ slot_id: sid, limit: LIMITE }).catch(() => ({ items: [] }))
        for (const a of atts.items ?? []) {
          if (ESTADO_INTENTO_ACTIVO.has(a.technical_status) || (a.allowed_actions ?? []).includes('cancel')) {
            try {
              await c.cancelAttempt(a.id, { reason: 'Demo cancelada por coordinación' })
              intentosCancelados++
            } catch {
              /* si terminó durante el clic, el reset completo igual limpia la BD */
            }
          }
        }
      }

      await c.resetDemo(key)
      limpiarCaches()
      foco = null
      await sincronizar()
      return intentosCancelados > 0
        ? `Demo cancelada (${intentosCancelados} llamada${intentosCancelados === 1 ? '' : 's'} detenida${intentosCancelados === 1 ? '' : 's'}) y tablero reiniciado desde cero.`
        : 'Demo cancelada y base de datos limpia. Lista para iniciar de nuevo.'
    }),
  )
}

export async function apiObtenerVelocidadVoz(): Promise<{
  ok: boolean
  speed: number
  min: number
  max: number
  available: boolean
  mensaje: string | null
}> {
  if (!modoApi()) {
    return {
      ok: false,
      speed: 1.08,
      min: 0.7,
      max: 1.2,
      available: false,
      mensaje: 'Conecta el backend local para ajustar la velocidad de voz.',
    }
  }
  try {
    const r = await cliente().getDemoVoiceSpeed()
    return {
      ok: true,
      speed: r.speed,
      min: r.min,
      max: r.max,
      available: r.available,
      mensaje: r.detail ?? null,
    }
  } catch (e) {
    return {
      ok: false,
      speed: 1.08,
      min: 0.7,
      max: 1.2,
      available: false,
      mensaje: mensajeError(e),
    }
  }
}

export async function apiGuardarVelocidadVoz(speed: number): Promise<{ ok: boolean; speed: number; mensaje: string }> {
  if (!modoApi()) {
    return { ok: false, speed, mensaje: 'Conecta el backend local para ajustar la velocidad de voz.' }
  }
  try {
    const r = await cliente().setDemoVoiceSpeed(speed)
    return { ok: true, speed: r.speed, mensaje: `Velocidad de voz ajustada a ${r.speed.toFixed(2)}×.` }
  } catch (e) {
    return { ok: false, speed, mensaje: mensajeError(e) }
  }
}
