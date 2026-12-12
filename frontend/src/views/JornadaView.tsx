import { useCallback, useMemo, useState } from 'react'
import {
  BellRing,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  ClipboardCheck,
  Download,
  Lock,
  Megaphone,
  Search,
  TriangleAlert,
  Unlock,
} from 'lucide-react'
import { useNav } from '../app/nav'
import { useStore } from '../data/store'
import { EstadoFila } from '../components/Estado'
import { Grid, type GridColumn } from '../components/Grid'
import { Confirm, useToast } from '../components/ui'
import { cerrarJornada, marcarResultadoCirugia, reabrirJornada } from '../data/actions'
import { avisarCambio } from '../data/sim'
import { descargar } from '../data/csv'
import { addDays, fechaCorta, fechaLarga, horaSegDe, isoDate, minutos, normalizar, plural, relativoDia } from '../data/format'
import type { Evento, TipoEvento } from '../data/types'

type Modo = 'cierre' | 'historial'

const TIPOS: { k: TipoEvento | 'todos'; label: string }[] = [
  { k: 'todos', label: 'Todo' },
  { k: 'llamada', label: 'Llamadas' },
  { k: 'decision', label: 'Decisiones' },
  { k: 'alerta', label: 'Alertas' },
  { k: 'cambio', label: 'Cambios' },
  { k: 'importacion', label: 'Importaciones' },
]

const ETIQUETA: Record<TipoEvento, string> = {
  llamada: 'Llamada',
  decision: 'Decisión',
  alerta: 'Alerta',
  cambio: 'Cambio',
  importacion: 'Importación',
  sistema: 'Sistema',
}

/** Cierre e historial de la jornada en una sola vista. */
export function JornadaView() {
  const { fecha, setFecha, ir } = useNav()
  const filas = useStore((s) => s.filas)
  const toast = useToast()
  const [modo, setModo] = useState<Modo>(() => (location.hash.includes('historial') ? 'historial' : 'cierre'))
  const [confirmar, setConfirmar] = useState(false)
  const cerradas = useStore((s) => s.jornadasCerradas)
  const cerrada = cerradas.includes(fecha)
  const datos = useCierre(fecha)
  const historial = useHistorial()

  /** Abre la fila en el tablero, en su día, con la consola de Eloísa. */
  const abrirFila = useCallback(
    (filaId: string) => {
      const f = filas.find((x) => x.id === filaId)
      if (!f) return
      if (f.fecha && f.fecha !== fecha) setFecha(f.fecha)
      ir('tablero', { filaId, panelTab: 'vivo' })
    },
    [filas, fecha, setFecha, ir],
  )

  const rel = relativoDia(fecha)

  return (
    <div data-shift={modo} className={modo === 'historial' ? 'page page--fill' : 'page'}>
      <header className="page-head">
        <div className="page-head__title">
          <h1>Jornada</h1>
        </div>
        <div className="page-head__actions">
          <div className="seg" role="group" aria-label="Ver">
            <button aria-pressed={modo === 'cierre'} onClick={() => setModo('cierre')}>
              Cierre
            </button>
            <button aria-pressed={modo === 'historial'} onClick={() => setModo('historial')}>
              Historial
            </button>
          </div>
          {modo === 'cierre' && (
            <div className="datenav" role="group" aria-label="Elegir fecha">
              <button onClick={() => setFecha(addDays(fecha, -1))} aria-label="Día anterior">
                <ChevronLeft size={18} />
              </button>
              <label className="datenav__label">
                <CalendarDays size={16} aria-hidden className="muted" />
                <span>{fechaLarga(fecha)}</span>
                {rel && <span className="datenav__rel">{rel}</span>}
                <input type="date" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} aria-label="Ir a una fecha" />
              </label>
              <button onClick={() => setFecha(addDays(fecha, 1))} aria-label="Día siguiente">
                <ChevronRight size={18} />
              </button>
            </div>
          )}
          {modo === 'historial' ? (
            <button className="btn" onClick={historial.exportar}>
              <Download size={16} aria-hidden /> Exportar CSV
            </button>
          ) : cerrada ? (
            <button className="btn" onClick={() => reabrirJornada(fecha)}>
              <Unlock size={16} aria-hidden /> Reabrir
            </button>
          ) : (
            <button className="btn btn--primary" disabled={!datos.delDia.length} onClick={() => setConfirmar(true)}>
              <Lock size={16} aria-hidden /> Cerrar jornada
            </button>
          )}
        </div>
      </header>

      {modo === 'cierre' ? <Cierre datos={datos} cerrada={cerrada} abrirFila={abrirFila} /> : <Historial h={historial} abrirFila={abrirFila} />}

      {confirmar && (
        <Confirm
          title={`¿Cerrar la jornada del ${fechaLarga(fecha).toLowerCase()}?`}
          confirm="Cerrar jornada"
          onClose={() => setConfirmar(false)}
          onConfirm={() => {
            cerrarJornada(fecha, datos.resumen)
            toast('Jornada cerrada. El resumen quedó en el historial.', { tone: 'ok' })
          }}
        >
          <p>{datos.resumen}</p>
          {datos.pendientes > 0 && (
            <div className="banner banner--warn">
              <TriangleAlert size={18} aria-hidden />
              <span className="banner__text">
                Quedan {plural(datos.pendientes, 'tarea pendiente', 'tareas pendientes')}. Puedes reabrir después.
              </span>
            </div>
          )}
        </Confirm>
      )}
    </div>
  )
}

