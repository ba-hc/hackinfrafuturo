import { useMemo, useState } from 'react'
import { CalendarDays, CalendarPlus, CheckCheck, ChevronLeft, ChevronRight, FileUp, Keyboard, Lightbulb, PanelRightOpen, Phone, PhoneCall, Redo2, Search, TriangleAlert, Undo2, X, Ban } from 'lucide-react'
import { Grid } from '../components/Grid'
import { Confirm, Dialog, Kbd, MOD, useToast } from '../components/ui'
import { useNav } from '../app/nav'
import { useStore, useHistory, undo, redo } from '../data/store'
import { agregarFilas, editarFilas, eliminarFilas, marcarEnRiesgo, marcarRevisada } from '../data/actions'
import { avisarCambio, llamar, llamarVarias } from '../data/sim'
import { addDays, fechaLarga, fromIso, horaDe, isoDate, normalizar, plural, relativoDia, today, weekStart } from '../data/format'
import { problemasDeTabla, tieneErrores } from '../data/validation'
import { nuevaFila } from '../data/seed'
import type { Fila } from '../data/types'
import { columnasTabla } from './columns'
import { ImportDialog } from './ImportDialog'

type Filtro = 'todas' | 'por_llamar' | 'en_curso' | 'confirmadas' | 'revisar' | 'no_confirmadas' | 'riesgo' | 'suspendidas'

const FILTROS: { k: Filtro; label: string; dot: string; test: (f: Fila) => boolean }[] = [
  { k: 'todas', label: 'Todas', dot: 'var(--faint)', test: () => true },
  { k: 'por_llamar', label: 'Por llamar', dot: 'var(--faint)', test: (f) => f.estadoContacto === 'pendiente' && f.estadoCirugia === 'programada' },
  { k: 'en_curso', label: 'Llamando o en reintento', dot: 'var(--aqua-500)', test: (f) => ['llamando', 'reintento'].includes(f.estadoContacto) },
  { k: 'confirmadas', label: 'Confirmadas', dot: 'var(--ok-dot)', test: (f) => f.estadoContacto === 'confirmada' && f.estadoCirugia !== 'suspendida' },
  { k: 'revisar', label: 'Requieren revisión', dot: 'var(--bad-dot)', test: (f) => ['alerta', 'rechaza', 'riesgo_grave', 'revision', 'posterga'].includes(f.estadoContacto) && f.estadoCirugia === 'programada' },
  { k: 'no_confirmadas', label: 'No confirmadas', dot: 'var(--ink-2)', test: (f) => f.estadoContacto === 'no_confirmada' },
  { k: 'riesgo', label: 'Cupo en riesgo', dot: 'var(--warn-dot)', test: (f) => f.estadoCupo === 'en_riesgo' },
  { k: 'suspendidas', label: 'Suspendidas', dot: 'var(--bad-ink)', test: (f) => f.estadoCirugia === 'suspendida' },
]

