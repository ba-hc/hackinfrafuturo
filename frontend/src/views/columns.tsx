import { Phone, PanelRightOpen, Megaphone } from 'lucide-react'
import type { GridColumn, Parse } from '../components/Grid'
import { EstadoFila, textoEstadoFila } from '../components/Estado'
import type { Candidato, Fila } from '../data/types'
import {
  ESPECIALIDADES,
  PABELLONES,
  diaSemana,
  fechaCorta,
  matchOpcion,
  parseDuracion,
  parseFecha,
  parseHora,
  parseTelefono,
  minutos,
  today,
} from '../data/format'

// Lectores de celda compartidos entre la grilla y el pegado desde Excel.

const texto =
  <R,>(key: keyof R): Parse<R> =>
  (t) => ({ ok: true, patch: { [key]: t } as Partial<R> })

const fecha =
  <R,>(key: keyof R, iso = true): Parse<R> =>
  (t) => {
    if (!t.trim()) return { ok: true, patch: { [key]: '' } as Partial<R> }
    const f = parseFecha(t)
    return f ? { ok: true, patch: { [key]: iso ? f : fechaCorta(f) } as Partial<R> } : { ok: false, mensaje: 'Escribe la fecha como día-mes-año, por ejemplo 07-12-2026.' }
  }

const hora =
  <R,>(key: keyof R): Parse<R> =>
  (t) => {
    if (!t.trim()) return { ok: true, patch: { [key]: '' } as Partial<R> }
    const h = parseHora(t)
    return h ? { ok: true, patch: { [key]: h } as Partial<R> } : { ok: false, mensaje: 'Escribe la hora como 08:30 (también sirve 830 u 8.30).' }
  }

const duracion =
  <R,>(key: keyof R): Parse<R> =>
  (t) => {
    if (!t.trim()) return { ok: true, patch: { [key]: null } as Partial<R> }
    const d = parseDuracion(t)
    return d != null ? { ok: true, patch: { [key]: d } as Partial<R> } : { ok: false, mensaje: 'Escribe la duración en minutos, por ejemplo 90 (también sirve 1h30).' }
  }

const opcion =
  <R,>(key: keyof R, opciones: string[], nombre: string): Parse<R> =>
  (t) => {
    if (!t.trim()) return { ok: true, patch: { [key]: '' } as Partial<R> }
    const m = matchOpcion(t, opciones)
    return m ? { ok: true, patch: { [key]: m } as Partial<R> } : { ok: false, mensaje: `Elige un ${nombre} de la lista.` }
  }

const telefono =
  <R,>(key: keyof R): Parse<R> =>
  (t) => {
    if (!t.trim()) return { ok: true, patch: { [key]: '' } as Partial<R> }
    const p = parseTelefono(t)
    return p ? { ok: true, patch: { [key]: p } as Partial<R> } : { ok: false, mensaje: 'El teléfono de prueba tiene 9 dígitos y empieza con 9, por ejemplo 9 0000 0101.' }
  }

const siNo =
  <R,>(key: keyof R): Parse<R> =>
  (t) => {
    const n = t.trim().toLowerCase()
    if (!n || ['no', 'n', '0', 'false', 'falso'].includes(n)) return { ok: true, patch: { [key]: false } as Partial<R> }
    if (['sí', 'si', 's', 'x', '1', 'true', 'verdadero'].includes(n)) return { ok: true, patch: { [key]: true } as Partial<R> }
    return { ok: false, mensaje: 'Escribe sí o no.' }
  }

const entero =
  <R,>(key: keyof R, min: number, max: number, def: number): Parse<R> =>
  (t) => {
    if (!t.trim()) return { ok: true, patch: { [key]: def } as Partial<R> }
    const n = Number(t.replace(/[^\d-]/g, ''))
    return Number.isInteger(n) && n >= min && n <= max ? { ok: true, patch: { [key]: n } as Partial<R> } : { ok: false, mensaje: `Escribe un número entre ${min} y ${max}.` }
  }

export interface AccionesFila {
  onLlamar: (f: Fila) => void
  onAvisar: (f: Fila) => void
  onAbrir: (f: Fila) => void
  intentosMax: number
}

/** "Pabellón 1" → "Pab. 1", "Pabellón CMA" → "CMA". Solo para mostrar; el valor editable no cambia. */
function pabCorto(p: string): string {
  if (!p) return ''
  if (/cma/i.test(p)) return 'CMA'
  return p.replace(/^pabell[oó]n\s*/i, 'Pab. ')
}

/**
 * Columnas de la tabla principal. Por defecto solo las seis esenciales, para que
 * quepa sin scroll horizontal junto a la consola de Eloísa. Con `mostrarMas`
 * aparecen duración, indicaciones, nacimiento y comuna; todas siguen funcionando
 * en la importación CSV y en el pegado.
 */
