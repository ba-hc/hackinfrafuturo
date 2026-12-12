import { useSyncExternalStore } from 'react'
import type { LabCandidato, LabCupo, LabPersona } from './backendBridge'
import { nextWorkday, today } from './format'
import { candidatoFlujo2, cupoFlujo2 } from './testCases'

export type IntensidadOrbe = 'calma' | 'normal' | 'alta'
export type TemaOrbe = 'amanecer' | 'durazno' | 'arcilla'

export interface DemoVisualConfig {
  intensidadOrbe: IntensidadOrbe
  temaOrbe: TemaOrbe
  mostrarSubtituloVivo: boolean
}

/** Configuración persistente del caso demo en vivo (Escenario 2) y del orbe 3D. */
export interface DemoConfig {
  cupo: LabCupo
  candidato: LabCandidato
  visual: DemoVisualConfig
}

const CLAVE = 'eloisa:demo-config:v1'
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/

const esObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown, def: string) => (typeof v === 'string' ? v : def)
const num = (v: unknown, def: number) => (typeof v === 'number' && Number.isFinite(v) ? v : def)
const bool = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def)

const INTENSIDADES = new Set<IntensidadOrbe>(['calma', 'normal', 'alta'])
const TEMAS = new Set<TemaOrbe>(['amanecer', 'durazno', 'arcilla'])

const VISUAL_DEF: DemoVisualConfig = {
  intensidadOrbe: 'normal',
  temaOrbe: 'amanecer',
  mostrarSubtituloVivo: true,
}

function inicial(): DemoConfig {
  return { cupo: cupoFlujo2(), candidato: candidatoFlujo2(), visual: { ...VISUAL_DEF } }
}

function leerPersona(v: unknown, def: LabPersona): LabPersona {
  if (!esObj(v)) return def
  return {
    nombre: str(v.nombre, def.nombre),
    telefonoE164: str(v.telefonoE164, def.telefonoE164),
    nacimiento: str(v.nacimiento, def.nacimiento),
    codigo: str(v.codigo, def.codigo),
  }
}

function leerVisual(v: unknown): DemoVisualConfig {
  if (!esObj(v)) return { ...VISUAL_DEF }
  const intensidad = typeof v.intensidadOrbe === 'string' && INTENSIDADES.has(v.intensidadOrbe as IntensidadOrbe) ? (v.intensidadOrbe as IntensidadOrbe) : VISUAL_DEF.intensidadOrbe
  const tema = typeof v.temaOrbe === 'string' && TEMAS.has(v.temaOrbe as TemaOrbe) ? (v.temaOrbe as TemaOrbe) : VISUAL_DEF.temaOrbe
  return {
    intensidadOrbe: intensidad,
    temaOrbe: tema,
    mostrarSubtituloVivo: bool(v.mostrarSubtituloVivo, VISUAL_DEF.mostrarSubtituloVivo),
  }
}

function alinearCompatibilidad(cupo: LabCupo, cand: LabCandidato, visual: DemoVisualConfig): DemoConfig {
  return {
    cupo,
    candidato: {
      ...cand,
      especialidad: cupo.especialidad,
      bloques: [cupo.bloque],
      duracion: cupo.duracion,
      prioridad: 1,
    },
    visual,
  }
}

function cargar(): DemoConfig {
  const def = inicial()
  try {
    const raw = localStorage.getItem(CLAVE)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    if (!esObj(parsed)) return def
    const cRaw = parsed.cupo
    const candRaw = parsed.candidato
    const fechaRaw = esObj(cRaw) ? str(cRaw.fecha, def.cupo.fecha) : def.cupo.fecha
    const cupo: LabCupo = esObj(cRaw)
      ? {
          fecha: RE_FECHA.test(fechaRaw) && fechaRaw >= today() ? fechaRaw : nextWorkday(),
          hora: str(cRaw.hora, def.cupo.hora),
          pabellon: str(cRaw.pabellon, def.cupo.pabellon),
          bloque: str(cRaw.bloque, def.cupo.bloque),
          especialidad: str(cRaw.especialidad, def.cupo.especialidad),
          duracion: num(cRaw.duracion, def.cupo.duracion),
          procedimiento: str(cRaw.procedimiento, def.cupo.procedimiento),
          indicaciones: str(cRaw.indicaciones, def.cupo.indicaciones),
          paciente: leerPersona(cRaw.paciente, def.cupo.paciente),
        }
      : def.cupo
    const cand: LabCandidato = esObj(candRaw)
      ? {
          persona: leerPersona(candRaw.persona, def.candidato.persona),
          especialidad: str(candRaw.especialidad, cupo.especialidad),
          bloques: Array.isArray(candRaw.bloques) && candRaw.bloques.every((b) => typeof b === 'string') && candRaw.bloques.length ? (candRaw.bloques as string[]) : [cupo.bloque],
          duracion: num(candRaw.duracion, cupo.duracion),
          prioridad: num(candRaw.prioridad, def.candidato.prioridad),
          vigenciaDias: num(candRaw.vigenciaDias, def.candidato.vigenciaDias),
        }
      : def.candidato
    const visual = leerVisual(parsed.visual)
    return alinearCompatibilidad(cupo, cand, visual)
  } catch {
    return def
  }
}

let actual: DemoConfig = cargar()
const oyentes = new Set<() => void>()

function persistir(next: DemoConfig): DemoConfig {
  actual = next
  try {
    localStorage.setItem(CLAVE, JSON.stringify(actual))
  } catch {
    /* almacenamiento deshabilitado: sigue en memoria */
  }
  oyentes.forEach((l) => l())
  return actual
}

export function getDemoConfig(): DemoConfig {
  return actual
}

export function suscribirDemoConfig(l: () => void): () => void {
  oyentes.add(l)
  return () => {
    oyentes.delete(l)
  }
}

export function useDemoConfig(): DemoConfig {
  return useSyncExternalStore(suscribirDemoConfig, getDemoConfig)
}

export function guardarDemoConfig(next: { cupo: LabCupo; candidato: LabCandidato; visual?: DemoVisualConfig }): DemoConfig {
  return persistir(alinearCompatibilidad(next.cupo, next.candidato, next.visual ?? actual.visual))
}

export function actualizarVisualDemo(patch: Partial<DemoVisualConfig>): DemoConfig {
  return persistir(alinearCompatibilidad(actual.cupo, actual.candidato, { ...actual.visual, ...patch }))
}

export function intercambiarParticipantesDemo(): DemoConfig {
  const paciente1 = { ...actual.candidato.persona }
  const reemplazo = { ...actual.cupo.paciente }
  return persistir(
    alinearCompatibilidad(
      { ...actual.cupo, paciente: paciente1 },
      { ...actual.candidato, persona: reemplazo },
      actual.visual,
    ),
  )
}

export function restablecerDemoConfig(): DemoConfig {
  return persistir(inicial())
}
