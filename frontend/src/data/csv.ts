import type { Candidato, Fila } from './types'
import { ESPECIALIDADES, PABELLONES, matchOpcion, normalizar, parseDuracion, parseFecha, parseHora, parseTelefono, fechaCorta } from './format'
import { nuevaFila, nuevoCandidato } from './seed'
import { validarCandidato, validarFila, type Problemas } from './validation'
import { claveCandidato, claveFila } from './actions'

// Lectura de CSV exportados desde Excel (coma o punto y coma, UTF-8 o Windows-1252).

export function decodificar(buf: ArrayBuffer): string {
  let text = new TextDecoder('utf-8').decode(buf)
  if (text.includes('�')) text = new TextDecoder('windows-1252').decode(buf)
  return text.replace(/^﻿/, '')
}

export function parseCSV(text: string): string[][] {
  const primera = text.split(/\r?\n/, 1)[0] ?? ''
  const sep = (primera.match(/;/g)?.length ?? 0) > (primera.match(/,/g)?.length ?? 0) ? ';' : primera.includes('\t') && !primera.includes(',') ? '\t' : ','
  return parseDelimitado(text, sep)
}

export function parseDelimitado(text: string, sep: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else q = false
      } else cell += ch
    } else if (ch === '"' && cell === '') q = true
    else if (ch === sep) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

/** Texto separado por tabulaciones, como lo copia Excel. */
export function parseTSV(text: string): string[][] {
  const t = text.replace(/\r\n?/g, '\n').replace(/\n$/, '')
  return parseDelimitado(t, '\t')
}