export function TablaView() {
  const { fecha, setFecha, abrirFila } = useNav()
  const filas = useStore((s) => s.filas)
  const revisiones = useStore((s) => s.revisiones)
  const config = useStore((s) => s.config)
  const cerradas = useStore((s) => s.jornadasCerradas)
  const hist = useHistory()
  const toast = useToast()

  const [modo, setModo] = useState<'dia' | 'semana'>(() => (sessionStorage.getItem('cq:modo') as 'dia' | 'semana') || 'dia')
  const [filtro, setFiltro] = useState<Filtro>('todas')
  const [q, setQ] = useState('')
  const [importar, setImportar] = useState(false)
  const [atajos, setAtajos] = useState(false)
  const [nueva, setNueva] = useState(false)
  const [confirmLlamar, setConfirmLlamar] = useState(false)
  const [tip, setTip] = useState(() => localStorage.getItem('cq:tip-tabla') !== 'visto')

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
    const test = FILTROS.find((x) => x.k === filtro)!.test
    const nq = normalizar(q)
    return delPeriodo.filter((f) => test(f) && (!nq || normalizar(`${f.paciente} ${f.especialidad} ${f.pabellon} ${f.telefono} ${f.comuna}`).includes(nq)))
  }, [delPeriodo, filtro, q])

  const conteo = (k: Filtro) => delPeriodo.filter(FILTROS.find((x) => x.k === k)!.test).length

  const porLlamar = delPeriodo.filter((f) => f.estadoContacto === 'pendiente' && f.estadoCirugia === 'programada')
  const llamables = porLlamar.filter((f) => !tieneErrores(problemas.get(f.id)))
  const conError = delPeriodo.filter((f) => tieneErrores(problemas.get(f.id))).length
  const confirmadas = conteo('confirmadas')
  const pabellones = new Set(delPeriodo.map((f) => f.pabellon).filter(Boolean)).size
  const revision = revisiones.find((r) => r.fecha === fecha)
  const cambiosTrasRevision = revision ? delPeriodo.some((f) => f.actualizado > revision.at) : false
  const cerrada = !semana && cerradas.includes(fecha)

  const onLlamar = (f: Fila) => {
    const r = llamar(f.id)
    toast(r.mensaje, { tone: r.ok ? 'ok' : 'bad' })
  }

  const columns = useMemo(
    () =>
      columnasTabla(semana, {
        onLlamar,
        onAvisar: (f) => {
          const r = avisarCambio(f.id)
          toast(r.mensaje, { tone: r.ok ? 'ok' : 'bad' })
        },
        onAbrir: (f) => abrirFila(f.id),
        intentosMax: config.maxIntentos,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [semana, config.maxIntentos],
  )

  const mover = (n: number) => setFecha(addDays(fecha, semana ? n * 7 : n))
  const rel = relativoDia(fecha)
  const etiqueta = semana ? `Semana del ${fromIso(lunes).getDate()} al ${fromIso(addDays(lunes, 4)).getDate()} de ${fechaLarga(addDays(lunes, 4)).split(' de ')[1]}` : fechaLarga(fecha)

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
    toast(ids.length === 1 ? 'Fila eliminada.' : `${ids.length} filas eliminadas.`, { tone: 'ok', action: { label: 'Deshacer', run: () => undo() } })
  }

  const setModoP = (m: 'dia' | 'semana') => {
    sessionStorage.setItem('cq:modo', m)
    setModo(m)
  }

  return (
    <div className="page page--fill">
      <header className="page-head">
        <div className="page-head__title">
          <h1>Tabla quirúrgica</h1>
          <p className="page-head__meta">
            {plural(delPeriodo.length, 'cirugía', 'cirugías')}
            {pabellones ? ` en ${plural(pabellones, 'pabellón', 'pabellones')}` : ''} · {confirmadas} confirmadas · corte de llamadas {config.corte}
          </p>
        </div>
        <div className="page-head__actions">
          <button className="btn" onClick={() => setNueva(true)}>
            <CalendarPlus size={16} aria-hidden /> Nueva tabla
          </button>
          <button className="btn" onClick={() => setImportar(true)}>
            <FileUp size={16} aria-hidden /> Importar CSV
          </button>
          <button className="btn btn--primary" disabled={!llamables.length || cerrada} onClick={() => setConfirmLlamar(true)}>
            <PhoneCall size={16} aria-hidden /> {llamables.length ? `Llamar a ${plural(llamables.length, 'paciente', 'pacientes')}` : 'Nadie por llamar'}
          </button>
        </div>
      </header>

      <div className="toolbar">
        <div className="datenav" role="group" aria-label="Elegir fecha">
          <button onClick={() => mover(-1)} aria-label={semana ? 'Semana anterior' : 'Día anterior'}>
            <ChevronLeft size={18} />
          </button>
          <label className="datenav__label">
            <CalendarDays size={16} aria-hidden className="muted" />
            <span>{etiqueta}</span>
            {!semana && rel && <span className="datenav__rel">{rel}</span>}
            <input type="date" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} aria-label="Ir a una fecha" />
          </label>
          <button onClick={() => mover(1)} aria-label={semana ? 'Semana siguiente' : 'Día siguiente'}>
            <ChevronRight size={18} />
          </button>
        </div>
        {fecha !== today() && (
          <button className="btn btn--quiet" onClick={() => setFecha(today())}>
            Hoy
          </button>
        )}
        <div className="seg" role="group" aria-label="Vista">
          <button aria-pressed={!semana} onClick={() => setModoP('dia')}>
            Día
          </button>
          <button aria-pressed={semana} onClick={() => setModoP('semana')}>
            Semana
          </button>
        </div>
        <div className="search">
          <Search size={16} aria-hidden />
          <input className="input" type="search" placeholder="Buscar paciente o teléfono" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar en la tabla" />
        </div>
        <span className="toolbar__spacer" />
        <div className="btn-group">
          <button className="btn btn--icon" onClick={() => undo()} disabled={!hist.canUndo} aria-label="Deshacer" title={hist.undoLabel ? `Deshacer: ${hist.undoLabel} (${MOD}+Z)` : 'Deshacer'}>
            <Undo2 size={17} />
          </button>
          <button className="btn btn--icon" onClick={() => redo()} disabled={!hist.canRedo} aria-label="Rehacer" title={hist.redoLabel ? `Rehacer: ${hist.redoLabel}` : 'Rehacer'}>
            <Redo2 size={17} />
          </button>
        </div>
        <button className="btn btn--icon" onClick={() => setAtajos(true)} aria-label="Atajos de teclado" title="Atajos de teclado">
          <Keyboard size={17} />
        </button>
        {!semana &&
          (revision && !cambiosTrasRevision ? (
            <span className="chip chip--ok" title={`Revisada a las ${horaDe(revision.at)}`}>
              <CheckCheck size={14} aria-hidden /> Revisada {horaDe(revision.at)}
            </span>
          ) : (
            <button className="btn" disabled={!delPeriodo.length || conError > 0} title={conError ? 'Corrige las filas con error antes de guardar' : undefined} onClick={() => (marcarRevisada(fecha, delPeriodo.length), toast('Versión diaria guardada como revisada.', { tone: 'ok' }))}>
              <CheckCheck size={16} aria-hidden /> {revision ? 'Guardar revisión de nuevo' : 'Marcar como revisada'}
            </button>
          ))}
      </div>

      <div className="filters" role="group" aria-label="Filtrar por estado">
        {FILTROS.map((f) => {
          const n = conteo(f.k)
          if (n === 0 && f.k !== 'todas' && filtro !== f.k) return null
          return (
            <button key={f.k} className="filter" aria-pressed={filtro === f.k} onClick={() => setFiltro(filtro === f.k && f.k !== 'todas' ? 'todas' : f.k)} style={{ '--_dot': f.dot } as React.CSSProperties}>
              {f.k !== 'todas' && <span className="filter__dot" />}
              {f.label}
              <span className="filter__n">{n}</span>
            </button>
          )
        })}
      </div>

      {cerrada && (
        <div className="banner banner--warn">
          <Ban size={18} aria-hidden />
          <span className="banner__text">Esta jornada está cerrada. Puedes revisar la tabla, pero no se harán más llamadas.</span>
        </div>
      )}

      {tip && !cerrada && (
        <div className="banner">
          <Lightbulb size={18} aria-hidden />
          <span className="banner__text">
            Funciona como Excel: haz clic en una celda y escribe. Usa <Kbd>Enter</Kbd> para editar, <Kbd>Tab</Kbd> para avanzar y {MOD}+<Kbd>V</Kbd> para pegar filas copiadas desde Excel.
          </span>
          <button
            className="btn btn--sm btn--quiet btn--icon"
            aria-label="Cerrar consejo"
            onClick={() => {
              localStorage.setItem('cq:tip-tabla', 'visto')
              setTip(false)
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      <Grid<Fila>
        id={semana ? 'tabla-semana' : 'tabla-dia'}
        ariaLabel={`Tabla quirúrgica: ${etiqueta}`}
        rows={visibles}
        columns={columns}
        rowId={(f) => f.id}
        problemas={(f) => problemas.get(f.id)}
        onCommit={editarFilas}
        onCreate={onCreate}
        onDelete={onDelete}
        newRow={() => nuevaFila({ fecha })}
        newRowLabel={visibles.length ? 'Escribe aquí para agregar una cirugía' : 'Escribe aquí la primera cirugía o pega desde Excel'}
        onOpenRow={(f) => abrirFila(f.id)}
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
          { label: 'Ver detalle', icon: <PanelRightOpen size={16} />, onSelect: () => abrirFila(f.id) },
          { label: f.intentos ? 'Llamar de nuevo' : 'Llamar ahora', icon: <Phone size={16} />, onSelect: () => onLlamar(f), disabled: f.estadoCirugia !== 'programada' || f.estadoContacto === 'llamando' },
          { label: 'Marcar cupo en riesgo', icon: <TriangleAlert size={16} />, onSelect: () => marcarEnRiesgo(f.id), disabled: f.estadoCupo !== 'asignado' || f.estadoCirugia !== 'programada' },
        ]}
        sumLabel={(k, t) => (k === 'duracion' ? `${t} min (${Math.floor(t / 60)} h ${t % 60} min)` : null)}
        footer={
          <>
            {conError > 0 && (
              <span className="status-pill status-pill--bad">
                {plural(conError, 'fila con error', 'filas con error')}
              </span>
            )}
            <span>
              <strong>{visibles.length}</strong> de {delPeriodo.length} filas
            </span>
          </>
        }
        empty={
          !delPeriodo.length ? (
            <div className="grid-empty">
              <h2>{semana ? 'Semana sin cirugías' : `${fechaLarga(fecha)} sin cirugías`}</h2>
              <p>Escribe en la primera fila como en Excel, pega filas copiadas desde tu planilla o importa un archivo CSV.</p>
              <button className="btn" onClick={() => setImportar(true)}>
                <FileUp size={16} aria-hidden /> Importar CSV
              </button>
            </div>
          ) : (
            <div className="grid-empty">
              <h2>Ninguna fila coincide</h2>
              <p>Cambia el filtro o la búsqueda para ver más cirugías.</p>
              <button className="btn" onClick={() => (setFiltro('todas'), setQ(''))}>
                Ver todas las cirugías
              </button>
            </div>
          )
        }
      />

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
          confirm={`Llamar a ${plural(llamables.length, 'paciente', 'pacientes')}`}
          onClose={() => setConfirmLlamar(false)}
          onConfirm={() => {
            const r = llamarVarias(llamables.map((f) => f.id))
            toast(`Llamando a ${plural(r.llamadas, 'paciente', 'pacientes')}, uno tras otro.`, { tone: 'ok' })
          }}
        >
          <p>
            El agente llamará a quienes están <strong>por llamar</strong> {semana ? 'esta semana' : `el ${fechaLarga(fecha).toLowerCase()}`}, con el guion de prueba: comprueba identidad, repite fecha, hora, lugar e indicaciones y registra lo que responden.
          </p>
          {porLlamar.length > llamables.length && (
            <div className="banner banner--warn">
              <TriangleAlert size={18} aria-hidden />
              <span className="banner__text">{plural(porLlamar.length - llamables.length, 'fila tiene', 'filas tienen')} datos con error y no se llamarán hasta corregirlas.</span>
            </div>
          )}
          <p className="muted" style={{ fontSize: 'var(--t-small)' }}>
            Sin contacto: reintenta cada {config.intervaloMin < 1 ? `${config.intervaloMin * 60} segundos` : `${config.intervaloMin} min`}, hasta {config.maxIntentos} intentos o la hora de corte ({config.corte}).
          </p>
        </Confirm>
      )}

      {atajos && <AtajosDialog onClose={() => setAtajos(false)} />}
      {nueva && <NuevaTablaDialog onClose={() => setNueva(false)} onCrear={(d, m) => (setFecha(d), setModoP(m), setFiltro('todas'), setNueva(false))} />}
    </div>
  )
}

