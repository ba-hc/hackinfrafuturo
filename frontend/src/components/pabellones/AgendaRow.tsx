import { useId, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import {
  AlertTriangle,
  ArrowRightLeft,
  Ban,
  CalendarX2,
  CheckCircle2,
  ChevronDown,
  CircleCheckBig,
  CircleDashed,
  CircleHelp,
  Clock,
  Phone,
  PhoneMissed,
  RotateCw,
  ShieldAlert,
  ChevronRight,
  XCircle,
  type LucideIcon,
} from 'lucide-react'
import type { Candidato, Estado, EstadoContacto, Fila, Reemplazo, RespuestaSondeo } from '../../data/types'
import { elegibilidad } from '../../data/actions'
import { compatibilidadCandidato, sondear } from '../../data/sim'
import { duracionTexto, horaDe, nombreCorto, plural } from '../../data/format'
import { useToast } from '../ui'
import { cn } from '../../lib/utils'

/** Curva de salida del sistema (DESIGN.md · motion.ease). */
export const EASE_OUT = [0.22, 1, 0.36, 1] as const

/** 'Pabellón 2' → 'Pab. 2'; 'Pabellón CMA' → 'Pab. CMA'. */
export function pabCorto(pabellon: string): string {
  const m = pabellon.trim().match(/^pabell[oó]n\s+(.+)$/i)
  if (m) return `Pab. ${m[1]}`
  return pabellon.trim() || 'Sin pabellón'
}

const CONTACTO_EN_RIESGO: readonly EstadoContacto[] = ['alerta', 'riesgo_grave', 'posterga', 'no_confirmada']

/** Cupo en riesgo: lo marca el cupo o un resultado de contacto que lo amenaza. */
export function enRiesgo(f: Fila): boolean {
  if (f.estadoCirugia === 'realizada' || f.estadoCupo === 'reasignado') return false
  return f.estadoCupo === 'en_riesgo' || CONTACTO_EN_RIESGO.includes(f.estadoContacto)
}

/** Caso de reemplazo que sigue abierto para el cupo (ni ratificado ni cerrado por el original). */
export function reemplazoVigente(filaId: string, reemplazos: Reemplazo[]): Reemplazo | undefined {
  return reemplazos.find((r) => r.filaId === filaId && r.estado !== 'ratificado' && r.estado !== 'cerrado_original')
}

/** Tiempo de pabellón asegurado por el cupo: confirmado por su paciente o rescatado con un reemplazo. */
export interface CupoProtegido {
  tipo: 'protegido' | 'rescatado'
  /** Minutos de pabellón del cupo; null si la tabla no trae duración. */
  minutos: number | null
}

export function cupoProtegido(f: Fila): CupoProtegido | null {
  if (f.estadoCirugia !== 'programada' || enRiesgo(f)) return null
  if (f.estadoCupo === 'reasignado') return { tipo: 'rescatado', minutos: f.duracion }
  if (f.estadoContacto === 'confirmada') return { tipo: 'protegido', minutos: f.duracion }
  return null
}

// ---------- Tono y estado visible ----------

type Tono = 'neutro' | 'ok' | 'llamada' | 'riesgo' | 'grave'

const TONO = {
  neutro: { chip: 'text-[#5A534C]', bloque: 'border-[#D6CCC1]' },
  ok: { chip: 'bg-[#EAF3EE] text-[#2F6B4E]', bloque: 'border-[#BFDCCB]' },
  llamada: { chip: 'bg-white text-[#B0502C] border border-[#D97757]', bloque: 'border-[#D97757]' },
  riesgo: { chip: 'bg-[#FCF4D4] text-[#7A5506]', bloque: 'border-[#A87C00]' },
  grave: { chip: 'bg-[#FCF0F3] text-[#B42345]', bloque: 'border-[#B42345]' },
} satisfies Record<Tono, { chip: string; bloque: string }>

const icono = (I: LucideIcon) => <I size={14} strokeWidth={2} aria-hidden />

/** Pulso de presencia del sistema: solo durante una llamada activa y junto a texto visible. */
const pulso = <span className="eloisa-presence-dot" data-active="true" aria-hidden="true" />

interface EstadoPase {
  tono: Tono
  label: string
  icon: ReactNode
}

export function estadoPase(f: Fila): EstadoPase {
  if (f.estadoCirugia === 'realizada') return { tono: 'ok', label: 'Realizada', icon: icono(CircleCheckBig) }
  if (f.estadoCirugia === 'suspendida') return { tono: 'grave', label: 'Suspendida', icon: icono(Ban) }

  let base: EstadoPase
  switch (f.estadoContacto) {
    case 'riesgo_grave':
      return { tono: 'grave', label: 'Riesgo grave', icon: icono(ShieldAlert) }
    case 'llamando':
      return { tono: 'llamada', label: 'En llamada', icon: pulso }
    case 'alerta':
      return { tono: 'riesgo', label: 'Alerta clínica', icon: icono(AlertTriangle) }
    case 'posterga':
      return { tono: 'riesgo', label: 'Posterga', icon: icono(CalendarX2) }
    case 'no_confirmada':
      return { tono: 'riesgo', label: 'Sin confirmar', icon: icono(PhoneMissed) }
    case 'rechaza':
      return { tono: 'riesgo', label: 'Pide revisión', icon: icono(CircleHelp) }
    case 'revision':
      return { tono: 'riesgo', label: 'Revisar intento', icon: icono(CircleHelp) }
    case 'confirmada':
      base = { tono: 'ok', label: 'Confirmada', icon: icono(CheckCircle2) }
      break
    case 'reintento':
      base = { tono: 'neutro', label: f.proximoIntento ? `Reintento ${horaDe(f.proximoIntento)}` : 'Reintento', icon: icono(RotateCw) }
      break
    default:
      base = { tono: 'neutro', label: 'Por llamar', icon: icono(CircleDashed) }
  }
  if (f.estadoCupo === 'en_riesgo') return { tono: 'riesgo', label: 'Cupo en riesgo', icon: icono(AlertTriangle) }
  return base
}

/** El mismo nodo cambia de tono (En llamada → En riesgo → Disponible…): fondo y color se funden. */
function Chip({ clase, icon, children }: { clase: string; icon: ReactNode; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium leading-none whitespace-nowrap transition-[background-color,color,box-shadow] duration-300 ease-eloisa',
        clase,
      )}
    >
      {icon}
      {children}
    </span>
  )
}

