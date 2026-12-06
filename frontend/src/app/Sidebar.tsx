import { useMemo } from 'react'
import { BellRing, ClipboardCheck, History, PanelLeftClose, PanelLeftOpen, Repeat2, Settings2, Sheet, ShieldCheck, Users } from 'lucide-react'
import { useNav, type Vista } from './nav'
import { useStore } from '../data/store'
import { HOSPITAL } from '../data/guion'
import { plural } from '../data/format'

export function Mark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M4 8.5h16M4 13h16M4 17.5h8M9.5 4.5v15" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <path d="m15 18 1.9 1.9L20.5 16" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function Sidebar({ compact, onToggle }: { compact: boolean; onToggle: () => void }) {
  const { vista, ir, setReglas, fecha } = useNav()
  const alertas = useStore((s) => s.alertas)
  const reemplazos = useStore((s) => s.reemplazos)
  const filas = useStore((s) => s.filas)

  const abiertas = alertas.filter((a) => a.estado === 'abierta' && filas.some((f) => f.id === a.filaId))
  const urgentes = abiertas.some((a) => a.prioridad === 'urgente')
  const casos = reemplazos.filter((r) => !['ratificado', 'cerrado_original'].includes(r.estado) && filas.some((f) => f.id === r.filaId)).length
  const porLlamar = useMemo(() => filas.filter((f) => f.fecha === fecha && f.estadoContacto === 'pendiente' && f.estadoCirugia === 'programada').length, [filas, fecha])

  const items: { v: Vista; label: string; icon: React.ReactNode; badge?: React.ReactNode }[] = [
    { v: 'tabla', label: 'Tabla quirúrgica', icon: <Sheet size={20} />, badge: porLlamar ? <span className="badge" title={`${porLlamar} por llamar`}>{porLlamar}</span> : null },
    { v: 'alertas', label: 'Alertas', icon: <BellRing size={20} />, badge: abiertas.length ? <span className={`badge${urgentes ? ' badge--alert' : ' badge--aqua'}`} title={plural(abiertas.length, 'abierta', 'abiertas')}>{abiertas.length}</span> : null },
    { v: 'reemplazos', label: 'Cupos y reemplazos', icon: <Repeat2 size={20} />, badge: casos ? <span className="badge badge--aqua" title={plural(casos, 'cupo en riesgo', 'cupos en riesgo')}>{casos}</span> : null },
    { v: 'preparados', label: 'Pacientes preparados', icon: <Users size={20} /> },
    { v: 'historial', label: 'Historial', icon: <History size={20} /> },
    { v: 'cierre', label: 'Cierre de jornada', icon: <ClipboardCheck size={20} /> },
  ]

  return (
    <nav className="sidebar" aria-label="Secciones del tablero">
      <div className="brand">
        <span className="brand__mark">
          <Mark />
        </span>
        <div className="brand__text">
          <div className="brand__name">Coordinación quirúrgica</div>
          <div className="brand__org">{HOSPITAL}</div>
        </div>
      </div>
      <div className="nav">
        {items.slice(0, 3).map((it) => (
          <button key={it.v} className="nav__item" aria-current={vista === it.v ? 'page' : undefined} onClick={() => ir(it.v)} title={compact ? it.label : undefined}>
            {it.icon}
            <span className="nav__label">{it.label}</span>
            {it.badge}
          </button>
        ))}
        <div className="nav__section">Datos y cierre</div>
        {items.slice(3).map((it) => (
          <button key={it.v} className="nav__item" aria-current={vista === it.v ? 'page' : undefined} onClick={() => ir(it.v)} title={compact ? it.label : undefined}>
            {it.icon}
            <span className="nav__label">{it.label}</span>
            {it.badge}
          </button>
        ))}
      </div>
      <div className="sidebar__foot">
        <div className="demo-note">
          <ShieldCheck size={16} aria-hidden />
          <span>Datos sintéticos y llamadas simuladas. Solo en este equipo, sin datos reales de pacientes.</span>
        </div>
        <button className="nav__item" onClick={() => setReglas(true)} title={compact ? 'Reglas de llamadas' : undefined}>
          <Settings2 size={20} />
          <span className="nav__label">Reglas de llamadas</span>
        </button>
        <button className="nav__item" onClick={onToggle} title={compact ? 'Expandir menú' : undefined} aria-label={compact ? 'Expandir menú' : 'Contraer menú'}>
          {compact ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
          <span className="nav__label">Contraer menú</span>
        </button>
      </div>
    </nav>
  )
}