function AtajosDialog({ onClose }: { onClose: () => void }) {
  const filas: [React.ReactNode, string][] = [
    [<>Escribir</>, 'Reemplaza el contenido de la celda'],
    [<Kbd>Enter</Kbd>, 'Editar la celda; al terminar, baja a la siguiente'],
    [<><Kbd>F2</Kbd> o doble clic</>, 'Editar sin borrar lo que hay'],
    [<Kbd>Tab</Kbd>, 'Guardar y pasar a la derecha'],
    [<Kbd>Esc</Kbd>, 'Cancelar la edición'],
    [<>Flechas</>, 'Moverse entre celdas'],
    [<><Kbd>Shift</Kbd> + flechas o arrastrar</>, 'Seleccionar varias celdas'],
    [<><Kbd>{MOD}</Kbd> + <Kbd>C</Kbd> / <Kbd>V</Kbd></>, 'Copiar y pegar, también desde y hacia Excel'],
    [<><Kbd>{MOD}</Kbd> + <Kbd>Z</Kbd></>, 'Deshacer el último cambio'],
    [<><Kbd>{MOD}</Kbd> + <Kbd>D</Kbd> o el cuadradito</>, 'Rellenar hacia abajo'],
    [<><Kbd>Supr</Kbd></>, 'Borrar el contenido de las celdas'],
    [<>Clic derecho</>, 'Insertar, duplicar o eliminar filas'],
  ]
  return (
    <Dialog title="Atajos de teclado" sub="La tabla se maneja igual que una planilla de Excel." onClose={onClose} width={560}>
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
      title="Nueva tabla quirúrgica"
      sub="Elige el día o la semana. La tabla se guarda sola desde la primera fila que escribas."
      onClose={onClose}
      width={460}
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
