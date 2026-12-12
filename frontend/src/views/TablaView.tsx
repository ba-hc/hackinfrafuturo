import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Ban,
  CalendarPlus,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Columns3,
  FileUp,
  Keyboard,
  PanelRightOpen,
  Phone,
  PhoneCall,
  Redo2,
  Search,
  TriangleAlert,
  Undo2,
} from 'lucide-react'
import { Grid } from '../components/Grid'
import { Confirm, Dialog, Kbd, MOD, useToast } from '../components/ui'
import { useNav } from '../app/nav'
import { EloisaPanel } from '../app/EloisaPanel'
import { useStore, useHistory, undo, redo } from '../data/store'
import { agregarFilas, editarFilas, eliminarFilas, marcarEnRiesgo, marcarRevisada } from '../data/actions'
import { avisarCambio, llamar, llamarVarias } from '../data/sim'
import { addDays, fechaLarga, fromIso, horaDe, isoDate, normalizar, plural, relativoDia, today, weekStart } from '../data/format'
import { problemasDeTabla, tieneErrores } from '../data/validation'
import { nuevaFila } from '../data/seed'
import type { Fila } from '../data/types'
import { columnasTabla } from './columns'
import { ImportDialog } from './ImportDialog'

type Filtro = 'todas' | 'por_llamar' | 'en_curso' | 'confirmadas' | 'riesgo_revision' | 'recuperados' | 'suspendidas'

const REVISION = ['alerta', 'rechaza', 'riesgo_grave', 'revision', 'posterga', 'no_confirmada']

const TEST: Record<Filtro, (f: Fila) => boolean> = {
  todas: () => true,
  por_llamar: (f) => f.estadoContacto === 'pendiente' && f.estadoCirugia === 'programada',
  en_curso: (f) => ['llamando', 'reintento'].includes(f.estadoContacto),
  confirmadas: (f) => f.estadoContacto === 'confirmada' && f.estadoCirugia !== 'suspendida',
  riesgo_revision: (f) => (REVISION.includes(f.estadoContacto) && f.estadoCirugia === 'programada') || f.estadoCupo === 'en_riesgo',
  recuperados: (f) => f.estadoCupo === 'reasignado',
  suspendidas: (f) => f.estadoCirugia === 'suspendida',
}

const rowId = (f: Fila) => f.id

/** "lun 7 dic": la fecha cabe en la barra sin envolver. */
function fechaCompacta(iso: string): string {
  return fromIso(iso).toLocaleDateString('es-CL', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/[.,]/g, '')
}