export function columnasTabla(semana: boolean, acc: AccionesFila, mostrarMas = false): GridColumn<Fila>[] {
  const cols: GridColumn<Fila>[] = []
  if (semana)
    cols.push({
      key: 'fecha',
      title: 'Fecha',
      width: 104,
      get: (f) => (f.fecha ? fechaCorta(f.fecha) : ''),
      display: (f) => (f.fecha ? <span className="scell__text tnum"><span className="muted">{diaSemana(f.fecha).split(' ')[0]}</span> {fechaCorta(f.fecha).slice(0, 5)}</span> : ''),
      parse: fecha<Fila>('fecha'),
      hint: 'dd-mm-aaaa',
      sortValue: (f) => `${f.fecha} ${f.hora}`,
    })
  cols.push(
    { key: 'hora', title: 'Hora', width: 64, align: 'right', mono: true, get: (f) => f.hora, parse: hora<Fila>('hora'), hint: 'HH:MM, por ejemplo 08:30', placeholder: '--:--', sortValue: (f) => (f.hora ? minutos(f.hora) : 9999) },
    {
      key: 'pabellon',
      title: 'Pabellón',
      width: 92,
      options: PABELLONES,
      get: (f) => f.pabellon,
      display: (f) => (f.pabellon ? <span className="scell__text" title={f.pabellon}>{pabCorto(f.pabellon)}</span> : ''),
      parse: opcion<Fila>('pabellon', PABELLONES, 'pabellón'),
      hint: 'Escribe 1, 2, 3, 4 o CMA',
    },
    { key: 'especialidad', title: 'Especialidad', width: 134, options: ESPECIALIDADES, get: (f) => f.especialidad, parse: opcion<Fila>('especialidad', ESPECIALIDADES, 'especialidad'), hint: 'Escribe las primeras letras' },
  )
  if (mostrarMas)
    cols.push({ key: 'duracion', title: 'Duración', width: 76, align: 'right', mono: true, get: (f) => (f.duracion != null ? String(f.duracion) : ''), display: (f) => (f.duracion != null ? <span className="scell__text tnum">{f.duracion} <span className="muted">min</span></span> : ''), parse: duracion<Fila>('duracion'), hint: 'Minutos, por ejemplo 90', sortValue: (f) => f.duracion ?? 0 })
  cols.push(
    {
      key: 'paciente',
      title: 'Paciente',
      width: 196,
      minWidth: 160,
      flex: true,
      get: (f) => f.paciente,
      parse: texto<Fila>('paciente'),
      hint: 'Nombre y apellidos (datos sintéticos)',
      display: (f) => (
        <span className="cell-name">
          <span className="scell__text">{f.paciente}</span>
          <button className="cell-open" aria-label={`Ver ${f.paciente || 'la fila'} en el panel de Eloísa`} title="Ver en el panel" onClick={() => acc.onAbrir(f)} tabIndex={-1}>
            <PanelRightOpen size={15} aria-hidden />
          </button>
        </span>
      ),
    },
    { key: 'telefono', title: 'Teléfono', width: 138, mono: true, get: (f) => f.telefono, parse: telefono<Fila>('telefono'), hint: 'Teléfono de prueba: +56 9 0000 0000' },
    {
      key: 'estado',
      title: 'Estado',
      width: 176,
      minWidth: 168,
      get: (f) => textoEstadoFila(f),
      activate: (f) => acc.onAbrir(f),
      display: (f) => {
        const puedeLlamar = f.estadoCirugia === 'programada' && !['llamando'].includes(f.estadoContacto)
        return (
          <span className="cell-status">
            <EstadoFila f={f} />
            {f.intentos > 0 && f.estadoContacto !== 'confirmada' && f.estadoCupo !== 'reasignado' && (
              <span className="cell-status__n tnum" title={`${f.intentos} de ${acc.intentosMax} intentos`}>
                {f.intentos}/{acc.intentosMax}
              </span>
            )}
            {f.avisoCambio === 'pendiente' ? (
              <button className="cell-call cell-call--warn" onClick={() => acc.onAvisar(f)} aria-label={`Avisar cambio a ${f.paciente}`} title="Avisar el cambio de horario" tabIndex={-1}>
                <Megaphone size={15} aria-hidden />
              </button>
            ) : (
              puedeLlamar && (
                <button className="cell-call" onClick={() => acc.onLlamar(f)} aria-label={`Llamar a ${f.paciente}`} title={f.intentos ? 'Llamar de nuevo' : 'Llamar ahora'} tabIndex={-1}>
                  <Phone size={15} aria-hidden />
                </button>
              )
            )}
          </span>
        )
      },
      sortValue: (f) => textoEstadoFila(f),
    },
  )
  if (mostrarMas)
    cols.push(
      { key: 'indicaciones', title: 'Indicaciones', width: 220, minWidth: 180, flex: true, get: (f) => f.indicaciones, parse: texto<Fila>('indicaciones'), hint: 'Lo que Eloísa repetirá: ayuno, medicamentos, qué traer' },
      { key: 'nacimiento', title: 'Nacimiento', width: 110, align: 'right', mono: true, get: (f) => f.nacimiento, parse: fecha<Fila>('nacimiento', false), hint: 'dd-mm-aaaa (dato ficticio de identidad)' },
      { key: 'comuna', title: 'Comuna', width: 126, get: (f) => f.comuna, parse: texto<Fila>('comuna'), hint: 'Dato ficticio de identidad' },
    )
  return cols
}