export function toTSV(rows: string[][]): string {
  return rows.map((r) => r.map((c) => (/[\t\n"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join('\t')).join('\n')
}

function toCSV(rows: string[][]): string {
  return '﻿' + rows.map((r) => r.map((c) => (/[;\n"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(';')).join('\r\n')
}

export function descargar(nombre: string, rows: string[][]) {
  const blob = new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ---------- Plantillas ----------

export const COLUMNAS_TABLA = ['fecha', 'hora', 'pabellon', 'especialidad', 'duracion_min', 'paciente', 'fecha_nacimiento', 'comuna', 'telefono_prueba', 'indicaciones']
export const COLUMNAS_PREPARADOS = ['nombre', 'fecha_nacimiento', 'comuna', 'telefono_prueba', 'especialidad', 'pabellones_compatibles', 'duracion_min', 'preparacion_vigente_hasta', 'aviso_minimo_horas', 'requiere_cama', 'insumos', 'prioridad', 'reserva']

export function plantillaTabla(): string[][] {
  return [
    COLUMNAS_TABLA,
    ['07-12-2026', '08:00', 'Pabellón 1', 'Cirugía general', '90', 'Nombre Apellido Apellido', '14-03-1968', 'Puente Alto', '+56 9 0000 0101', 'Ayuno desde las 22:00 del día anterior.'],
  ]
}

export function plantillaPreparados(): string[][] {
  return [
    COLUMNAS_PREPARADOS,
    ['Nombre Apellido Apellido', '07-07-1969', 'La Cisterna', '+56 9 0000 0214', 'Cirugía general', 'Pabellón 1, Pabellón 2', '60', '31-12-2026', '12', 'no', '', '1', 'no'],
  ]
}

const SINONIMOS: Record<string, string[]> = {
  fecha: ['fecha', 'dia', 'fecha_cirugia'],
  hora: ['hora', 'hora_inicio', 'inicio'],
  pabellon: ['pabellon', 'bloque', 'quirofano', 'sala'],
  especialidad: ['especialidad', 'servicio'],
  duracion_min: ['duracion_min', 'duracion', 'duracion_minutos', 'minutos', 'duracion_(min)'],
  paciente: ['paciente', 'nombre', 'nombre_paciente'],
  nombre: ['nombre', 'paciente', 'nombre_paciente', 'candidato'],
  fecha_nacimiento: ['fecha_nacimiento', 'nacimiento', 'fecha_de_nacimiento'],
  comuna: ['comuna'],
  telefono_prueba: ['telefono_prueba', 'telefono', 'fono', 'celular', 'telefono_de_prueba'],
  indicaciones: ['indicaciones', 'indicacion', 'observaciones', 'guion'],
  pabellones_compatibles: ['pabellones_compatibles', 'bloques_compatibles', 'pabellones', 'bloques'],
  preparacion_vigente_hasta: ['preparacion_vigente_hasta', 'vigencia', 'vigente_hasta', 'preparacion_hasta'],
  aviso_minimo_horas: ['aviso_minimo_horas', 'margen_requerido', 'aviso_minimo', 'margen_horas', 'margen'],
  requiere_cama: ['requiere_cama', 'cama'],
  insumos: ['insumos'],
  prioridad: ['prioridad'],
  reserva: ['reserva', 'condicion_de_reserva'],
}

function mapaEncabezados(header: string[], campos: string[]): { idx: Record<string, number>; faltan: string[] } {
  const norm = header.map((h) => normalizar(h).replace(/\s+/g, '_'))
  const idx: Record<string, number> = {}
  for (const campo of campos) {
    const opciones = SINONIMOS[campo] ?? [campo]
    const i = norm.findIndex((h) => opciones.includes(h))
    if (i >= 0) idx[campo] = i
  }
  return { idx, faltan: campos.filter((c) => idx[c] == null) }
}

export interface FilaImportada<T> {
  linea: number
  valor: T
  problemas: Problemas
  errores: string[]
  duplicada: boolean
}

export interface ResultadoImportacion<T> {
  filas: FilaImportada<T>[]
  faltanColumnas: string[]
  validas: number
  conError: number
  duplicadas: number
}

const si = (v: string) => ['si', 'sí', 's', 'x', '1', 'true', 'verdadero', 'yes'].includes(normalizar(v))

export function leerTabla(rows: string[][], existentes: Fila[]): ResultadoImportacion<Fila> {
  if (!rows.length) return { filas: [], faltanColumnas: COLUMNAS_TABLA, validas: 0, conError: 0, duplicadas: 0 }
  const { idx, faltan } = mapaEncabezados(rows[0], COLUMNAS_TABLA)
  const obligatorias = faltan.filter((c) => !['fecha_nacimiento', 'comuna', 'indicaciones'].includes(c))
  const claves = new Set(existentes.map(claveFila))
  const vistas = new Set<string>()
  const out: FilaImportada<Fila>[] = []
  const get = (r: string[], c: string) => (idx[c] != null ? (r[idx[c]] ?? '').trim() : '')
  rows.slice(1).forEach((r, i) => {
    const errores: string[] = []
    const rawFecha = get(r, 'fecha')
    const rawHora = get(r, 'hora')
    const rawDur = get(r, 'duracion_min')
    const rawTel = get(r, 'telefono_prueba')
    const rawPab = get(r, 'pabellon')
    const rawEsp = get(r, 'especialidad')
    const fecha = parseFecha(rawFecha)
    const hora = parseHora(rawHora)
    const duracion = parseDuracion(rawDur)
    const telefono = parseTelefono(rawTel)
    const pabellon = matchOpcion(rawPab, PABELLONES)
    const especialidad = matchOpcion(rawEsp, ESPECIALIDADES)
    // Campos que vienen escritos pero no se entienden: un solo mensaje claro, sin repetir "falta".
    const ilegibles = new Set<string>()
    if (rawFecha && !fecha) (ilegibles.add('fecha'), errores.push(`Fecha “${rawFecha}” no se entiende. Usa dd-mm-aaaa.`))
    if (rawHora && !hora) (ilegibles.add('hora'), errores.push(`Hora “${rawHora}” no se entiende. Usa HH:MM.`))
    if (rawDur && duracion == null) (ilegibles.add('duracion'), errores.push(`Duración “${rawDur}” no se entiende. Usa minutos, por ejemplo 90.`))
    const nacimiento = parseFecha(get(r, 'fecha_nacimiento'))
    const f = nuevaFila({
      fecha: fecha ?? '',
      hora: hora ?? '',
      pabellon: pabellon ?? rawPab,
      especialidad: especialidad ?? rawEsp,
      duracion,
      paciente: get(r, 'paciente'),
      nacimiento: nacimiento ? fechaCorta(nacimiento) : get(r, 'fecha_nacimiento'),
      comuna: get(r, 'comuna'),
      telefono: telefono ?? rawTel,
      indicaciones: get(r, 'indicaciones'),
      origen: 'csv',
    })
    const problemas = validarFila(f, existentes)
    for (const [campo, p] of Object.entries(problemas)) if (p?.nivel === 'error' && !ilegibles.has(campo) && !errores.includes(p.mensaje)) errores.push(p.mensaje)
    const k = claveFila(f)
    const duplicada = claves.has(k) || vistas.has(k)
    vistas.add(k)
    out.push({ linea: i + 2, valor: f, problemas, errores: obligatorias.length ? [`Faltan columnas: ${obligatorias.join(', ')}`] : errores, duplicada })
  })
  const conError = out.filter((x) => x.errores.length).length
  const duplicadas = out.filter((x) => !x.errores.length && x.duplicada).length
  return { filas: out, faltanColumnas: obligatorias, validas: out.length - conError - duplicadas, conError, duplicadas }
}

export function leerPreparados(rows: string[][], existentes: Candidato[]): ResultadoImportacion<Candidato> {
  if (!rows.length) return { filas: [], faltanColumnas: COLUMNAS_PREPARADOS, validas: 0, conError: 0, duplicadas: 0 }
  const { idx, faltan } = mapaEncabezados(rows[0], COLUMNAS_PREPARADOS)
  const obligatorias = faltan.filter((c) => ['nombre', 'telefono_prueba', 'especialidad', 'pabellones_compatibles', 'duracion_min', 'preparacion_vigente_hasta'].includes(c))
  const claves = new Set(existentes.map(claveCandidato))
  const vistas = new Set<string>()
  const get = (r: string[], c: string) => (idx[c] != null ? (r[idx[c]] ?? '').trim() : '')
  const out: FilaImportada<Candidato>[] = []
  rows.slice(1).forEach((r, i) => {
    const errores: string[] = []
    const rawTel = get(r, 'telefono_prueba')
    const rawEsp = get(r, 'especialidad')
    const bloquesRaw = get(r, 'pabellones_compatibles').split(/[,|/]+/).map((x) => x.trim()).filter(Boolean)
    const bloques = bloquesRaw.map((b) => matchOpcion(b, PABELLONES) ?? b)
    const prep = parseFecha(get(r, 'preparacion_vigente_hasta'))
    const nac = parseFecha(get(r, 'fecha_nacimiento'))
    const aviso = parseInt(get(r, 'aviso_minimo_horas') || '24', 10)
    const prioridad = parseInt(get(r, 'prioridad') || '99', 10)
    const c = nuevoCandidato({
      nombre: get(r, 'nombre'),
      nacimiento: nac ? fechaCorta(nac) : get(r, 'fecha_nacimiento'),
      comuna: get(r, 'comuna'),
      telefono: parseTelefono(rawTel) ?? rawTel,
      especialidad: matchOpcion(rawEsp, ESPECIALIDADES) ?? rawEsp,
      bloques,
      duracion: parseDuracion(get(r, 'duracion_min')),
      preparacionHasta: prep ?? '',
      avisoMinimoHoras: Number.isFinite(aviso) ? aviso : 24,
      requiereCama: si(get(r, 'requiere_cama')),
      insumos: get(r, 'insumos'),
      prioridad: Number.isFinite(prioridad) ? prioridad : 99,
      reserva: si(get(r, 'reserva')),
    })
    const problemas = validarCandidato(c)
    for (const p of Object.values(problemas)) if (p?.nivel === 'error') errores.push(p.mensaje)
    const k = claveCandidato(c)
    const duplicada = claves.has(k) || vistas.has(k)
    vistas.add(k)
    out.push({ linea: i + 2, valor: c, problemas, errores: obligatorias.length ? [`Faltan columnas: ${obligatorias.join(', ')}`] : errores, duplicada })
  })
  const conError = out.filter((x) => x.errores.length).length
  const duplicadas = out.filter((x) => !x.errores.length && x.duplicada).length
  return { filas: out, faltanColumnas: obligatorias, validas: out.length - conError - duplicadas, conError, duplicadas }
}
