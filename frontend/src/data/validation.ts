import type { Candidato, Fila } from './types'
import { ESPECIALIDADES, PABELLONES, horaFin, minutos, parseFecha } from './format'
import { normalizarTelefonoE164 } from './apiMapper'
import { esRemoto } from './store'

export interface Problema {
  nivel: 'error' | 'aviso'
  mensaje: string
}

export type Problemas = Partial<Record<string, Problema>>

const TELEFONO_INVALIDO = 'Debe ser un móvil chileno: +56 9 y 8 dígitos, por ejemplo +56 9 1234 5678.'

/**
 * Acepta cualquier móvil chileno válido en E.164 (^\+569[0-9]{8}$), con o sin
 * espacios: '+56 9 1234 5678', '+56912345678' o '9 1234 5678'.
 */
export function telefonoValido(tel: string): boolean {
  return normalizarTelefonoE164(tel) !== null
}

// La misma validación sirve para la edición en la grilla y para la importación CSV.
// En modo backend, lo que viene del backend ya es válido para él (especialidades
// y pabellones propios) y la comuna no existe en el contrato; en cambio la fecha
// de nacimiento es obligatoria porque el backend la usa para comprobar identidad.
export function validarFila(f: Fila, todas: Fila[]): Problemas {
  const p: Problemas = {}
  const remoto = esRemoto()
  const delBackend = remoto && !!f.backend
  if (!f.fecha) p.fecha = { nivel: 'error', mensaje: 'Falta la fecha. Escribe por ejemplo 07-12-2026.' }
  if (!f.hora) p.hora = { nivel: 'error', mensaje: 'Falta la hora. Escribe por ejemplo 08:30.' }
  if (!f.pabellon) p.pabellon = { nivel: 'error', mensaje: 'Falta el pabellón.' }
  else if (!delBackend && !PABELLONES.includes(f.pabellon))
    p.pabellon = { nivel: 'error', mensaje: `“${f.pabellon}” no es un pabellón de la lista.` }
  if (!f.especialidad) p.especialidad = { nivel: 'error', mensaje: 'Falta la especialidad.' }
  else if (!delBackend && !ESPECIALIDADES.includes(f.especialidad))
    p.especialidad = { nivel: 'error', mensaje: `“${f.especialidad}” no es una especialidad de la lista.` }
  if (f.duracion == null) p.duracion = { nivel: 'error', mensaje: 'Falta la duración en minutos. Escribe por ejemplo 90.' }
  if (!f.paciente.trim()) p.paciente = { nivel: 'error', mensaje: 'Falta el nombre del paciente.' }
  if (!f.telefono) p.telefono = { nivel: 'error', mensaje: 'Falta el teléfono.' }
  else if (!telefonoValido(f.telefono)) p.telefono = { nivel: 'error', mensaje: TELEFONO_INVALIDO }
  if (!f.nacimiento)
    p.nacimiento = remoto
      ? { nivel: 'error', mensaje: 'Falta la fecha de nacimiento: el backend la exige para comprobar la identidad.' }
      : { nivel: 'aviso', mensaje: 'Falta la fecha de nacimiento: el agente la usa para comprobar la identidad.' }
  if (!remoto && !f.comuna.trim()) p.comuna = { nivel: 'aviso', mensaje: 'Falta la comuna: el agente la usa para comprobar la identidad.' }

  // Validación operativa: cruces en el mismo pabellón y filas repetidas.
  if (!p.hora && !p.fecha && !p.pabellon && f.duracion != null) {
    const ini = minutos(f.hora)
    const fin = ini + f.duracion
    for (const o of todas) {
      if (o.id === f.id || o.fecha !== f.fecha || o.pabellon !== f.pabellon || !o.hora || o.duracion == null) continue
      if (o.estadoCirugia === 'suspendida' || f.estadoCirugia === 'suspendida') continue
      if (o.hora === f.hora && o.paciente.trim() && o.paciente.trim() === f.paciente.trim()) {
        p.paciente = { nivel: 'error', mensaje: 'Fila repetida: ya existe la misma cirugía en este pabellón y hora.' }
        break
      }
      const oi = minutos(o.hora)
      const of = oi + o.duracion
      if (ini < of && oi < fin) {
        p.hora = {
          nivel: 'aviso',
          mensaje: `Se cruza con ${o.paciente || 'otra cirugía'} (${o.hora} a ${horaFin(o.hora, o.duracion)}) en ${o.pabellon}.`,
        }
        break
      }
    }
  }
  return p
}

export function problemasDeTabla(filas: Fila[]): Map<string, Problemas> {
  const m = new Map<string, Problemas>()
  for (const f of filas) m.set(f.id, validarFila(f, filas))
  return m
}

export function tieneErrores(p: Problemas | undefined): boolean {
  return !!p && Object.values(p).some((x) => x?.nivel === 'error')
}

export function validarCandidato(c: Candidato): Problemas {
  const p: Problemas = {}
  const remoto = esRemoto()
  const delBackend = remoto && !!c.backend
  if (!c.nombre.trim()) p.nombre = { nivel: 'error', mensaje: 'Falta el nombre.' }
  if (!c.telefono) p.telefono = { nivel: 'error', mensaje: 'Falta el teléfono.' }
  else if (!telefonoValido(c.telefono)) p.telefono = { nivel: 'error', mensaje: TELEFONO_INVALIDO }
  if (!c.especialidad) p.especialidad = { nivel: 'error', mensaje: 'Falta la especialidad.' }
  else if (!delBackend && !ESPECIALIDADES.includes(c.especialidad)) p.especialidad = { nivel: 'error', mensaje: `“${c.especialidad}” no es una especialidad de la lista.` }
  if (!c.bloques.length) p.bloques = { nivel: 'error', mensaje: 'Indica al menos un pabellón compatible.' }
  else if (!delBackend) {
    const malos = c.bloques.filter((b) => !PABELLONES.includes(b))
    if (malos.length) p.bloques = { nivel: 'error', mensaje: `No reconozco: ${malos.join(', ')}.` }
  }
  if (c.duracion == null) p.duracion = { nivel: 'error', mensaje: 'Falta la duración en minutos.' }
  if (!c.preparacionHasta || !parseFecha(c.preparacionHasta)) p.preparacionHasta = { nivel: 'error', mensaje: 'Falta la fecha de vigencia de la preparación.' }
  if (!c.nacimiento)
    p.nacimiento = remoto
      ? { nivel: 'error', mensaje: 'Falta la fecha de nacimiento: el backend la exige para comprobar la identidad.' }
      : { nivel: 'aviso', mensaje: 'Falta la fecha de nacimiento para comprobar identidad.' }
  if (!remoto && !c.comuna.trim()) p.comuna = { nivel: 'aviso', mensaje: 'Falta la comuna para comprobar identidad.' }
  return p
}