export function TablaView() {
  const { fecha, setFecha, foco, seleccionarFila, setPanelTab, movilVista, setMovilVista } = useNav()
  const filas = useStore((s) => s.filas)
  const revisiones = useStore((s) => s.revisiones)
  const config = useStore((s) => s.config)
  const cerradas = useStore((s) => s.jornadasCerradas)
  const hist = useHistory()
  const toast = useToast()

  const [modo, setModo] = useState<'dia' | 'semana'>(() => (sessionStorage.getItem('cq:modo') as 'dia' | 'semana') || 'dia')
  const [filtro, setFiltro] = useState<Filtro>('todas')
  const [q, setQ] = useState('')
  const [mostrarMas, setMostrarMas] = useState(() => localStorage.getItem('cq:mas') === 'si')
  const [importar, setImportar] = useState(false)
  const [wide, setWide] = useState(false)
  const [tools, setTools] = useState(false)
  const [atajos, setAtajos] = useState(false)
  const [nueva, setNueva] = useState(false)
  const [confirmLlamar, setConfirmLlamar] = useState(false)

  // La grilla salta a la fila pedida desde otra parte (decisiones, reemplazos) una sola vez:
  // si focusRowId quedara fijo, cada edición devolvería la celda activa a la primera columna.
  const [focoGrid, setFocoGrid] = useState<string | null>(null)
  useEffect(() => {
    if (!foco.fila) return
    setFocoGrid(foco.fila)
    const t = setTimeout(() => setFocoGrid(null), 0)
    return () => clearTimeout(t)
  }, [foco])

  const semana = modo === 'semana'
  const lunes = weekStart(fecha)
  const enRango = (f: Fila) => (semana ? f.fecha >= lunes && f.fecha <= addDays(lunes, 6) : f.fecha === fecha)

  const delPeriodo = useMemo(() => {
    const out = filas.filter(enRango)
    if (semana) {
      // Agrupadas por día, conservando el orden de la tabla dentro de cada día.
      const idx = new Map(filas.map((f, i) => [f.id, i]))
      out.sort((a, b) => (a.fecha === b.fecha ? idx.get(a.id)! - idx.get(b.id)! : a.fecha < b.fecha ? -1 : 1))
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filas, fecha, semana, lunes])

  const problemas = useMemo(() => problemasDeTabla(filas), [filas])

  const visibles = useMemo(() => {
    const test = TEST[filtro]
    const nq = normalizar(q)
    return delPeriodo.filter(
      (f) => test(f) && (!nq || normalizar(`${f.paciente} ${f.especialidad} ${f.pabellon} ${f.telefono} ${f.comuna}`).includes(nq)),
    )
  }, [delPeriodo, filtro, q])

  const conteo = (k: Filtro) => delPeriodo.filter(TEST[k]).length

  const porLlamar = delPeriodo.filter(TEST.por_llamar)
  const llamables = porLlamar.filter((f) => !tieneErrores(problemas.get(f.id)))
  const conError = delPeriodo.filter((f) => tieneErrores(problemas.get(f.id))).length
  const confirmadas = conteo('confirmadas')
  const enRiesgo = conteo('riesgo_revision')
  const enCurso = conteo('en_curso')
  const enLlamadaActiva = delPeriodo.filter((f) => f.estadoContacto === 'llamando').length
  const recuperados = conteo('recuperados')
  const suspendidas = conteo('suspendidas')
  const revision = revisiones.find((r) => r.fecha === fecha)
  const cambiosTrasRevision = revision ? delPeriodo.some((f) => f.actualizado > revision.at) : false
  const cerrada = !semana && cerradas.includes(fecha)

  /** Lleva la fila al panel de Eloísa (en móvil, cambia a esa columna). */
  const verEnPanel = (id: string) => {
    setWide(false)
    seleccionarFila(id)
    setPanelTab('vivo')
    setMovilVista('panel')
  }

  const onLlamar = (f: Fila) => {
    const r = llamar(f.id)
    if (r.ok) verEnPanel(f.id)
    else toast(r.mensaje, { tone: 'bad' })
  }

  const columns = useMemo(
    () =>
      columnasTabla(
        semana,
        {
          onLlamar,
          onAvisar: (f) => {
            const r = avisarCambio(f.id)
            if (r.ok) verEnPanel(f.id)
            else toast(r.mensaje, { tone: 'bad' })
          },
          onAbrir: (f) => verEnPanel(f.id),
          intentosMax: config.maxIntentos,
        },
        mostrarMas,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [semana, config.maxIntentos, mostrarMas],
  )

  const onActiveRowChange = useCallback(
    (f: Fila | null) => {
      if (f) seleccionarFila(f.id)
    },
    [seleccionarFila],
  )

  const mover = (n: number) => setFecha(addDays(fecha, semana ? n * 7 : n))
  const rel = relativoDia(fecha)
  const etiqueta = semana
    ? `${fromIso(lunes).getDate()}–${fechaCompacta(addDays(lunes, 4)).split(' ').slice(1).join(' ')}`
    : fechaCompacta(fecha)

  const onCreate = (patches: Partial<Fila>[], index?: number) => {
    let globalIndex: number | undefined
    if (index != null) {
      const ref = visibles[index]
      globalIndex = ref ? filas.indexOf(ref) : visibles.length ? filas.indexOf(visibles[visibles.length - 1]) + 1 : undefined
    }
    return agregarFilas(
      patches.map((p) => ({ fecha, ...p })),
      globalIndex,
    )
  }

  const onDelete = (ids: string[]) => {
    eliminarFilas(ids)
    toast(ids.length === 1 ? 'Fila eliminada.' : `${ids.length} filas eliminadas.`, {
      tone: 'ok',
      action: { label: 'Deshacer', run: () => undo() },
    })
  }

  const setModoP = (m: 'dia' | 'semana') => {
    sessionStorage.setItem('cq:modo', m)
    setModo(m)
  }

  const toggleMas = () => {
    localStorage.setItem('cq:mas', mostrarMas ? 'no' : 'si')
    setMostrarMas(!mostrarMas)
  }

  const alternar = (k: Filtro) => setFiltro(filtro === k ? 'todas' : k)

  const pill = (k: Filtro, label: string, n: number, tono?: 'ok' | 'warn' | 'info', dot?: React.ReactNode) => (
    <button
      className={`metric-pill${tono ? ` metric-pill--${tono}` : ''}`}
      aria-pressed={filtro === k}
      onClick={() => (k === 'todas' ? setFiltro('todas') : alternar(k))}
    >
      {dot ?? (tono && <span className="metric-pill__dot" aria-hidden="true" />)}
      {label} <span className="metric-pill__n">{n}</span>
    </button>
  )

  return (
    <div className="workspace" data-wide={wide} data-movil={movilVista}>
      <div className="workspace__switch">
        <div className="seg" role="group" aria-label="Vista en móvil">
          <button aria-pressed={movilVista === 'tabla'} onClick={() => setMovilVista('tabla')}>
            Planilla
          </button>
          <button aria-pressed={movilVista === 'panel'} onClick={() => setMovilVista('panel')}>
            Eloísa
          </button>
        </div>
      </div>

      <section className="workspace__table" aria-label="Tabla quirúrgica">
        <div className="sheet-title">
          <h1>Tabla quirúrgica</h1>
          <button
            className="btn btn--sm sheet-tools-toggle"
            onClick={() => setTools(!tools)}
            aria-expanded={tools}
            aria-controls="sheet-options"
          >
            Herramientas
          </button>
          <button className="btn btn--sm expand-table" aria-pressed={wide} onClick={() => setWide(!wide)}>
            {wide ? 'Mostrar ficha' : 'Ampliar tabla'}
          </button>
          <div className="sheet-create">
            <button className="btn btn--sm" onClick={() => setImportar(true)} title="Importar CSV">
              <FileUp size={15} aria-hidden /> Importar CSV
            </button>
            <button className="btn btn--sm" onClick={() => setNueva(true)} title="Nueva tabla">
              <CalendarPlus size={15} aria-hidden /> Nueva tabla
            </button>
            <button className="btn btn--sm btn--primary" disabled={!llamables.length || cerrada} onClick={() => setConfirmLlamar(true)}>
              <PhoneCall size={15} aria-hidden /> {llamables.length ? `Llamar (${llamables.length})` : 'Sin pendientes'}
            </button>
          </div>
        </div>
        <div className="workspace__bar">
          <div className="datenav" role="group" aria-label="Elegir fecha">
            <button onClick={() => mover(-1)} aria-label={semana ? 'Semana anterior' : 'Día anterior'}>
              <ChevronLeft size={18} />
            </button>
            <label className="datenav__label" title={semana ? `Semana del ${fechaLarga(lunes).toLowerCase()}` : fechaLarga(fecha)}>
              <span className="tnum">{etiqueta}</span>
              {!semana && rel && <span className="datenav__rel">{rel}</span>}
              <input type="date" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} aria-label="Ir a una fecha" />
            </label>
            <button onClick={() => mover(1)} aria-label={semana ? 'Semana siguiente' : 'Día siguiente'}>
              <ChevronRight size={18} />
            </button>
          </div>
          {fecha !== today() && (
            <button className="btn btn--sm btn--quiet" onClick={() => setFecha(today())}>
              Hoy
            </button>
          )}
          <div className="seg seg--sm" role="group" aria-label="Periodo">
            <button aria-pressed={!semana} onClick={() => setModoP('dia')}>
              Día
            </button>
            <button aria-pressed={semana} onClick={() => setModoP('semana')}>
              Semana
            </button>
          </div>
          <div className="search">
            <Search size={16} aria-hidden />
            <input
              className="input"
              type="search"
              placeholder="Buscar"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Buscar en la tabla"
            />
          </div>

          <div className="sheet-options" id="sheet-options" data-open={tools}>
            <button
              className="btn btn--sm"
              aria-pressed={mostrarMas}
              onClick={toggleMas}
              title={mostrarMas ? 'Ocultar duración, indicaciones, nacimiento y comuna' : 'Mostrar duración, indicaciones, nacimiento y comuna'}
            >
              <Columns3 size={15} aria-hidden /> {mostrarMas ? 'Menos' : 'Más'}
            </button>
            <div className="btn-group">
              <button
                className="btn btn--sm btn--icon"
                onClick={() => undo()}
                disabled={!hist.canUndo}
                aria-label="Deshacer"
                title={hist.undoLabel ? `Deshacer: ${hist.undoLabel} (${MOD}+Z)` : 'Deshacer'}
              >
                <Undo2 size={16} />
              </button>
              <button
                className="btn btn--sm btn--icon"
                onClick={() => redo()}
                disabled={!hist.canRedo}
                aria-label="Rehacer"
                title={hist.redoLabel ? `Rehacer: ${hist.redoLabel}` : 'Rehacer'}
              >
                <Redo2 size={16} />
              </button>
            </div>
            <button className="btn btn--sm btn--icon" onClick={() => setAtajos(true)} aria-label="Atajos de teclado" title="Atajos de teclado">
              <Keyboard size={17} aria-hidden />
            </button>
            {cerrada ? (
              <span className="chip chip--bad" title="Jornada cerrada: Eloísa no hace más llamadas">
                <Ban size={14} aria-hidden /> Cerrada
              </span>
            ) : (
              !semana &&
              (revision && !cambiosTrasRevision ? (
                <span className="chip chip--ok" title={`Revisada a las ${horaDe(revision.at)}`}>
                  <CheckCheck size={14} aria-hidden /> Revisada {horaDe(revision.at)}
                </span>
              ) : (
                <button
                  className="btn btn--sm"
                  disabled={!delPeriodo.length || conError > 0}
                  title={conError ? 'Corrige las filas con error primero' : 'Guardar esta versión como revisada'}
                  onClick={() => (marcarRevisada(fecha, delPeriodo.length), toast('Tabla revisada.', { tone: 'ok' }))}
                >
                  <CheckCheck size={15} aria-hidden /> Revisada
                </button>
              ))
            )}
          </div>
        </div>
        <div className="metric-bar" role="group" aria-label="Filtrar por estado">
          {pill('todas', 'Todas', delPeriodo.length)}
          <span className="metric-bar__sep" aria-hidden="true" />
          {pill('por_llamar', 'Por llamar', porLlamar.length)}
          {pill('confirmadas', 'Confirmadas', confirmadas, 'ok')}
          {pill('riesgo_revision', 'En riesgo', enRiesgo, enRiesgo > 0 ? 'warn' : undefined)}
          {pill(
            'en_curso',
            'En llamada',
            enCurso,
            'info',
            <span className="eloisa-presence-dot" data-active={enLlamadaActiva > 0} aria-hidden="true" />,
          )}
          {pill('recuperados', 'Recuperados', recuperados, 'ok')}
          {(suspendidas > 0 || filtro === 'suspendidas') && pill('suspendidas', 'Suspendidas', suspendidas)}
        </div>

        <Grid<Fila>
          id={semana ? 'tabla-semana' : 'tabla-dia'}
          ariaLabel={`Tabla quirúrgica: ${semana ? `semana del ${fechaLarga(lunes).toLowerCase()}` : fechaLarga(fecha)}`}
          rows={visibles}
          columns={columns}
          rowId={rowId}
          problemas={(f) => problemas.get(f.id)}
          onCommit={editarFilas}
          onCreate={onCreate}
          onDelete={onDelete}
          newRow={() => nuevaFila({ fecha })}
          newRowLabel={`Escribe o pega desde Excel (${MOD}+V)`}
          focusRowId={focoGrid}
          onActiveRowChange={onActiveRowChange}
          onOpenRow={(f) => verEnPanel(f.id)}
          onUndo={() => {
            const l = undo()
            if (l) toast(`Deshecho: ${l}.`, { tone: 'ok' })
          }}
          onRedo={() => {
            const l = redo()
            if (l) toast(`Rehecho: ${l}.`, { tone: 'ok' })
          }}
          onNotice={(m, tone) => toast(m, { tone: tone === 'bad' ? 'bad' : 'ok' })}
          rowClass={(f, prev) => {
            const c: string[] = []
            if (semana && prev && prev.fecha !== f.fecha) c.push('srow--group')
            if (f.estadoCirugia === 'suspendida') c.push('srow--muted')
            return c.join(' ') || undefined
          }}
          rowMenu={(f) => [
            { label: 'Ver en el panel', icon: <PanelRightOpen size={16} />, onSelect: () => verEnPanel(f.id) },
            {
              label: f.intentos ? 'Llamar de nuevo' : 'Llamar ahora',
              icon: <Phone size={16} />,
              onSelect: () => onLlamar(f),
              disabled: f.estadoCirugia !== 'programada' || f.estadoContacto === 'llamando',
            },
            {
              label: 'Marcar cupo en riesgo',
              icon: <TriangleAlert size={16} />,
              onSelect: () => marcarEnRiesgo(f.id),
              disabled: f.estadoCupo !== 'asignado' || f.estadoCirugia !== 'programada',
            },
          ]}
          sumLabel={(k, t) => (k === 'duracion' ? `${t} min (${Math.floor(t / 60)} h ${t % 60} min)` : null)}
          footer={
            <>
              {conError > 0 && <span className="status-pill status-pill--bad">{plural(conError, 'fila con error', 'filas con error')}</span>}
              <span>
                <strong>{visibles.length}</strong> de {delPeriodo.length}
              </span>
            </>
          }
          empty={
            !delPeriodo.length ? (
              <div className="grid-empty">
                <h2>Sin cirugías</h2>
                <p>Escribe en la primera fila o pega desde Excel.</p>
                <button className="btn" onClick={() => setImportar(true)}>
                  <FileUp size={16} aria-hidden /> Importar CSV
                </button>
              </div>
            ) : (
              <div className="grid-empty">
                <h2>Sin resultados</h2>
                <button className="btn" onClick={() => (setFiltro('todas'), setQ(''))}>
                  Ver todas
                </button>
              </div>
            )
          }
        />
      </section>

      <EloisaPanel />

      {importar && (
        <ImportDialog
          tipo="tabla"
          onClose={() => setImportar(false)}
          onImported={(fechas) => {
            if (fechas.length && !fechas.some((d) => enRango({ fecha: d } as Fila))) setFecha(fechas[0])
          }}
        />
      )}

      {confirmLlamar && (
        <Confirm
          title={`¿Llamar a ${plural(llamables.length, 'paciente', 'pacientes')}?`}
          confirm={`Llamar (${llamables.length})`}
          onClose={() => setConfirmLlamar(false)}
          onConfirm={() => {
            const primera = llamables[0]
            const r = llamarVarias(llamables.map((f) => f.id))
            if (primera) {
              setWide(false)
              seleccionarFila(primera.id)
              setPanelTab('vivo')
              setMovilVista('panel')
            }
            toast(`Eloísa llamará a ${plural(r.llamadas, 'paciente', 'pacientes')}, uno tras otro.`, { tone: 'ok' })
          }}
        >
          <p>Eloísa repite indicaciones. No confirma ni suspende cupos.</p>
          {porLlamar.length > llamables.length && (
            <div className="banner banner--warn">
              <TriangleAlert size={18} aria-hidden />
              <span className="banner__text">
                {plural(porLlamar.length - llamables.length, 'fila con error no se llamará', 'filas con error no se llamarán')} hasta corregirla
                {porLlamar.length - llamables.length === 1 ? '' : 's'}.
              </span>
            </div>
          )}
          <p className="muted" style={{ fontSize: 'var(--t-small)' }}>
            Sin respuesta: reintenta cada {config.intervaloMin < 1 ? `${config.intervaloMin * 60} s` : `${config.intervaloMin} min`}, hasta{' '}
            {config.maxIntentos} intentos o el corte ({config.corte}).
          </p>
        </Confirm>
      )}

      {atajos && <AtajosDialog onClose={() => setAtajos(false)} />}
      {nueva && (
        <NuevaTablaDialog onClose={() => setNueva(false)} onCrear={(d, m) => (setFecha(d), setModoP(m), setFiltro('todas'), setNueva(false))} />
      )}
    </div>
  )
}

function AtajosDialog({ onClose }: { onClose: () => void }) {
  const filas: [React.ReactNode, string][] = [
    [<>Escribir</>, 'Reemplaza el contenido de la celda'],
    [<Kbd>Enter</Kbd>, 'Editar la celda; al terminar, baja a la siguiente'],
    [
      <>
        <Kbd>F2</Kbd> o doble clic
      </>,
      'Editar sin borrar lo que hay',
    ],
    [<Kbd>Tab</Kbd>, 'Guardar y pasar a la derecha'],
    [<Kbd>Esc</Kbd>, 'Cancelar la edición'],
    [<>Flechas</>, 'Moverse entre celdas'],
    [
      <>
        <Kbd>Shift</Kbd> + flechas o arrastrar
      </>,
      'Seleccionar varias celdas',
    ],
    [
      <>
        <Kbd>{MOD}</Kbd> + <Kbd>C</Kbd> / <Kbd>V</Kbd>
      </>,
      'Copiar y pegar, también desde y hacia Excel',
    ],
    [
      <>
        <Kbd>{MOD}</Kbd> + <Kbd>Z</Kbd>
      </>,
      'Deshacer el último cambio',
    ],
    [
      <>
        <Kbd>{MOD}</Kbd> + <Kbd>D</Kbd> o el cuadradito
      </>,
      'Rellenar hacia abajo',
    ],
    [
      <>
        <Kbd>Supr</Kbd>
      </>,
      'Borrar el contenido de las celdas',
    ],
    [<>Clic derecho</>, 'Insertar, duplicar o eliminar filas'],
  ]
  return (
    <Dialog title="Atajos de teclado" onClose={onClose} width={560}>
      <table className="mini-table mini-table--keys">
        <tbody>
          {filas.map(([k, v], i) => (
            <tr key={i}>
              <td>{k}</td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  )
}

function NuevaTablaDialog({ onClose, onCrear }: { onClose: () => void; onCrear: (fecha: string, modo: 'dia' | 'semana') => void }) {
  const [f, setF] = useState(() => addDays(isoDate(new Date()), 1))
  const [m, setM] = useState<'dia' | 'semana'>('dia')
  return (
    <Dialog
      title="Nueva tabla"
      onClose={onClose}
      width={420}
      foot={
        <>
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn btn--primary" onClick={() => onCrear(f, m)}>
            Crear tabla
          </button>
        </>
      }
    >
      <div className="seg" role="radiogroup" aria-label="Tipo de tabla" style={{ alignSelf: 'flex-start' }}>
        <button role="radio" aria-checked={m === 'dia'} onClick={() => setM('dia')}>
          Diaria
        </button>
        <button role="radio" aria-checked={m === 'semana'} onClick={() => setM('semana')}>
          Semanal
        </button>
      </div>
      <label className="field">
        <span className="field__label">{m === 'dia' ? 'Día' : 'Cualquier día de la semana'}</span>
        <input className="input" type="date" value={f} onChange={(e) => setF(e.target.value)} data-autofocus />
      </label>
    </Dialog>
  )
}
