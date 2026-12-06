import type { Alerta, Candidato, Config, Estado, Evento, Fila, Reemplazo, TipoEvento } from './types'
import { getState, setState } from './store'
import { nuevaFila, nuevoCandidato, uid } from './seed'
import { fechaCorta, fechaLarga, fromIso, minutos } from './format'

const ahora = () => new Date().toISOString()

export function evento(tipo: TipoEvento, actor: Evento['actor'], texto: string, filaId: string | null = null): Evento {
  return { id: uid(), at: ahora(), tipo, actor, filaId, texto }
}

const ETIQUETA: Partial<Record<keyof Fila, string>> = {
  fecha: 'Fecha',
  hora: 'Hora',
  pabellon: 'Pabellón',
  especialidad: 'Especialidad',
  duracion: 'Duración',
  paciente: 'Paciente',
  nacimiento: 'Nacimiento',
  comuna: 'Comuna',
  telefono: 'Teléfono',
  indicaciones: 'Indicaciones',
}

const CAMPOS_CITA: (keyof Fila)[] = ['fecha', 'hora', 'pabellon']

function mostrar(k: keyof Fila, v: unknown): string {
  if (v == null || v === '') return 'vacío'
  if (k === 'fecha') return fechaCorta(String(v))
  if (k === 'duracion') return `${v} min`
  return String(v)
}

// ---------- Tabla quirúrgica ----------

export function editarFilas(cambios: { id: string; patch: Partial<Fila> }[]) {
  if (!cambios.length) return
  setState(
    (s) => {
      const porId = new Map(cambios.map((c) => [c.id, c.patch]))
      const eventos: Evento[] = []
      const filas = s.filas.map((f) => {
        const patch = porId.get(f.id)
        if (!patch) return f
        const reales = (Object.keys(patch) as (keyof Fila)[]).filter((k) => patch[k] !== f[k])
        if (!reales.length) return f
        const next: Fila = { ...f, ...patch, actualizado: ahora() }
        // Si cambia cuándo o dónde, quien ya confirmó debe recibir un aviso.
        if (reales.some((k) => CAMPOS_CITA.includes(k)) && ['confirmada', 'reintento', 'llamando'].includes(f.estadoContacto)) {
          next.avisoCambio = 'pendiente'
        }
        if (reales.includes('telefono') && f.estadoContacto !== 'confirmada') next.intentos = 0
        const detalle = reales
          .filter((k) => ETIQUETA[k])
          .map((k) => `${ETIQUETA[k]}: ${mostrar(k, f[k])} → ${mostrar(k, patch[k])}`)
          .join(' · ')
        if (detalle) eventos.push(evento('cambio', 'Coordinación', `${f.paciente || 'Fila sin nombre'}. ${detalle}`, f.id))
        return next
      })
      return { ...s, filas, eventos: [...s.eventos, ...eventos] }
    },
    { undo: cambios.length === 1 ? 'Edición de celda' : `Edición de ${cambios.length} celdas` },
  )
}

export function agregarFilas(parciales: Partial<Fila>[], index?: number) {
  if (!parciales.length) return [] as string[]
  const nuevas = parciales.map((p) => nuevaFila(p))
  setState(
    (s) => {
      const filas = [...s.filas]
      if (index == null || index >= filas.length) filas.push(...nuevas)
      else filas.splice(Math.max(0, index), 0, ...nuevas)
      return {
        ...s,
        filas,
        eventos: [...s.eventos, evento('cambio', 'Coordinación', nuevas.length === 1 ? 'Agregó una cirugía a la tabla.' : `Agregó ${nuevas.length} cirugías a la tabla.`)],
      }
    },
    { undo: nuevas.length === 1 ? 'Agregar fila' : `Agregar ${nuevas.length} filas` },
  )
  return nuevas.map((n) => n.id)
}

export function eliminarFilas(ids: string[]) {
  if (!ids.length) return
  setState(
    (s) => {
      const set = new Set(ids)
      const quitadas = s.filas.filter((f) => set.has(f.id))
      return {
        ...s,
        filas: s.filas.filter((f) => !set.has(f.id)),
        eventos: [
          ...s.eventos,
          evento('cambio', 'Coordinación', quitadas.length === 1 ? `Eliminó la fila de ${quitadas[0].paciente || 'una cirugía sin nombre'}.` : `Eliminó ${quitadas.length} filas.`),
        ],
      }
    },
    { undo: ids.length === 1 ? 'Eliminar fila' : `Eliminar ${ids.length} filas` },
  )
}

