import type { ReactNode } from 'react'
import {
  AlertTriangle,
  CalendarX2,
  CheckCircle2,
  CircleDashed,
  CircleHelp,
  Clock,
  PhoneMissed,
  Repeat2,
  RotateCw,
  ShieldAlert,
  XCircle,
  Ban,
  CircleCheckBig,
} from 'lucide-react'
import type { Alerta, EstadoContacto, Fila, RespuestaSondeo } from '../data/types'
import { horaDe } from '../data/format'

type Tono = 'ok' | 'warn' | 'bad' | 'info' | 'idle' | 'severe' | 'polling'

/** Punto de presencia: solo durante una llamada activa y siempre junto a texto visible. */
const presencia = <span className="eloisa-presence-dot" data-active="true" aria-hidden="true" />

export const CONTACTO: Record<EstadoContacto, { label: string; tono: Tono; icon: ReactNode; dot: string }> = {
  pendiente: { label: 'Por llamar', tono: 'idle', icon: <CircleDashed size={14} aria-hidden />, dot: 'var(--faint)' },
  llamando: { label: 'En llamada', tono: 'info', icon: presencia, dot: 'var(--aqua-500)' },
  reintento: { label: 'Reintento', tono: 'warn', icon: <RotateCw size={14} aria-hidden />, dot: 'var(--warn-dot)' },
  confirmada: { label: 'Confirmada', tono: 'ok', icon: <CheckCircle2 size={14} aria-hidden />, dot: 'var(--ok-dot)' },
  posterga: { label: 'Posterga', tono: 'warn', icon: <CalendarX2 size={14} aria-hidden />, dot: 'var(--warn-dot)' },
  rechaza: { label: 'Duda', tono: 'bad', icon: <XCircle size={14} aria-hidden />, dot: 'var(--bad-dot)' },
  alerta: { label: 'Alerta', tono: 'warn', icon: <AlertTriangle size={14} aria-hidden />, dot: 'var(--warn-dot)' },
  riesgo_grave: { label: 'Urgente', tono: 'severe', icon: <ShieldAlert size={14} aria-hidden />, dot: 'var(--bad-ink)' },
  no_confirmada: { label: 'Sin contacto', tono: 'idle', icon: <PhoneMissed size={14} aria-hidden />, dot: 'var(--ink-2)' },
  revision: { label: 'Revisar', tono: 'warn', icon: <CircleHelp size={14} aria-hidden />, dot: 'var(--warn-dot)' },
}

export function Chip({ tono, icon, children, title }: { tono: Tono; icon?: ReactNode; children: ReactNode; title?: string }) {
  return (
    <span className={`chip${tono === 'idle' ? '' : ` chip--${tono}`}`} title={title}>
      {icon}
      {children}
    </span>
  )
}

/** Estado visible de una fila: la cirugía y el cupo mandan sobre el contacto. */
export function EstadoFila({ f }: { f: Fila }) {
  if (f.estadoCirugia === 'realizada') return <Chip tono="ok" icon={<CircleCheckBig size={14} aria-hidden />}>Realizada</Chip>
  if (f.estadoCirugia === 'suspendida') return <Chip tono="bad" icon={<Ban size={14} aria-hidden />}>Suspendida</Chip>
  if (f.estadoCupo === 'reasignado' && f.estadoContacto === 'confirmada') return <Chip tono="ok" icon={<Repeat2 size={14} aria-hidden />}>Recuperado</Chip>
  const e = CONTACTO[f.estadoContacto]
  return (
    <Chip tono={e.tono} icon={e.icon}>
      {textoEstadoFila(f)}
    </Chip>
  )
}

export function textoEstadoFila(f: Fila): string {
  if (f.estadoCirugia === 'realizada') return 'Realizada'
  if (f.estadoCirugia === 'suspendida') return 'Suspendida'
  if (f.estadoCupo === 'reasignado' && f.estadoContacto === 'confirmada') return 'Recuperado'
  if (f.estadoContacto === 'reintento' && f.proximoIntento) return `Reintento ${horaDe(f.proximoIntento)}`
  return CONTACTO[f.estadoContacto].label
}

export const TIPO_ALERTA: Record<Alerta['tipo'], { label: string; tono: Tono; icon: ReactNode }> = {
  riesgo_grave: { label: 'Riesgo grave', tono: 'severe', icon: <ShieldAlert size={14} aria-hidden /> },
  alerta: { label: 'Alerta clínica', tono: 'bad', icon: <AlertTriangle size={14} aria-hidden /> },
  rechaza: { label: 'Rechaza o duda', tono: 'bad', icon: <XCircle size={14} aria-hidden /> },
  posterga: { label: 'Posterga', tono: 'warn', icon: <CalendarX2 size={14} aria-hidden /> },
  no_confirmada: { label: 'No confirmada', tono: 'idle', icon: <PhoneMissed size={14} aria-hidden /> },
  incierto: { label: 'Intento incierto', tono: 'warn', icon: <CircleHelp size={14} aria-hidden /> },
  original_reaparece: { label: 'Original reaparece', tono: 'info', icon: <Repeat2 size={14} aria-hidden /> },
}

export const SONDEO: Record<RespuestaSondeo, { label: string; tono: Tono; icon: ReactNode }> = {
  pendiente: { label: 'Pendiente', tono: 'idle', icon: <Clock size={14} aria-hidden /> },
  llamando: { label: 'Llamando', tono: 'polling', icon: presencia },
  disponible: { label: 'Disponible', tono: 'ok', icon: <CheckCircle2 size={14} aria-hidden /> },
  condicion: { label: 'Condición', tono: 'warn', icon: <CircleHelp size={14} aria-hidden /> },
  no_disponible: { label: 'No disp.', tono: 'bad', icon: <XCircle size={14} aria-hidden /> },
  sin_contacto: { label: 'Sin contacto', tono: 'idle', icon: <PhoneMissed size={14} aria-hidden /> },
}
