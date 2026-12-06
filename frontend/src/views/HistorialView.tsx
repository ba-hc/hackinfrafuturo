import { useMemo, useState } from 'react'
import { Download, Search } from 'lucide-react'
import { Grid, type GridColumn } from '../components/Grid'
import { useNav } from '../app/nav'
import { useStore } from '../data/store'
import { descargar } from '../data/csv'
import { fechaCorta, horaSegDe, isoDate, normalizar } from '../data/format'
import type { Evento, TipoEvento } from '../data/types'
import { MOD, useToast } from '../components/ui'

const TIPOS: { k: TipoEvento | 'todos'; label: string }[] = [
  { k: 'todos', label: 'Todo' },
  { k: 'llamada', label: 'Llamadas' },
  { k: 'decision', label: 'Decisiones' },
  { k: 'alerta', label: 'Alertas' },
  { k: 'cambio', label: 'Cambios en la tabla' },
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

export function HistorialView() {
  const eventos = useStore((s) => s.eventos)
  const filas = useStore((s) => s.filas)
  const { abrirFila } = useNav()
  const toast = useToast()
  const [tipo, setTipo] = useState<TipoEvento | 'todos'>('todos')
  const [q, setQ] = useState('')

  const nombreFila = useMemo(() => new Map(filas.map((f) => [f.id, `${f.hora} · ${f.pabellon}`])), [filas])

  const lista = useMemo(() => {
    const nq = normalizar(q)
    return eventos
      .filter((e) => (tipo === 'todos' || e.tipo === tipo) && (!nq || normalizar(e.texto).includes(nq)))
      .slice()
      .reverse()
  }, [eventos, tipo, q])

  const columns: GridColumn<Evento>[] = useMemo(
    () => [
      { key: 'fecha', title: 'Fecha', width: 112, align: 'right', get: (e) => fechaCorta(isoDate(new Date(e.at))), sortValue: (e) => e.at },
      { key: 'hora', title: 'Hora', width: 96, align: 'right', get: (e) => horaSegDe(e.at), sortValue: (e) => e.at },
      {
        key: 'tipo',
        title: 'Tipo',
        width: 116,
        get: (e) => ETIQUETA[e.tipo],
        display: (e) => <span className={`ev-tag ev-tag--${e.tipo}`}>{ETIQUETA[e.tipo]}</span>,
      },
      { key: 'actor', title: 'Quién', width: 124, get: (e) => e.actor },
      { key: 'cupo', title: 'Cupo', width: 156, get: (e) => (e.filaId ? (nombreFila.get(e.filaId) ?? 'Fila eliminada') : '—'), activate: (e) => e.filaId && nombreFila.has(e.filaId) && abrirFila(e.filaId) },
      { key: 'texto', title: 'Detalle', width: 380, minWidth: 240, flex: true, get: (e) => e.texto },
    ],
    [nombreFila, abrirFila],
  )

  const exportar = () => {
    const rows = [['fecha', 'hora', 'tipo', 'quien', 'cupo', 'detalle'], ...lista.map((e) => [fechaCorta(isoDate(new Date(e.at))), horaSegDe(e.at), ETIQUETA[e.tipo], e.actor, e.filaId ? (nombreFila.get(e.filaId) ?? '') : '', e.texto])]
    descargar(`historial_${isoDate(new Date())}.csv`, rows)
    toast('Historial descargado como CSV.', { tone: 'ok' })
  }

  return (
    <div className="page page--fill">
      <header className="page-head">
        <div className="page-head__title">
          <h1>Historial</h1>
          <p className="page-head__meta">Cada llamada, cambio y decisión, con hora y responsable. Solo lectura: copia filas a Excel con {MOD}+C.</p>
        </div>
        <div className="page-head__actions">
          <button className="btn" onClick={exportar}>
            <Download size={16} aria-hidden /> Descargar CSV
          </button>
        </div>
      </header>
      <div className="toolbar">
        <div className="filters" role="group" aria-label="Filtrar por tipo">
          {TIPOS.map((t) => (
            <button key={t.k} className="filter" aria-pressed={tipo === t.k} onClick={() => setTipo(t.k)}>
              {t.label}
              <span className="filter__n">{t.k === 'todos' ? eventos.length : eventos.filter((e) => e.tipo === t.k).length}</span>
            </button>
          ))}
        </div>
        <span className="toolbar__spacer" />
        <div className="search">
          <Search size={16} aria-hidden />
          <input className="input" type="search" placeholder="Buscar en el historial" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar en el historial" />
        </div>
      </div>
      <Grid<Evento>
        id="historial"
        ariaLabel="Historial de la jornada"
        rows={lista}
        columns={columns}
        rowId={(e) => e.id}
        onOpenRow={(e) => e.filaId && nombreFila.has(e.filaId) && abrirFila(e.filaId)}
        onNotice={(m, tone) => toast(m, { tone: tone === 'bad' ? 'bad' : 'ok' })}
        footer={
          <span>
            <strong>{lista.length}</strong> eventos
          </span>
        }
      />
    </div>
  )
}