export function claveFila(f: Pick<Fila, 'fecha' | 'hora' | 'pabellon' | 'telefono'>) {
  return [f.fecha, f.hora, f.pabellon, f.telefono.replace(/\D/g, '')].join('|')
}

export function importarFilas(parciales: Partial<Fila>[], archivo: string) {
  const s = getState()
  const existentes = new Set(s.filas.map(claveFila))
  const nuevas: Fila[] = []
  let omitidas = 0
  for (const p of parciales) {
    const f = nuevaFila({ ...p, origen: 'csv' })
    const k = claveFila(f)
    if (existentes.has(k)) {
      omitidas++
      continue
    }
    existentes.add(k)
    nuevas.push(f)
  }
  if (nuevas.length || omitidas) {
    setState(
      (st) => ({
        ...st,
        filas: [...st.filas, ...nuevas],
        eventos: [
          ...st.eventos,
          evento('importacion', 'Coordinación', `Importó ${nuevas.length} ${nuevas.length === 1 ? 'cirugía' : 'cirugías'} desde ${archivo}${omitidas ? `; ${omitidas} ya estaban en la tabla y no se duplicaron` : ''}.`),
        ],
      }),
      { undo: `Importar ${archivo}` },
    )
  }
  return { agregadas: nuevas.length, omitidas, ids: nuevas.map((n) => n.id) }
}

export function marcarRevisada(fecha: string, filas: number) {
  setState((s) => ({
    ...s,
    revisiones: [...s.revisiones.filter((r) => r.fecha !== fecha), { fecha, at: ahora(), filas }],
    eventos: [...s.eventos, evento('decision', 'Coordinación', `Guardó la versión revisada de la tabla del ${fechaLarga(fecha).toLowerCase()} (${filas} cirugías).`)],
  }))
}

// ---------- Preparados ----------

export function claveCandidato(c: Pick<Candidato, 'nombre' | 'telefono'>) {
  return `${c.nombre.trim().toLowerCase()}|${c.telefono.replace(/\D/g, '')}`
}

export function editarCandidatos(cambios: { id: string; patch: Partial<Candidato> }[]) {
  if (!cambios.length) return
  setState(
    (s) => {
      const porId = new Map(cambios.map((c) => [c.id, c.patch]))
      return { ...s, candidatos: s.candidatos.map((c) => (porId.has(c.id) ? { ...c, ...porId.get(c.id) } : c)) }
    },
    { undo: cambios.length === 1 ? 'Edición de celda' : `Edición de ${cambios.length} celdas` },
  )
}

export function agregarCandidatos(parciales: Partial<Candidato>[], index?: number) {
  const nuevos = parciales.map((p) => nuevoCandidato(p))
  setState(
    (s) => {
      const candidatos = [...s.candidatos]
      if (index == null || index >= candidatos.length) candidatos.push(...nuevos)
      else candidatos.splice(Math.max(0, index), 0, ...nuevos)
      return { ...s, candidatos }
    },
    { undo: nuevos.length === 1 ? 'Agregar preparado' : `Agregar ${nuevos.length} preparados` },
  )
  return nuevos.map((n) => n.id)
}

export function eliminarCandidatos(ids: string[]) {
  const set = new Set(ids)
  setState((s) => ({ ...s, candidatos: s.candidatos.filter((c) => !set.has(c.id)) }), {
    undo: ids.length === 1 ? 'Eliminar preparado' : `Eliminar ${ids.length} preparados`,
  })
}

export function importarCandidatos(parciales: Partial<Candidato>[], archivo: string) {
  const s = getState()
  const existentes = new Set(s.candidatos.map(claveCandidato))
  const nuevos: Candidato[] = []
  let omitidas = 0
  for (const p of parciales) {
    const c = nuevoCandidato(p)
    const k = claveCandidato(c)
    if (existentes.has(k)) {
      omitidas++
      continue
    }
    existentes.add(k)
    nuevos.push(c)
  }
  if (nuevos.length || omitidas) {
    setState(
      (st) => ({
        ...st,
        candidatos: [...st.candidatos, ...nuevos],
        eventos: [
          ...st.eventos,
          evento('importacion', 'Coordinación', `Importó ${nuevos.length} ${nuevos.length === 1 ? 'preparado' : 'preparados'} desde ${archivo}${omitidas ? `; ${omitidas} ya estaban en la lista` : ''}.`),
        ],
      }),
      { undo: `Importar ${archivo}` },
    )
  }
  return { agregadas: nuevos.length, omitidas }
}