// ---------- Cierre ----------

function useCierre(fecha: string) {
  const filas = useStore((s) => s.filas)
  const alertas = useStore((s) => s.alertas)
  const reemplazos = useStore((s) => s.reemplazos)

  return useMemo(() => {
    const delDia = filas
      .filter((f) => f.fecha === fecha)
      .sort((a, b) =>
        a.pabellon === b.pabellon ? minutos(a.hora || '00:00') - minutos(b.hora || '00:00') : a.pabellon.localeCompare(b.pabellon),
      )
    const ids = new Set(delDia.map((f) => f.id))
    const confirmadas = delDia.filter((f) => f.estadoContacto === 'confirmada' && f.estadoCirugia !== 'suspendida').length
    const noConfirmadas = delDia.filter((f) => f.estadoContacto === 'no_confirmada').length
    const reasignadas = delDia.filter((f) => f.estadoCupo === 'reasignado').length
    const suspendidas = delDia.filter((f) => f.estadoCirugia === 'suspendida').length
    const realizadas = delDia.filter((f) => f.estadoCirugia === 'realizada').length
    const alertasDia = alertas.filter((a) => ids.has(a.filaId))
    const alertasAbiertas = alertasDia.filter((a) => a.estado === 'abierta')
    const avisos = delDia.filter((f) => f.avisoCambio === 'pendiente')
    const enRiesgo = reemplazos.filter((r) => ids.has(r.filaId) && !['ratificado', 'cerrado_original'].includes(r.estado))
    const sinResultado = delDia.filter((f) => f.estadoCirugia === 'programada')
    const reagendar = [
      ...delDia.filter((f) => f.original).map((f) => ({ nombre: f.original!.paciente, motivo: `Cupo de las ${f.hora} reasignado` })),
      ...delDia
        .filter((f) => f.estadoCirugia === 'suspendida')
        .map((f) => ({ nombre: f.paciente, motivo: `Suspendida (${f.hora}, ${f.pabellon})` })),
    ]
    const resumen = `${plural(confirmadas, 'confirmada', 'confirmadas')}, ${plural(alertasDia.length, 'alerta', 'alertas')}, ${plural(noConfirmadas, 'no confirmada', 'no confirmadas')}, ${plural(reasignadas, 'cupo reasignado', 'cupos reasignados')}, ${plural(realizadas, 'realizada', 'realizadas')} y ${plural(suspendidas, 'suspendida', 'suspendidas')}.`
    const pendientes = avisos.length + alertasAbiertas.length + enRiesgo.length + sinResultado.length
    return {
      delDia,
      confirmadas,
      noConfirmadas,
      reasignadas,
      suspendidas,
      realizadas,
      alertasDia,
      alertasAbiertas,
      avisos,
      enRiesgo,
      sinResultado,
      reagendar,
      resumen,
      pendientes,
    }
  }, [filas, alertas, reemplazos, fecha])
}

