import type { Candidato, Fila } from './types'
import { ESPECIALIDADES, PABELLONES, horaFin, minutos, parseFecha, parseTelefono } from './format'

export interface Problema {
  nivel: 'error' | 'aviso'
  mensaje: string
}

export type Problemas = Partial<Record<string, Problema>>

// La misma validación sirve para la edición en la grilla y para la importación CSV.
export function validarFila(f: Fila, todas: Fila[]): Problemas {
  const p: Problemas = {}
  if (!f.fecha) p.fecha = { nivel: 'error', mensaje: 'Falta la fecha. Escribe por ejemplo 07-12-2026.' }
  if (!f.hora) p.hora = { nivel: 'error', mensaje: 'Falta la hora. Escribe por ejemplo 08:30.' }
  if (!f.pabellon) p.pabellon = { nivel: 'error', mensaje: 'Falta el pabellón.' }
  else if (!PABELLONES.includes(f.pabellon))
    p.pabellon = { nivel: 'error', mensaje: `“${f.pabellon}” no es un pabellón de la lista.` }
  if (!f.especialidad) p.especialidad = { nivel: 'error', mensaje: 'Falta la especialidad.' }
  else if (!ESPECIALIDADES.includes(f.especialidad))
    p.especialidad = { nivel: 'error', mensaje: `“${f.especialidad}” no es una especialidad de la lista.` }
  if (f.duracion == null) p.duracion = { nivel: 'error', mensaje: 'Falta la duración en minutos. Escribe por ejemplo 90.' }
  if (!f.paciente.trim()) p.paciente = { nivel: 'error', mensaje: 'Falta el nombre del paciente.' }
  if (!f.telefono) p.telefono = { nivel: 'error', mensaje: 'Falta el teléfono de prueba.' }
  else if (!parseTelefono(f.telefono))
    p.telefono = { nivel: 'error', mensaje: 'El teléfono debe tener 9 dígitos y empezar con 9, por ejemplo +56 9 0000 0101.' }
  if (!f.nacimiento) p.nacimiento = { nivel: 'aviso', mensaje: 'Falta la fecha de nacimiento: el agente la usa para comprobar la identidad.' }
  if (!f.comuna.trim()) p.comuna = { nivel: 'aviso', mensaje: 'Falta la comuna: el agente la usa para comprobar la identidad.' }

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
  if (!c.nombre.trim()) p.nombre = { nivel: 'error', mensaje: 'Falta el nombre.' }
  if (!c.telefono) p.telefono = { nivel: 'error', mensaje: 'Falta el teléfono de prueba.' }
  else if (!parseTelefono(c.telefono)) p.telefono = { nivel: 'error', mensaje: 'El teléfono debe tener 9 dígitos y empezar con 9.' }
  if (!c.especialidad) p.especialidad = { nivel: 'error', mensaje: 'Falta la especialidad.' }
  else if (!ESPECIALIDADES.includes(c.especialidad)) p.especialidad = { nivel: 'error', mensaje: `“${c.especialidad}” no es una especialidad de la lista.` }
  if (!c.bloques.length) p.bloques = { nivel: 'error', mensaje: 'Indica al menos un pabellón compatible.' }
  else {
    const malos = c.bloques.filter((b) => !PABELLONES.includes(b))
    if (malos.length) p.bloques = { nivel: 'error', mensaje: `No reconozco: ${malos.join(', ')}.` }
  }
  if (c.duracion == null) p.duracion = { nivel: 'error', mensaje: 'Falta la duración en minutos.' }
  if (!c.preparacionHasta || !parseFecha(c.preparacionHasta)) p.preparacionHasta = { nivel: 'error', mensaje: 'Falta la fecha de vigencia de la preparación.' }
  if (!c.nacimiento) p.nacimiento = { nivel: 'aviso', mensaje: 'Falta la fecha de nacimiento para comprobar identidad.' }
  if (!c.comuna.trim()) p.comuna = { nivel: 'aviso', mensaje: 'Falta la comuna para comprobar identidad.' }
  return p
}