// ---------- Sondeo en vivo ----------

const ORDEN_SONDEO: Record<RespuestaSondeo, number> = {
  disponible: 0,
  llamando: 1,
  condicion: 2,
  pendiente: 3,
  sin_contacto: 4,
  no_disponible: 5,
}

const SONDEO_UI: Record<RespuestaSondeo, { label: string; clase: string; icon: ReactNode }> = {
  pendiente: { label: 'Por sondear', clase: 'bg-[#F1EDE8] text-[#5A534C]', icon: icono(Clock) },
  llamando: { label: 'Sondeando…', clase: 'bg-[#EEF1FB] text-[#3B5CCC]', icon: pulso },
  disponible: { label: 'Disponible', clase: 'bg-[#EAF3EE] text-[#2F6B4E]', icon: icono(CheckCircle2) },
  condicion: { label: 'Condición', clase: 'bg-[#FCF4D4] text-[#86600A] [&_svg]:text-[#A87C00]', icon: icono(CircleHelp) },
  no_disponible: { label: 'No disponible', clase: 'bg-[#FCF0F3] text-[#B42345]', icon: icono(XCircle) },
  sin_contacto: { label: 'Sin contacto', clase: 'bg-[#F1EDE8] text-[#5A534C]', icon: icono(PhoneMissed) },
}

/** El compatible que más avanza el caso: disponible, luego en llamada, con condición y por sondear. */
export function candidatoDestacado(elegibles: Candidato[], r: Reemplazo | undefined): { c: Candidato; respuesta: RespuestaSondeo } | null {
  let mejor: { c: Candidato; respuesta: RespuestaSondeo } | null = null
  for (const c of elegibles) {
    const respuesta = r?.respuestas[c.id] ?? 'pendiente'
    if (!mejor || ORDEN_SONDEO[respuesta] < ORDEN_SONDEO[mejor.respuesta]) mejor = { c, respuesta }
  }
  return mejor
}