export function columnasPreparados(): GridColumn<Candidato>[] {
  return [
    { key: 'prioridad', title: 'Prioridad', width: 96, align: 'right', get: (c) => String(c.prioridad), parse: entero<Candidato>('prioridad', 1, 999, 99), hint: '1 es la más alta', sortValue: (c) => c.prioridad },
    { key: 'nombre', title: 'Nombre', width: 220, get: (c) => c.nombre, parse: texto<Candidato>('nombre'), hint: 'Nombre y apellidos (datos sintéticos)' },
    { key: 'especialidad', title: 'Especialidad', width: 176, options: ESPECIALIDADES, get: (c) => c.especialidad, parse: opcion<Candidato>('especialidad', ESPECIALIDADES, 'especialidad') },
    {
      key: 'bloques',
      title: 'Pabellones compatibles',
      width: 210,
      get: (c) => c.bloques.join(', '),
      parse: (t) => {
        if (!t.trim()) return { ok: true, patch: { bloques: [] } }
        const partes = t.split(/[,;|/]+/).map((x) => x.trim()).filter(Boolean)
        const out: string[] = []
        for (const p of partes) {
          const m = matchOpcion(p, PABELLONES)
          if (!m) return { ok: false, mensaje: `No reconozco “${p}”. Separa con comas: 1, 2, CMA.` }
          if (!out.includes(m)) out.push(m)
        }
        return { ok: true, patch: { bloques: out } }
      },
      hint: 'Separa con comas: 1, 2, CMA',
    },
    { key: 'duracion', title: 'Duración', width: 96, align: 'right', get: (c) => (c.duracion != null ? String(c.duracion) : ''), display: (c) => (c.duracion != null ? <span className="scell__text tnum">{c.duracion} <span className="muted">min</span></span> : ''), parse: duracion<Candidato>('duracion'), sortValue: (c) => c.duracion ?? 0 },
    { key: 'preparacionHasta', title: 'Preparación vigente hasta', width: 196, align: 'right', get: (c) => (c.preparacionHasta ? fechaCorta(c.preparacionHasta) : ''),
      display: (c) =>
        c.preparacionHasta && c.preparacionHasta < today() ? (
          <span className="scell__text cell-vencida tnum" title="La preparación venció: no se le ofrecerán cupos hasta renovarla">
            Vencida · {fechaCorta(c.preparacionHasta)}
          </span>
        ) : c.preparacionHasta ? (
          <span className="scell__text tnum">{fechaCorta(c.preparacionHasta)}</span>
        ) : (
          ''
        ),
      parse: fecha<Candidato>('preparacionHasta'),
      sortValue: (c) => c.preparacionHasta,
    },
    { key: 'avisoMinimoHoras', title: 'Aviso mínimo', width: 122, align: 'right', get: (c) => String(c.avisoMinimoHoras), display: (c) => <span className="scell__text tnum">{c.avisoMinimoHoras} <span className="muted">h</span></span>, parse: entero<Candidato>('avisoMinimoHoras', 0, 720, 24), hint: 'Horas de aviso que necesita' },
    { key: 'requiereCama', title: 'Requiere cama', width: 124, align: 'center', get: (c) => (c.requiereCama ? 'Sí' : 'No'), parse: siNo<Candidato>('requiereCama') },
    { key: 'reserva', title: 'Reserva', width: 96, align: 'center', get: (c) => (c.reserva ? 'Sí' : 'No'), parse: siNo<Candidato>('reserva'), hint: 'Sí si solo se llama cuando se agotan los suplentes' },
    { key: 'telefono', title: 'Teléfono de prueba', width: 168, mono: true, get: (c) => c.telefono, parse: telefono<Candidato>('telefono') },
    { key: 'nacimiento', title: 'Nacimiento', width: 124, align: 'right', get: (c) => c.nacimiento, parse: fecha<Candidato>('nacimiento', false) },
    { key: 'comuna', title: 'Comuna', width: 150, get: (c) => c.comuna, parse: texto<Candidato>('comuna') },
    { key: 'insumos', title: 'Insumos', width: 180, flex: true, get: (c) => c.insumos, parse: texto<Candidato>('insumos'), hint: 'Insumos especiales que necesita' },
  ]
}
