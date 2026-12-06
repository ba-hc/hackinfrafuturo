// Formatos y lectores tolerantes: aceptan lo que una persona escribe en una
// planilla (8, 830, 8:30, 1h30, 7/12) y lo dejan en un formato único.

export const PABELLONES = ['Pabellón 1', 'Pabellón 2', 'Pabellón 3', 'Pabellón 4', 'Pabellón CMA']

export const ESPECIALIDADES = [
  'Cirugía general',
  'Traumatología',
  'Urología',
  'Oftalmología',
  'Otorrinolaringología',
  'Ginecología',
  'Cirugía infantil',
]

const pad = (n: number) => String(n).padStart(2, '0')

export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function fromIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

export function addDays(iso: string, n: number): string {
  const d = fromIso(iso)
  d.setDate(d.getDate() + n)
  return isoDate(d)
}

export function today(): string {
  return isoDate(new Date())
}

/** Próximo día hábil (lunes a viernes) a partir de mañana. */
export function nextWorkday(from = today()): string {
  let d = addDays(from, 1)
  while ([0, 6].includes(fromIso(d).getDay())) d = addDays(d, 1)
  return d
}

export function weekStart(iso: string): string {
  const d = fromIso(iso)
  const day = (d.getDay() + 6) % 7 // lunes = 0
  return addDays(iso, -day)
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

export function fechaCorta(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  const [y, m, d] = iso.split('-')
  return `${d}-${m}-${y}`
}

export function fechaLarga(iso: string): string {
  const d = fromIso(iso)
  const s = `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`
  return s[0].toUpperCase() + s.slice(1)
}

export function diaSemana(iso: string): string {
  const d = fromIso(iso)
  return `${DIAS[d.getDay()].slice(0, 3)} ${d.getDate()}`
}

export function relativoDia(iso: string): string | null {
  const t = today()
  if (iso === t) return 'Hoy'
  if (iso === addDays(t, 1)) return 'Mañana'
  if (iso === addDays(t, -1)) return 'Ayer'
  return null
}

export function horaDe(isoDateTime: string | null | undefined): string {
  if (!isoDateTime) return ''
  const d = new Date(isoDateTime)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function horaSegDe(isoDateTime: string): string {
  const d = new Date(isoDateTime)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export function fechaHora(isoDateTime: string): string {
  const d = new Date(isoDateTime)
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Lee una fecha escrita a mano. Devuelve aaaa-mm-dd o null. */
export function parseFecha(input: string, baseIso = today()): string | null {
  const s = input.trim().toLowerCase()
  if (!s) return null
  if (s === 'hoy') return today()
  if (s === 'mañana' || s === 'manana') return addDays(today(), 1)
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)
  if (m) return valid(+m[1], +m[2], +m[3])
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2,4}))?$/)
  if (m) {
    let y = m[3] ? +m[3] : fromIso(baseIso).getFullYear()
    if (y < 100) y += 2000
    return valid(y, +m[2], +m[1])
  }
  return null
}

function valid(y: number, mo: number, d: number): string | null {
  const date = new Date(y, mo - 1, d)
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null
  return isoDate(date)
}

/** Lee una hora: 8, 08, 830, 8:30, 8.30, 8h30. Devuelve HH:MM o null. */
export function parseHora(input: string): string | null {
  const s = input.trim().toLowerCase().replace(/\s+/g, '')
  if (!s) return null
  let m = s.match(/^(\d{1,2})(?:[:.h](\d{2}))?(?:h|hrs)?$/)
  if (!m) {
    m = s.match(/^(\d{1,2})(\d{2})$/)
  }
  if (!m) return null
  const h = +m[1]
  const min = m[2] ? +m[2] : 0
  if (h > 23 || min > 59) return null
  return `${pad(h)}:${pad(min)}`
}

/** Lee una duración en minutos: 90, 90 min, 1h30, 1:30, 1,5 h. */
export function parseDuracion(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/\s+/g, '')
  if (!s) return null
  let m = s.match(/^(\d+)(?:min|m)?$/)
  if (m) return +m[1] > 0 && +m[1] <= 900 ? +m[1] : null
  m = s.match(/^(\d+)[:h](\d{1,2})?(?:min|m)?$/)
  if (m) {
    const total = +m[1] * 60 + (m[2] ? +m[2] : 0)
    return total > 0 && total <= 900 ? total : null
  }
  m = s.match(/^(\d+)[.,](\d+)h$/)
  if (m) return Math.round(parseFloat(`${m[1]}.${m[2]}`) * 60)
  return null
}

export function duracionTexto(min: number | null): string {
  if (min == null) return ''
  return `${min} min`
}

export function minutos(hora: string): number {
  const [h, m] = hora.split(':').map(Number)
  return h * 60 + m
}

export function horaFin(hora: string, duracion: number | null): string {
  if (!/^\d{2}:\d{2}$/.test(hora) || duracion == null) return ''
  const t = minutos(hora) + duracion
  return `${pad(Math.floor(t / 60) % 24)}:${pad(t % 60)}`
}

/** Normaliza un teléfono chileno de prueba a +56 9 XXXX XXXX. */
export function parseTelefono(input: string): string | null {
  const digits = input.replace(/\D/g, '')
  let local = digits
  if (local.startsWith('56')) local = local.slice(2)
  if (local.length === 8) local = '9' + local
  if (local.length !== 9 || !local.startsWith('9')) return null
  return `+56 ${local[0]} ${local.slice(1, 5)} ${local.slice(5)}`
}

export function ultimoDigito(tel: string): number {
  const d = tel.replace(/\D/g, '')
  return d ? +d[d.length - 1] : 1
}

export function iniciales(nombre: string): string {
  return nombre
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')
}

export function nombreCorto(nombre: string): string {
  const p = nombre.split(/\s+/).filter(Boolean)
  if (p.length <= 2) return nombre
  return `${p[0]} ${p[p.length - 2]}`
}

export function plural(n: number, uno: string, varios: string): string {
  return `${n} ${n === 1 ? uno : varios}`
}

export function normalizar(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
}

/** Busca la opción de un catálogo que mejor calza con lo escrito. */
export function matchOpcion(input: string, opciones: string[]): string | null {
  const n = normalizar(input)
  if (!n) return null
  const exacta = opciones.find((o) => normalizar(o) === n)
  if (exacta) return exacta
  const empieza = opciones.filter((o) => normalizar(o).startsWith(n))
  if (empieza.length === 1) return empieza[0]
  // "2" o "pab 2" para Pabellón 2
  const num = n.match(/(\d+|cma)$/)
  if (num) {
    const porNum = opciones.filter((o) => normalizar(o).endsWith(num[1]))
    if (porNum.length === 1) return porNum[0]
  }
  const contiene = opciones.filter((o) => normalizar(o).includes(n))
  if (contiene.length === 1) return contiene[0]
  return null
}