// ---------- Alertas y decisiones ----------

export function nuevaAlerta(a: Omit<Alerta, 'id' | 'creada' | 'estado' | 'decision' | 'nota' | 'resuelta'>): Alerta {
  return { ...a, id: uid(), creada: ahora(), estado: 'abierta', decision: null, nota: '', resuelta: null }
}

export function resolverAlerta(id: string, decision: NonNullable<Alerta['decision']>, nota: string) {
  const s = getState()
  const a = s.alertas.find((x) => x.id === id)
  if (!a || a.estado === 'resuelta') return
  const fila = s.filas.find((f) => f.id === a.filaId)
  if (decision === 'suspender' && fila) {
    suspenderCirugia(fila.id, nota || a.motivo)
  }
  if (decision === 'mantener' && fila) {
    mantenerCirugia(fila.id, nota)
  }
  const texto: Record<string, string> = {
    mantener: 'Decidió mantener la cirugía',
    suspender: 'Decidió suspender la cirugía',
    devolucion: 'Registró una devolución de llamada',
    resuelta: 'Marcó la alerta como resuelta',
  }
  setState((st) => ({
    ...st,
    alertas: st.alertas.map((x) => (x.id === id ? { ...x, estado: 'resuelta', decision, nota, resuelta: ahora() } : x)),
    eventos: [...st.eventos, evento('decision', 'Coordinación', `${texto[decision]}${fila ? ` de ${fila.paciente}` : ''}.${nota ? ` Nota: ${nota}` : ''}`, a.filaId)],
  }))
}

export function suspenderCirugia(filaId: string, motivo: string) {
  setState((s) => {
    const f = s.filas.find((x) => x.id === filaId)
    if (!f || f.estadoCirugia === 'suspendida') return s
    const filas = s.filas.map((x) => (x.id === filaId ? { ...x, estadoCirugia: 'suspendida' as const, estadoCupo: 'en_riesgo' as const, actualizado: ahora() } : x))
    const intentos = s.intentos.map((i) => (i.filaId === filaId && i.estado === 'programado' ? { ...i, estado: 'cancelado' as const } : i))
    const reemplazos = abrirReemplazoEn(s, { ...f, estadoCupo: 'en_riesgo' }, 'suspension')
    return {
      ...s,
      filas,
      intentos,
      reemplazos,
      eventos: [...s.eventos, evento('decision', 'Coordinación', `Suspendió la cirugía de ${f.paciente} (${f.hora}, ${f.pabellon}). Motivo: ${motivo}. El cupo queda en riesgo.`, filaId)],
    }
  })
}

export function mantenerCirugia(filaId: string, nota = '') {
  setState((s) => {
    const f = s.filas.find((x) => x.id === filaId)
    if (!f) return s
    return {
      ...s,
      filas: s.filas.map((x) => (x.id === filaId && x.estadoContacto !== 'confirmada' ? { ...x, estadoContacto: 'confirmada' as const, actualizado: ahora() } : x)),
      eventos: [...s.eventos, evento('decision', 'Coordinación', `Mantiene la cirugía de ${f.paciente}.${nota ? ` ${nota}` : ''}`, filaId)],
    }
  })
}

export function marcarEnRiesgo(filaId: string) {
  setState((s) => {
    const f = s.filas.find((x) => x.id === filaId)
    if (!f || f.estadoCupo === 'en_riesgo') return s
    const causa = f.estadoContacto === 'posterga' ? 'posterga' : f.estadoContacto === 'no_confirmada' ? 'no_confirmada' : 'suspension'
    return {
      ...s,
      filas: s.filas.map((x) => (x.id === filaId ? { ...x, estadoCupo: 'en_riesgo' as const } : x)),
      reemplazos: abrirReemplazoEn(s, f, causa),
      eventos: [...s.eventos, evento('decision', 'Coordinación', `Marcó en riesgo el cupo de ${f.paciente} (${f.hora}, ${f.pabellon}).`, filaId)],
    }
  })
}