function Cierre({ datos: d, cerrada, abrirFila }: { datos: ReturnType<typeof useCierre>; cerrada: boolean; abrirFila: (id: string) => void }) {
  const { ir } = useNav()
  const toast = useToast()

  const [pending, setPending] = useState(false)
  const completed = d.delDia.length - d.sinResultado.length
  return (
    <>
      {cerrada && (
        <div className="banner">
          <ClipboardCheck size={18} aria-hidden />
          <span className="banner__text">
            <strong>Jornada cerrada.</strong> {d.resumen}
          </span>
        </div>
      )}

      <div className="closure-track">
        <div>
          <strong>Resultados registrados</strong>
          <span>
            {completed} de {d.delDia.length}
          </span>
        </div>
        <progress aria-label="Resultados registrados" max={d.delDia.length || 1} value={completed} />
      </div>
      <div className="shift-summary" role="group" aria-label="Resumen de la jornada">
        <span>
          <strong>
            {d.confirmadas} de {d.delDia.length}
          </strong>{' '}
          confirmadas
        </span>
        <span>
          <strong>{d.alertasDia.length}</strong> alertas ({d.alertasAbiertas.length} abiertas)
        </span>
        <span>
          <strong>{d.noConfirmadas}</strong> sin confirmar
        </span>
        <span>
          <strong>{d.reasignadas}</strong> recuperadas
        </span>
        <span>
          <strong>{d.suspendidas}</strong> suspendidas
        </span>
        <span>
          <strong>{d.realizadas}</strong> realizadas
        </span>
      </div>

      <div className="cierre">
        <section className="panel" aria-labelledby="cierre-resultados">
          <div className="panel__head">
            <h2 id="cierre-resultados">Resultados</h2>
            <label className="only-pending">
              <input type="checkbox" checked={pending} onChange={(e) => setPending(e.target.checked)} />
              Solo pendientes
            </label>
            <span className="muted" style={{ fontSize: 'var(--t-small)' }}>
              {d.sinResultado.length ? (
                <>
                  <span className="tnum">{d.sinResultado.length}</span> sin marcar
                </>
              ) : (
                'Todas marcadas'
              )}
            </span>
          </div>
          {d.delDia.length === 0 ? (
            <div className="empty">
              <span className="empty__icon">
                <CalendarClock size={26} aria-hidden />
              </span>
              <h3>Sin cirugías este día</h3>
              <button className="btn" onClick={() => ir('tablero')}>
                Ir al tablero
              </button>
            </div>
          ) : (
            <ul className="outcomes">
              {pending && !d.sinResultado.length && <li className="empty">Todos los resultados están registrados.</li>}
              {(pending ? d.sinResultado : d.delDia).map((f) => (
                <li key={f.id} className="outcome">
                  <span className="outcome__time tnum">
                    <strong>{f.hora}</strong>
                    <span>{f.pabellon.replace('Pabellón ', 'P. ')}</span>
                  </span>
                  <button className="outcome__who" onClick={() => abrirFila(f.id)}>
                    <strong>{f.paciente}</strong>
                    <span className="muted">
                      {f.especialidad}
                      {f.original ? ` · reemplaza a ${f.original.paciente}` : ''}
                    </span>
                  </button>
                  <EstadoFila f={f} />
                  <div className="seg seg--sm" role="radiogroup" aria-label={`Resultado de ${f.paciente}`}>
                    <button
                      role="radio"
                      aria-checked={f.estadoCirugia === 'programada'}
                      disabled={cerrada}
                      onClick={() => marcarResultadoCirugia(f.id, 'programada')}
                    >
                      Pendiente
                    </button>
                    <button
                      role="radio"
                      aria-checked={f.estadoCirugia === 'realizada'}
                      disabled={cerrada}
                      onClick={() => marcarResultadoCirugia(f.id, 'realizada')}
                    >
                      Realizada
                    </button>
                    <button
                      role="radio"
                      aria-checked={f.estadoCirugia === 'suspendida'}
                      disabled={cerrada}
                      onClick={() => marcarResultadoCirugia(f.id, 'suspendida')}
                    >
                      Suspendida
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="cierre__side">
          <section className="panel" aria-labelledby="cierre-checklist">
            <div className="panel__head">
              <h2 id="cierre-checklist">Antes de cerrar</h2>
              {d.pendientes === 0 && d.delDia.length > 0 && (
                <span className="chip chip--ok">
                  <CircleCheck size={14} aria-hidden /> Todo listo
                </span>
              )}
            </div>
            <ul className="checklist">
              <li className={d.avisos.length ? '' : 'is-done'}>
                {d.avisos.length ? <Megaphone size={18} aria-hidden /> : <CheckCircle2 size={18} aria-hidden />}
                <span>
                  <strong>
                    {d.avisos.length
                      ? plural(d.avisos.length, 'aviso de cambio pendiente', 'avisos de cambio pendientes')
                      : 'Avisos de cambio hechos'}
                  </strong>
                </span>
                {d.avisos.length > 0 && (
                  <button
                    className="btn btn--sm"
                    onClick={() => {
                      d.avisos.forEach((f, i) => setTimeout(() => avisarCambio(f.id), i * 900))
                      toast(`Eloísa avisa el cambio a ${plural(d.avisos.length, 'persona', 'personas')}.`, { tone: 'ok' })
                    }}
                  >
                    Avisar (<span className="tnum">{d.avisos.length}</span>)
                  </button>
                )}
              </li>
              <li className={d.alertasAbiertas.length ? '' : 'is-done'}>
                {d.alertasAbiertas.length ? <BellRing size={18} aria-hidden /> : <CheckCircle2 size={18} aria-hidden />}
                <span>
                  <strong>
                    {d.alertasAbiertas.length
                      ? plural(d.alertasAbiertas.length, 'alerta sin resolver', 'alertas sin resolver')
                      : 'Alertas resueltas'}
                  </strong>
                </span>
                {d.alertasAbiertas.length > 0 && (
                  <button className="btn btn--sm" onClick={() => ir('tabla_completa', { panelTab: 'decisiones' })}>
                    Revisar
                  </button>
                )}
              </li>
              <li className={d.enRiesgo.length ? '' : 'is-done'}>
                {d.enRiesgo.length ? <TriangleAlert size={18} aria-hidden /> : <CheckCircle2 size={18} aria-hidden />}
                <span>
                  <strong>{d.enRiesgo.length ? plural(d.enRiesgo.length, 'cupo en riesgo', 'cupos en riesgo') : 'Sin cupos en riesgo'}</strong>
                </span>
                {d.enRiesgo.length > 0 && (
                  <button className="btn btn--sm" onClick={() => abrirFila(d.enRiesgo[0].filaId)}>
                    Resolver
                  </button>
                )}
              </li>
              <li className={d.sinResultado.length ? '' : 'is-done'}>
                {d.sinResultado.length ? <ClipboardCheck size={18} aria-hidden /> : <CheckCircle2 size={18} aria-hidden />}
                <span>
                  <strong>
                    {d.sinResultado.length
                      ? plural(d.sinResultado.length, 'cirugía sin resultado', 'cirugías sin resultado')
                      : 'Resultados marcados'}
                  </strong>
                </span>
              </li>
            </ul>

            {d.reagendar.length > 0 && (
              <>
                <div className="panel__head" style={{ borderTop: '1px solid var(--line)', borderBottom: 0, paddingBottom: 0 }}>
                  <h3 id="cierre-reagendar">Para reagendar</h3>
                  <span className="badge">{d.reagendar.length}</span>
                </div>
                <ul className="reagendar" aria-labelledby="cierre-reagendar">
                  {d.reagendar.map((p, i) => (
                    <li key={i}>
                      <strong>{p.nombre}</strong>
                      <span className="muted">{p.motivo}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </aside>
      </div>
    </>
  )
}

// ---------- Historial ----------

function useHistorial() {
  const eventos = useStore((s) => s.eventos)
  const filas = useStore((s) => s.filas)
  const toast = useToast()
  const [tipo, setTipo] = useState<TipoEvento | 'todos'>('todos')
  const [q, setQ] = useState('')

  const nombreFila = useMemo(() => new Map(filas.map((f) => [f.id, `${f.hora} · ${f.pabellon}`])), [filas])
  const lista = useMemo(() => {
    const nq = normalizar(q)
    return eventos.filter((e) => (tipo === 'todos' || e.tipo === tipo) && (!nq || normalizar(e.texto).includes(nq))).reverse()
  }, [eventos, tipo, q])

  const exportar = () => {
    const rows = [
      ['fecha', 'hora', 'tipo', 'quien', 'cupo', 'detalle'],
      ...lista.map((e) => [
        fechaCorta(isoDate(new Date(e.at))),
        horaSegDe(e.at),
        ETIQUETA[e.tipo],
        e.actor,
        e.filaId ? (nombreFila.get(e.filaId) ?? '') : '',
        e.texto,
      ]),
    ]
    descargar(`historial_${isoDate(new Date())}.csv`, rows)
    toast('Historial descargado como CSV.', { tone: 'ok' })
  }

  return { eventos, lista, tipo, setTipo, q, setQ, nombreFila, exportar }
}

function Historial({ h, abrirFila }: { h: ReturnType<typeof useHistorial>; abrirFila: (id: string) => void }) {
  const toast = useToast()
  const { nombreFila } = h

  const columns: GridColumn<Evento>[] = useMemo(
    () => [
      {
        key: 'fecha',
        title: 'Fecha',
        width: 112,
        align: 'right',
        mono: true,
        get: (e) => fechaCorta(isoDate(new Date(e.at))),
        sortValue: (e) => e.at,
      },
      { key: 'hora', title: 'Hora', width: 96, align: 'right', mono: true, get: (e) => horaSegDe(e.at), sortValue: (e) => e.at },
      {
        key: 'tipo',
        title: 'Tipo',
        width: 116,
        get: (e) => ETIQUETA[e.tipo],
        display: (e) => <span className={`ev-tag ev-tag--${e.tipo}`}>{ETIQUETA[e.tipo]}</span>,
      },
      { key: 'actor', title: 'Quién', width: 124, get: (e) => e.actor },
      {
        key: 'cupo',
        title: 'Cupo',
        width: 156,
        get: (e) => (e.filaId ? (nombreFila.get(e.filaId) ?? 'Fila eliminada') : '—'),
        activate: (e) => e.filaId && nombreFila.has(e.filaId) && abrirFila(e.filaId),
      },
      { key: 'texto', title: 'Detalle', width: 380, minWidth: 240, flex: true, get: (e) => e.texto },
    ],
    [nombreFila, abrirFila],
  )

  return (
    <>
      <div className="toolbar">
        <div className="filters" role="group" aria-label="Filtrar por tipo">
          {TIPOS.map((t) => (
            <button key={t.k} className="filter" aria-pressed={h.tipo === t.k} onClick={() => h.setTipo(t.k)}>
              {t.label}
              <span className="filter__n">{t.k === 'todos' ? h.eventos.length : h.eventos.filter((e) => e.tipo === t.k).length}</span>
            </button>
          ))}
        </div>
        <span className="toolbar__spacer" />
        <div className="search">
          <Search size={16} aria-hidden />
          <input
            className="input"
            type="search"
            placeholder="Buscar"
            value={h.q}
            onChange={(e) => h.setQ(e.target.value)}
            aria-label="Buscar en el historial"
          />
        </div>
      </div>
      <Grid<Evento>
        id="historial"
        ariaLabel="Historial de la jornada"
        rows={h.lista}
        columns={columns}
        rowId={(e) => e.id}
        onOpenRow={(e) => e.filaId && nombreFila.has(e.filaId) && abrirFila(e.filaId)}
        onNotice={(m, tone) => toast(m, { tone: tone === 'bad' ? 'bad' : 'ok' })}
        footer={
          <span>
            <strong>{h.lista.length}</strong> eventos
          </span>
        }
      />
    </>
  )
}