const botonSecundario =
  'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[6px] border border-[#D6CCC1] bg-white px-2.5 text-[13px]! font-medium! leading-none! text-[#B0502C]! transition-[background-color,border-color,translate] duration-150 hover:border-[#B0502C] hover:bg-[#FBEDE4] active:translate-y-px disabled:cursor-default disabled:opacity-60'

const enlace =
  'inline-flex items-center gap-1 rounded-[4px] border-0 bg-transparent p-0 text-[13px]! font-medium! leading-none! text-[#B0502C]! underline-offset-[3px] hover:underline'

function BloqueReemplazo({ f, s, tono }: { f: Fila; s: Estado; tono: Tono }) {
  const toast = useToast()
  const reduce = useReducedMotion()
  const listaId = useId()
  const [verDescartados, setVerDescartados] = useState(false)
  const r = reemplazoVigente(f.id, s.reemplazos)
  const { elegibles, reserva, descartados } = elegibilidad(f, s)
  const nombreDe = (id: string | null) => (id ? (s.candidatos.find((c) => c.id === id)?.nombre ?? 'Candidato') : 'Candidato')

  let etiqueta = 'Reemplazo compatible'
  let principal: ReactNode = null
  let detalle: ReactNode = null
  let chip: ReactNode = null

  if (r?.aprobado && r.estado === 'citando') {
    etiqueta = 'Reemplazo aprobado'
    principal = nombreDe(r.ofertaActual)
    detalle = r.citacionVence ? (
      <>
        Plazo de citación hasta las <span className="font-mono tabular-nums">{horaDe(r.citacionVence)}</span>
      </>
    ) : null
    chip = (
      <Chip clase="bg-[#EEF1FB] text-[#3B5CCC]" icon={icono(Phone)}>
        Citando
      </Chip>
    )
  } else if (r?.estado === 'agotado') {
    etiqueta = 'Sin suplentes'
    principal = reserva.length ? `Reserva compatible: ${reserva[0].nombre}` : 'Sin reserva compatible'
    detalle = 'Coordinación decide si usa la reserva.'
    chip = (
      <Chip clase="bg-[#F1EDE8] text-[#5A534C]" icon={icono(CircleDashed)}>
        Agotado
      </Chip>
    )
  } else {
    const destacado = candidatoDestacado(elegibles, r)
    if (!destacado) {
      principal = 'Sin candidatos compatibles'
      detalle = 'Nadie en la lista de preparados cumple los criterios del cupo.'
    } else {
      const sinOpciones = destacado.respuesta === 'no_disponible' || destacado.respuesta === 'sin_contacto'
      const ui = SONDEO_UI[destacado.respuesta]
      principal = sinOpciones ? (
        'Ningún compatible disponible por ahora'
      ) : (
        <>
          {destacado.c.nombre}
          <span className="font-normal text-[#B0502C]"> · {compatibilidadCandidato(f, destacado.c, s).porcentaje}% compatible</span>
        </>
      )
      if (destacado.respuesta === 'condicion') detalle = r?.condiciones[destacado.c.id] ?? null
      else {
        const otros = elegibles.length - 1
        const partes = [
          otros > 0 ? `+${plural(otros, 'compatible', 'compatibles')}` : null,
          reserva.length ? `${reserva.length} en reserva` : null,
        ].filter(Boolean)
        detalle = partes.length ? partes.join(' · ') : null
      }
      // Sin caso abierto (alerta aún sin decidir) no hay sondeo: se muestra lo que habría.
      if (!r) etiqueta = 'Reemplazo compatible si se suspende'
      chip = r ? (
        <Chip clase={ui.clase} icon={ui.icon}>
          {ui.label}
        </Chip>
      ) : null
    }
  }

  // La simulación sondea sola al abrirse el caso; aquí solo se reintenta a quienes
  // no contestaron. Sondear consulta disponibilidad: no asigna ni promete la hora.
  const quedanPorConsultar =
    !!r &&
    !r.aprobado &&
    r.estado === 'decidir' &&
    elegibles.some((c) => {
      const v = r.respuestas[c.id]
      return !v || v === 'pendiente' || v === 'sin_contacto'
    })

  const lanzarSondeo = () => {
    if (!r) return
    const res = sondear(r.id)
    toast(res.mensaje, { tone: res.ok ? 'info' : 'bad' })
  }

  return (
    <div
      className={cn(
        'flex flex-col gap-2 border-0 border-t border-dashed px-4 pt-3 pb-3 transition-[border-color] duration-300 ease-eloisa',
        TONO[tono].bloque,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#5E544C]">
          <ArrowRightLeft size={14} aria-hidden />
          {etiqueta}
        </span>
        {chip}
      </div>

      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[15px] font-medium leading-snug text-[#221C18] [overflow-wrap:anywhere]">{principal}</span>
        {detalle && <span className="text-[13px] leading-snug text-[#5E544C]">{detalle}</span>}
      </div>

      {(descartados.length > 0 || quedanPorConsultar) && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {descartados.length > 0 ? (
            <button
              type="button"
              className={enlace}
              aria-expanded={verDescartados}
              aria-controls={listaId}
              onClick={() => setVerDescartados((v) => !v)}
            >
              {verDescartados ? 'Ocultar descartados' : `Ver descartados (${descartados.length})`}
              <ChevronDown size={14} aria-hidden className={cn('transition-transform duration-200 ease-eloisa', verDescartados && 'rotate-180')} />
            </button>
          ) : (
            <span />
          )}
          {quedanPorConsultar && (
            <button type="button" className={botonSecundario} onClick={lanzarSondeo}>
              <Phone size={14} aria-hidden />
              Volver a sondear
            </button>
          )}
        </div>
      )}

      <AnimatePresence initial={false}>
        {verDescartados && descartados.length > 0 && (
          <motion.div
            key="descartados"
            initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={reduce ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0, transition: { duration: 0.16, ease: EASE_OUT } }}
            transition={{ duration: 0.22, ease: EASE_OUT }}
            className="overflow-hidden"
          >
            <ul id={listaId} className="m-0 flex list-none flex-col gap-1.5 border-t border-[#ECE5DD] p-0 pt-2" aria-label="Candidatos descartados">
              {descartados.map((d) => (
                <li key={d.candidato.id} className="flex flex-col text-[13px] leading-snug">
                  <span className="font-medium text-[#221C18]">{nombreCorto(d.candidato.nombre)}</span>
                  <span className="text-[#5E544C]">{d.motivo}</span>
                </li>
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export interface AgendaRowProps {
  fila: Fila
  /** Estado completo del store: el bloque de reemplazo lee candidatos, casos y reglas. */
  estado: Estado
  /** La cirugía está enfocada en el escenario de Eloísa. */
  activa?: boolean
  onSelect: (filaId: string) => void
}

export function AgendaRow({ fila: f, estado: s, activa = false, onSelect }: AgendaRowProps) {
  const reduce = useReducedMotion()
  const e = estadoPase(f)
  const t = TONO[e.tono]
  const riesgo = enRiesgo(f)
  const reasignado = f.estadoCupo === 'reasignado'
  const detalle = [f.especialidad, duracionTexto(f.duracion)].filter(Boolean).join(' · ')
  return (
    <article data-fila-id={f.id} data-tono={e.tono} className="slot">
      <button type="button" onClick={() => onSelect(f.id)} aria-current={activa ? 'true' : undefined} className="slot-main">
        <span className="slot-time">
          <time>{f.hora || '--:--'}</time>
          <span>{pabCorto(f.pabellon)}</span>
        </span>
        <span className="slot-patient">
          <strong>{f.paciente || 'Paciente sin nombre'}</strong>
          {detalle && <span>{detalle}</span>}
          {reasignado && f.original && <span>{nombreCorto(f.original.paciente)} pendiente de reagendar</span>}
        </span>
        <span className="slot-contact">
          <Chip clase={t.chip} icon={e.icon}>
            {reasignado && e.tono === 'ok' ? 'Reasignado' : e.label}
          </Chip>
        </span>
        <ChevronRight size={16} aria-hidden />
      </button>
      <AnimatePresence initial={false}>
        {riesgo && (
          <motion.div
            key="reemplazo"
            initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={reduce ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0, transition: { duration: 0.2, ease: EASE_OUT } }}
            transition={{ duration: 0.28, ease: EASE_OUT }}
            className="overflow-hidden rounded-b-[11px]"
          >
            <BloqueReemplazo f={f} s={s} tono={e.tono} />
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  )
}