/** Abre (o reutiliza) el caso de reemplazo de un cupo. */
export function abrirReemplazoEn(s: Estado, f: Fila, causa: Reemplazo['causa']): Reemplazo[] {
  const abierto = s.reemplazos.find((r) => r.filaId === f.id && !['ratificado', 'cerrado_original'].includes(r.estado))
  if (abierto) return s.reemplazos
  const r: Reemplazo = {
    id: uid(),
    filaId: f.id,
    causa,
    abierto: ahora(),
    estado: 'buscando',
    respuestas: {},
    condiciones: {},
    aprobado: null,
    suplentes: [],
    ofertaActual: null,
    ofertasCerradas: [],
    citacionVence: null,
    original: { paciente: f.paciente, telefono: f.telefono, nacimiento: f.nacimiento, comuna: f.comuna },
    cerrado: null,
  }
  return [...s.reemplazos, r]
}

export interface Descarte {
  candidato: Candidato
  motivo: string
}

export interface Elegibilidad {
  elegibles: Candidato[]
  reserva: Candidato[]
  descartados: Descarte[]
}

/** Reglas de elegibilidad del escenario (el backend aplica las definitivas). */
export function elegibilidad(f: Fila, s: Estado, ahoraMs = Date.now()): Elegibilidad {
  const elegibles: Candidato[] = []
  const reserva: Candidato[] = []
  const descartados: Descarte[] = []
  const inicioCupo = f.fecha && f.hora ? fromIso(f.fecha).getTime() + minutos(f.hora) * 60000 : 0
  const horasHasta = (inicioCupo - ahoraMs) / 3600000
  const lista = s.candidatos.map((c, i) => ({ c, i })).sort((a, b) => a.c.prioridad - b.c.prioridad || a.i - b.i)
  for (const { c } of lista) {
    let motivo: string | null = null
    if (c.especialidad !== f.especialidad) continue // otra especialidad: ni se lista
    if (!c.bloques.includes(f.pabellon)) motivo = `${f.pabellon} no está entre sus pabellones compatibles`
    else if (c.duracion != null && f.duracion != null && c.duracion > f.duracion) motivo = `Su cirugía dura ${c.duracion} min y el cupo tiene ${f.duracion} min`
    else if (c.preparacionHasta && c.preparacionHasta < f.fecha) motivo = `Preparación vencida el ${fechaCorta(c.preparacionHasta)}`
    else if (horasHasta < c.avisoMinimoHoras) motivo = `Necesita ${c.avisoMinimoHoras} h de aviso y faltan ${Math.max(0, Math.floor(horasHasta))} h`
    else if (c.requiereCama && !s.config.camasDisponibles) motivo = 'Requiere cama y el escenario no tiene cama disponible'
    else if (c.compromiso && c.compromiso !== f.id) motivo = 'Ya tiene otro cupo asignado'
    if (motivo) descartados.push({ candidato: c, motivo })
    else if (c.reserva) reserva.push(c)
    else elegibles.push(c)
  }
  return { elegibles, reserva, descartados }
}

export function actualizarConfig(patch: Partial<Config>) {
  setState((s) => ({ ...s, config: { ...s.config, ...patch } }))
}

export function marcarResultadoCirugia(filaId: string, estado: 'realizada' | 'suspendida' | 'programada') {
  setState((s) => {
    const f = s.filas.find((x) => x.id === filaId)
    if (!f) return s
    return {
      ...s,
      filas: s.filas.map((x) => (x.id === filaId ? { ...x, estadoCirugia: estado } : x)),
      eventos: [
        ...s.eventos,
        evento('cambio', 'Coordinación', `Marcó la cirugía de ${f.paciente} como ${estado === 'programada' ? 'pendiente' : estado}.`, filaId),
      ],
    }
  })
}

export function cerrarJornada(fecha: string, resumen: string) {
  setState((s) => ({
    ...s,
    jornadasCerradas: [...new Set([...s.jornadasCerradas, fecha])],
    eventos: [...s.eventos, evento('decision', 'Coordinación', `Cerró la jornada del ${fechaLarga(fecha).toLowerCase()}. ${resumen}`)],
  }))
}

export function reabrirJornada(fecha: string) {
  setState((s) => ({ ...s, jornadasCerradas: s.jornadasCerradas.filter((d) => d !== fecha) }))
}
