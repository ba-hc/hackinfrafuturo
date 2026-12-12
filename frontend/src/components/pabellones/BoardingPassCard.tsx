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
  Repeat2,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
  type LucideIcon,
} from 'lucide-react'
import type { Candidato, Estado, EstadoContacto, Fila, Reemplazo, RespuestaSondeo } from '../../data/types'
import { elegibilidad } from '../../data/actions'
import { compatibilidadCandidato, sondear } from '../../data/sim'
import { duracionTexto, horaDe, nombreCorto, plural } from '../../data/format'
import { useToast } from '../ui'
import { cn } from '../../lib/utils'

// Tarjeta de un cupo quirúrgico con forma de boarding pass: talón con la hora,
// perforación y cuerpo con paciente y estado. Si el cupo entra en riesgo, la
// tarjeta pasa a ocre y despliega debajo el reemplazo compatible en vivo.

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

interface ClasesTono {
  card: string
  notch: string
  /** Color (currentColor) de los puntos de la perforación. */
  perf: string
  stub: string
  /** Texto secundario del talón, teñido del tono de su fondo. */
  stubText: string
  chip: string
  bloque: string
}

// Clases completas y estáticas para que Tailwind las detecte.
// `bloque` es solo el color de la línea de corte: el reemplazo vive en la misma
// superficie blanca de la tarjeta, sin un segundo fondo (nada de tarjeta en tarjeta).
const TONO: Record<Tono, ClasesTono> = {
  neutro: {
    card: 'border-[#ECE5DD]',
    notch: 'border-[#ECE5DD]',
    perf: 'text-[#D6CCC1]',
    stub: 'bg-transparent',
    stubText: 'text-[#5E544C]',
    chip: 'bg-[#F1EDE8] text-[#5A534C]',
    bloque: 'border-[#D6CCC1]',
  },
  ok: {
    card: 'border-[#ECE5DD]',
    notch: 'border-[#ECE5DD]',
    perf: 'text-[#D6CCC1]',
    stub: 'bg-transparent',
    stubText: 'text-[#5E544C]',
    chip: 'bg-[#EAF3EE] text-[#2F6B4E]',
    bloque: 'border-[#D6CCC1]',
  },
  // Naranjo Alba solo como borde vivo; el texto va en terracota #B0502C.
  llamada: {
    card: 'border-[#B0502C]',
    notch: 'border-[#B0502C]',
    perf: 'text-[#D97757]',
    stub: 'bg-transparent',
    stubText: 'text-[#5E544C]',
    chip: 'bg-white text-[#B0502C] shadow-[inset_0_0_0_1px_#B0502C]',
    bloque: 'border-[#D97757]',
  },
  // Ocre #A87C00 para bordes e íconos; el texto usa #86600A (5,2:1 sobre #FCF4D4)
  // y el talón ocre lleva su secundario en #7A5506 (6,1:1).
  riesgo: {
    card: 'border-[#A87C00]',
    notch: 'border-[#A87C00]',
    perf: 'text-[#A87C00]',
    stub: 'bg-[#FCF4D4]',
    stubText: 'text-[#7A5506]',
    chip: 'bg-[#FCF4D4] text-[#86600A] [&_svg]:text-[#A87C00]',
    bloque: 'border-[#A87C00]',
  },
  // Talón carmín: secundario en #9B1C3B (7,2:1 sobre #FCF0F3).
  grave: {
    card: 'border-[#B42345]',
    notch: 'border-[#B42345]',
    perf: 'text-[#B42345]',
    stub: 'bg-[#FCF0F3]',
    stubText: 'text-[#9B1C3B]',
    chip: 'bg-[#FCF0F3] text-[#B42345]',
    bloque: 'border-[#B42345]',
  },
}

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
export function candidatoDestacado(
  elegibles: Candidato[],
  r: Reemplazo | undefined,
): { c: Candidato; respuesta: RespuestaSondeo } | null {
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
    <div className={cn('flex flex-col gap-2 rounded-b-[11px] border-t border-dashed px-4 pt-3 pb-3 transition-[border-color] duration-300 ease-eloisa', TONO[tono].bloque)}>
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
            <button type="button" className={enlace} aria-expanded={verDescartados} aria-controls={listaId} onClick={() => setVerDescartados((v) => !v)}>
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

// ---------- Tarjeta ----------

export const ANCHO_TALON = 'w-[88px]'

/**
 * Perforación del boarding pass: puntos finos (2px cada 5px) entre dos muescas
 * que muerden el borde. `notch` es el color del borde de las muescas y `perf`
 * el color (currentColor) de los puntos; ambos se funden al cambiar de tono.
 */
export function Perforacion({ notch, perf }: { notch: string; perf: string }) {
  const muesca = 'absolute left-0 z-[1] size-4 -translate-x-1/2 rounded-full border bg-[var(--bp-ground,#FAF8F4)] transition-[border-color] duration-300 ease-eloisa'
  return (
    <span aria-hidden="true" className="relative w-0 shrink-0">
      <span className={cn(muesca, notch, 'top-[-9px] [clip-path:inset(8px_0_0_0)]')} />
      <span
        className={cn(
          'absolute inset-y-[13px] left-0 w-px bg-[repeating-linear-gradient(to_bottom,currentColor_0_2px,transparent_2px_5px)] transition-[color] duration-300 ease-eloisa',
          perf,
        )}
      />
      <span className={cn(muesca, notch, 'bottom-[-9px] [clip-path:inset(0_0_8px_0)]')} />
    </span>
  )
}

/** Contexto de producción del cupo: una línea discreta, no otro chip. */
function ContextoProtegido({ p }: { p: CupoProtegido }) {
  // Duración en IBM Plex Mono a 12px: ópticamente igual al Outfit de 13px que la rodea.
  const n = p.minutos != null ? <span className="font-mono text-[12px] tabular-nums">{p.minutos}</span> : null
  if (p.tipo === 'protegido' && !n) return null
  return (
    <span className="inline-flex items-center gap-1 text-[13px] leading-none font-medium whitespace-nowrap text-[#B0502C]">
      <ShieldCheck size={14} strokeWidth={2} aria-hidden />
      {p.tipo === 'rescatado' ? (
        <>
          Cupo rescatado
          {n && (
            <>
              <span aria-hidden="true" className="text-[#9A8F85]">
                ·
              </span>
              {n} min
            </>
          )}
        </>
      ) : (
        <>{n} min protegidos</>
      )}
    </span>
  )
}

export interface BoardingPassCardProps {
  fila: Fila
  /** Estado completo del store: el bloque de reemplazo lee candidatos, casos y reglas. */
  estado: Estado
  /** La cirugía está enfocada en el escenario de Eloísa. */
  activa?: boolean
  onSelect: (filaId: string) => void
}

export function BoardingPassCard({ fila: f, estado: s, activa = false, onSelect }: BoardingPassCardProps) {
  const reduce = useReducedMotion()
  const e = estadoPase(f)
  const t = TONO[e.tono]
  const riesgo = enRiesgo(f)
  const reasignado = f.estadoCupo === 'reasignado'
  const protegido = cupoProtegido(f)
  const detalle = [f.especialidad, duracionTexto(f.duracion)].filter(Boolean).join(' · ')
  // Un cupo rescatado tiñe su talón con el tinte de marca: éxito silencioso, sin otro chip.
  const stub = reasignado && e.tono === 'ok' ? 'bg-[#EAF3EE]' : t.stub

  return (
    <article
      data-fila-id={f.id}
      data-tono={e.tono}
      className={cn(
        'relative rounded-[12px] border bg-white transition-[border-color,box-shadow] duration-300 ease-eloisa',
        t.card,
        activa && 'ring-2 ring-[#B0502C] ring-offset-2 ring-offset-[var(--bp-ground,#FAF8F4)]',
      )}
    >
      {/* El foco de teclado va por dentro (-2px) para no confundirse con el anillo
          exterior de la tarjeta activa: los dos son terracota y pueden coincidir. */}
      <button
        type="button"
        onClick={() => onSelect(f.id)}
        aria-current={activa ? 'true' : undefined}
        className={cn(
          'relative flex w-full cursor-pointer items-stretch border-0 bg-transparent p-0 text-left transition-[background-color] duration-150 hover:bg-[#FAF8F4] focus-visible:-outline-offset-2!',
          riesgo ? 'rounded-t-[11px]' : 'rounded-[11px]',
        )}
      >
        <span
          className={cn(
            'flex shrink-0 flex-col justify-center gap-1.5 py-3 pr-3 pl-4 transition-[background-color] duration-300 ease-eloisa',
            ANCHO_TALON,
            riesgo ? 'rounded-tl-[11px]' : 'rounded-l-[11px]',
            stub,
          )}
        >
          <span className="font-mono text-[22px] leading-none font-medium tracking-[-0.02em] text-[#221C18] tabular-nums">{f.hora || '--:--'}</span>
          <span className={cn('truncate text-[13px] leading-tight font-medium transition-[color] duration-300 ease-eloisa', t.stubText)}>{pabCorto(f.pabellon)}</span>
        </span>

        <Perforacion notch={t.notch} perf={t.perf} />

        <span className="flex min-w-0 flex-1 flex-col gap-1 py-3 pr-4 pl-4">
          <span className="truncate text-[15px] leading-snug font-semibold tracking-[-0.005em] text-[#221C18]">{f.paciente || 'Paciente sin nombre'}</span>
          {detalle && <span className="truncate text-[13px] leading-snug text-[#5E544C] tabular-nums">{detalle}</span>}
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <Chip clase={t.chip} icon={e.icon}>
              {e.label}
            </Chip>
            {/* Cierre del flujo de riesgo. initial={false}: solo entra con animación cuando
                ocurre en vivo, no al cargar un cupo que ya venía reasignado. */}
            <AnimatePresence initial={false}>
              {reasignado && (
                <motion.span
                  key="reasignado"
                  className="inline-flex"
                  initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.94, filter: 'blur(2px)' }}
                  animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_OUT } }}
                  transition={{ duration: 0.24, ease: EASE_OUT }}
                >
                  <Chip clase="bg-[#FBEDE4] text-[#B0502C] shadow-[inset_0_0_0_1px_#D97757]" icon={icono(Repeat2)}>
                    Reasignado
                  </Chip>
                </motion.span>
              )}
            </AnimatePresence>
            {protegido && <ContextoProtegido p={protegido} />}
          </span>
          {reasignado && f.original && (
            <span className="truncate text-[13px] leading-snug text-[#6B6158]">
              {nombreCorto(f.original.paciente)} queda pendiente de reagendar
            </span>
          )}
        </span>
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
