import { useMemo, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import {
  AlertTriangle,
  ArrowRightLeft,
  CalendarX2,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  PhoneMissed,
  ShieldAlert,
  Users,
  type LucideIcon,
} from 'lucide-react'
import type { Alerta, Candidato, Estado, Fila, Reemplazo, TipoAlerta } from '../../data/types'
import { getState, useStore } from '../../data/store'
import { elegibilidad, resolverAlerta } from '../../data/actions'
import { aprobarReemplazo, compatibilidadCandidato, mantenerOriginal, ofrecerReserva, revisarIncierto, sondear } from '../../data/sim'
import { diaSemana, plural, relativoDia } from '../../data/format'
import { useToast } from '../ui'
import { cn } from '../../lib/utils'
import { EASE_OUT, pabCorto, reemplazoVigente } from '../pabellones/BoardingPassCard'

// Barra flotante única con la decisión humana pendiente más importante.
// Eloísa llama, escucha y registra; aprobar, mantener o suspender lo decide
// coordinación desde aquí con un clic. Sin decisiones, la isla no existe.

type Decision =
  | { clase: 'reemplazo'; key: string; f: Fila; r: Reemplazo; elegido: Candidato; pct: number; suplentes: Candidato[]; condicion: string | null }
  | { clase: 'sin_disponibles'; key: string; f: Fila; r: Reemplazo; puedeSondear: boolean }
  | { clase: 'reserva'; key: string; f: Fila; r: Reemplazo; reserva: Candidato; pct: number }
  | { clase: 'alerta'; key: string; f: Fila; a: Alerta; r: Reemplazo | undefined }

const TIPOS_ALERTA: readonly TipoAlerta[] = ['alerta', 'riesgo_grave', 'rechaza', 'posterga', 'no_confirmada', 'incierto']

const porHora = (a: Fila, b: Fila) => `${a.fecha} ${a.hora}`.localeCompare(`${b.fecha} ${b.hora}`)

/** Decisiones pendientes en orden: reemplazos listos para aprobar y luego alertas abiertas. */
export function decisionesPendientes(s: Estado): Decision[] {
  const porId = new Map(s.filas.map((f) => [f.id, f]))
  const abierta = (f: Fila) => !s.jornadasCerradas.includes(f.fecha)
  const reemplazos: Decision[] = []

  for (const r of s.reemplazos) {
    const f = porId.get(r.filaId)
    if (!f || !abierta(f) || f.estadoCupo !== 'en_riesgo') continue
    const { elegibles, reserva } = elegibilidad(f, s)

    if (!r.aprobado && (r.estado === 'decidir' || r.estado === 'sondeando')) {
      const disponibles = elegibles.filter((c) => r.respuestas[c.id] === 'disponible')
      // Una disponibilidad con condición la juzga coordinación cuando el sondeo terminó.
      const condicionados = r.estado === 'decidir' ? elegibles.filter((c) => r.respuestas[c.id] === 'condicion') : []
      const elegido = disponibles[0] ?? condicionados[0]
      if (elegido) {
        const esCondicion = r.respuestas[elegido.id] === 'condicion'
        reemplazos.push({
          clase: 'reemplazo',
          key: `r:${r.id}`,
          f,
          r,
          elegido,
          pct: compatibilidadCandidato(f, elegido, s).porcentaje,
          suplentes: disponibles.filter((c) => c.id !== elegido.id),
          condicion: esCondicion ? (r.condiciones[elegido.id] ?? 'Disponible con condición.') : null,
        })
      } else if (r.estado === 'decidir') {
        const puedeSondear = elegibles.some((c) => {
          const v = r.respuestas[c.id]
          return !v || v === 'pendiente' || v === 'sin_contacto'
        })
        reemplazos.push({ clase: 'sin_disponibles', key: `r:${r.id}`, f, r, puedeSondear })
      }
    } else if (r.estado === 'agotado') {
      // Sin suplentes: coordinación decide si usa la reserva compatible (product.md §3.2).
      const c = reserva.find((x) => !r.ofertasCerradas.includes(x.id))
      if (c) reemplazos.push({ clase: 'reserva', key: `r:${r.id}`, f, r, reserva: c, pct: compatibilidadCandidato(f, c, s).porcentaje })
    }
  }

  const alertas: { d: Decision; a: Alerta }[] = []
  for (const a of s.alertas) {
    if (a.estado !== 'abierta' || !TIPOS_ALERTA.includes(a.tipo)) continue
    const f = porId.get(a.filaId)
    if (!f || !abierta(f) || f.estadoCupo === 'reasignado' || f.estadoCirugia === 'realizada') continue
    // Ya suspendida: la decisión está tomada y el reemplazo sigue su curso.
    if (f.estadoCirugia === 'suspendida' && a.tipo !== 'incierto') continue
    const r = reemplazoVigente(f.id, s.reemplazos)
    // Postergación o falta de contacto: la simulación sondea sola y la decisión llega como
    // reemplazo listo. Solo se pregunta aquí si no hay compatibles que sondear.
    if ((a.tipo === 'posterga' || a.tipo === 'no_confirmada') && r && (r.estado !== 'buscando' || elegibilidad(f, s).elegibles.length > 0)) continue
    alertas.push({ a, d: { clase: 'alerta', key: `a:${a.id}`, f, a, r } })
  }
  alertas.sort((x, y) => {
    const urg = Number(y.a.prioridad === 'urgente') - Number(x.a.prioridad === 'urgente')
    return urg || x.a.creada.localeCompare(y.a.creada)
  })

  return [...reemplazos.sort((x, y) => porHora(x.f, y.f)), ...alertas.map((x) => x.d)]
}

// ---------- Presentación ----------

const ICONO_ALERTA: Record<TipoAlerta, LucideIcon> = {
  riesgo_grave: ShieldAlert,
  alerta: AlertTriangle,
  rechaza: CircleHelp,
  posterga: CalendarX2,
  no_confirmada: PhoneMissed,
  incierto: CircleHelp,
  original_reaparece: Users,
}

const ETIQUETA_ALERTA: Record<TipoAlerta, string> = {
  riesgo_grave: 'Riesgo grave',
  alerta: 'Alerta clínica',
  rechaza: 'Pide revisión',
  posterga: 'Posterga',
  no_confirmada: 'No confirmada',
  incierto: 'Intento incierto',
  original_reaparece: 'Original reaparece',
}

type TonoIcono = 'marca' | 'ocre' | 'carmin' | 'neutro'

// Íconos de riesgo en #A87C00 (el texto de riesgo va en #7A5506/#86600A); siempre junto al título que lo dice.
const TONO_ICONO: Record<TonoIcono, string> = {
  marca: 'bg-[#FBEDE4] text-[#B0502C]',
  ocre: 'bg-[#FCF4D4] text-[#A87C00]',
  carmin: 'bg-[#FCF0F3] text-[#B42345]',
  neutro: 'bg-[#F1EDE8] text-[#5A534C]',
}

function motivoCorto(motivo: string): string {
  return motivo.split('. ')[0].replace(/\.$/, '')
}

function dia(f: Fila): string {
  const r = relativoDia(f.fecha)
  if (r) return r
  const d = diaSemana(f.fecha)
  return d ? d[0].toUpperCase() + d.slice(1) : d
}

interface Vista {
  icon: LucideIcon
  tono: TonoIcono
  titulo: ReactNode
  detalle: string
}

function vistaDe(d: Decision): Vista {
  const pab = pabCorto(d.f.pabellon)
  const cuando = `${d.f.hora} · ${dia(d.f)}`
  switch (d.clase) {
    case 'reemplazo':
      return {
        icon: ArrowRightLeft,
        tono: 'marca',
        titulo: (
          <>
            {pab} en riesgo · {d.condicion ? 'Reemplazo con condición' : 'Reemplazo listo'}: <strong className="font-semibold">{d.elegido.nombre}</strong>{' '}
            <span className="text-[#B0502C]">({d.pct}% compatible)</span>
          </>
        ),
        detalle: d.condicion
          ? `${cuando} · ${d.condicion}`
          : [cuando, `Original: ${d.r.original.paciente}`, d.suplentes.length ? `${plural(d.suplentes.length, 'suplente', 'suplentes')} en orden` : null]
              .filter(Boolean)
              .join(' · '),
      }
    case 'sin_disponibles':
      return {
        icon: AlertTriangle,
        tono: 'ocre',
        titulo: `${pab} en riesgo · Sin reemplazo disponible`,
        detalle: `${cuando} · ${d.puedeSondear ? 'Quedan compatibles que no contestaron' : 'Ningún compatible pudo tomar el cupo'}`,
      }
    case 'reserva':
      return {
        icon: Users,
        tono: 'ocre',
        titulo: (
          <>
            {pab} · Sin suplentes · Reserva: <strong className="font-semibold">{d.reserva.nombre}</strong>{' '}
            <span className="text-[#B0502C]">({d.pct}% compatible)</span>
          </>
        ),
        detalle: `${cuando} · Coordinación decide si usa la reserva compatible`,
      }
    case 'alerta':
      return {
        icon: ICONO_ALERTA[d.a.tipo],
        tono: d.a.tipo === 'riesgo_grave' ? 'carmin' : d.a.tipo === 'incierto' ? 'neutro' : 'ocre',
        titulo: `${pab} · ${motivoCorto(d.a.motivo)}`,
        detalle: `${cuando} · ${d.f.paciente} · ${d.a.prioridad === 'urgente' ? 'Urgente' : ETIQUETA_ALERTA[d.a.tipo]}`,
      }
  }
}

const botonPrimario =
  'inline-flex h-9 shrink-0 items-center justify-center rounded-full border-0 bg-[#B0502C] px-4 text-[15px]! font-medium! whitespace-nowrap text-[#FFFBF7]! transition-[background-color,translate] duration-150 hover:bg-[#8F3F21] active:translate-y-px'

// Hover del secundario igual que .btn legacy: borde #9A8F85 sobre el lienzo.
const botonSecundario =
  'inline-flex h-9 shrink-0 items-center justify-center rounded-full border border-[#D6CCC1] bg-white px-3.5 text-[15px]! font-medium! whitespace-nowrap text-[#221C18]! transition-[background-color,border-color,translate] duration-150 hover:border-[#9A8F85] hover:bg-[#FAF8F4] active:translate-y-px'

const botonPaginador =
  'inline-flex size-7 items-center justify-center rounded-full border-0 bg-transparent text-[#5E544C]! transition-[background-color,color] duration-150 hover:bg-[#F3EFE9] hover:text-[#221C18]! disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent'

/** Resorte corto con muy poco rebote: la isla entra y cambia de tamaño viva, sin distraer.
 *  La salida no rebota: ease-out rápido. */
const RESORTE = { type: 'spring', duration: 0.42, bounce: 0.16 } as const

export interface DecisionIslandProps {
  /** Enfoca la cirugía de la decisión en el escenario de Eloísa. */
  onFocusFila?: (filaId: string) => void
}

export function DecisionIsland({ onFocusFila }: DecisionIslandProps) {
  const estado = useStore((s) => s)
  const toast = useToast()
  const reduce = useReducedMotion()
  const [seleccion, setSeleccion] = useState<string | null>(null)

  const decisiones = useMemo(() => decisionesPendientes(estado), [estado])
  const n = decisiones.length
  // La selección sigue a la decisión por su clave; si se resolvió, vuelve a la primera.
  const idx = Math.max(0, decisiones.findIndex((d) => d.key === seleccion))
  const actual = n ? decisiones[Math.min(idx, n - 1)] : null

  const ir = (delta: number) => {
    if (!n) return
    setSeleccion(decisiones[(idx + delta + n) % n].key)
  }

  const avisar = (res: { ok: boolean; mensaje: string }) => toast(res.mensaje, { tone: res.ok ? 'info' : 'bad' })

  // ---------- Acciones de coordinación ----------

  const acciones = (d: Decision): { primaria?: { label: string; run: () => void }; secundaria?: { label: string; run: () => void } } => {
    switch (d.clase) {
      case 'reemplazo':
        return {
          primaria: { label: 'Aprobar y citar', run: () => avisar(aprobarReemplazo(d.r.id, d.elegido.id, d.suplentes.map((c) => c.id))) },
          secundaria: { label: 'Mantener original', run: () => avisar(mantenerOriginal(d.r.id)) },
        }
      case 'sin_disponibles':
        return {
          primaria: d.puedeSondear ? { label: 'Volver a sondear', run: () => avisar(sondear(d.r.id)) } : undefined,
          secundaria: { label: 'Mantener original', run: () => avisar(mantenerOriginal(d.r.id)) },
        }
      case 'reserva':
        return { primaria: { label: 'Ofrecer a reserva', run: () => avisar(ofrecerReserva(d.r.id, d.reserva.id)) } }
      case 'alerta': {
        const { a, f, r } = d
        if (a.tipo === 'incierto') {
          return {
            primaria: {
              label: 'Marcar revisada',
              run: () => {
                if (a.intentoId) revisarIncierto(a.intentoId)
                // Si el intento ya no estaba incierto, la alerta se cierra igual.
                if (getState().alertas.some((x) => x.id === a.id && x.estado === 'abierta')) resolverAlerta(a.id, 'resuelta', 'Intento revisado.')
                toast(`Intento con ${f.paciente} revisado. Se puede volver a marcar.`)
              },
            },
          }
        }
        return {
          primaria: {
            label: 'Suspender y buscar reemplazo',
            run: () => {
              // Suspender deja el cupo en riesgo; la simulación sondea a los compatibles sola.
              resolverAlerta(a.id, 'suspender', a.motivo)
              toast(`Cirugía de ${f.paciente} suspendida. Eloísa busca reemplazo compatible.`)
            },
          },
          secundaria: {
            label: 'Mantener cirugía',
            run: () => {
              // Antes de aprobar un reemplazo, mantener al original cierra también el sondeo.
              if (r && !r.aprobado && (a.tipo === 'posterga' || a.tipo === 'no_confirmada')) {
                avisar(mantenerOriginal(r.id))
                return
              }
              resolverAlerta(a.id, 'mantener', '')
              toast(`Se mantiene la cirugía de ${f.paciente}.`)
            },
          },
        }
      }
    }
  }

  const vista = actual ? vistaDe(actual) : null
  const botones = actual ? acciones(actual) : null
  const Icono = vista?.icon

  const texto = actual && vista && (
    <>
      <span className="line-clamp-2 text-[15px] leading-snug font-medium text-[#221C18] [text-wrap:pretty]">{vista.titulo}</span>
      <span className="truncate text-[13px] leading-snug text-[#5E544C]">{vista.detalle}</span>
    </>
  )

  return (
    <>
      <p className="sr-only" aria-live="polite">
        {n ? plural(n, 'decisión pendiente', 'decisiones pendientes') : ''}
      </p>
      <div className="pointer-events-none fixed bottom-5 left-1/2 z-40 w-max max-w-[min(760px,calc(100vw-24px))] -translate-x-1/2">
        <AnimatePresence>
          {actual && vista && botones && Icono && (
            <motion.section
              key="isla"
              role="region"
              aria-label="Decisión de coordinación"
              layout={!reduce}
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.96, filter: 'blur(4px)' }}
              animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
              exit={
                reduce
                  ? { opacity: 0, transition: { duration: 0.12, ease: EASE_OUT } }
                  : { opacity: 0, y: 16, scale: 0.97, filter: 'blur(2px)', transition: { duration: 0.18, ease: EASE_OUT } }
              }
              transition={
                reduce
                  ? { duration: 0.16, ease: EASE_OUT }
                  : { default: RESORTE, layout: RESORTE, opacity: { duration: 0.22, ease: EASE_OUT }, filter: { duration: 0.24, ease: EASE_OUT } }
              }
              style={{ borderRadius: 28 }}
              className="pointer-events-auto relative overflow-hidden border border-[#B0502C] bg-[rgba(255,255,255,0.84)] shadow-[0_16px_40px_-24px_rgba(34, 24, 18,0.28)] backdrop-blur-[14px]"
            >
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div
                  key={actual.key}
                  layout={reduce ? false : 'position'}
                  initial={{ opacity: 0, filter: 'blur(2px)' }}
                  animate={{ opacity: 1, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, filter: 'blur(2px)', transition: { duration: 0.12, ease: EASE_OUT } }}
                  // El reacomodo usa el mismo resorte que la isla para que el contenido no se desfase del borde.
                  transition={{ duration: 0.2, ease: EASE_OUT, layout: RESORTE }}
                  className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2 pr-2 pl-2.5"
                >
                  <span className={cn('inline-flex size-9 shrink-0 items-center justify-center rounded-full', TONO_ICONO[vista.tono])}>
                    <Icono size={17} strokeWidth={2} aria-hidden />
                  </span>

                  {onFocusFila ? (
                    <button
                      type="button"
                      onClick={() => onFocusFila(actual.f.id)}
                      title="Ver en el escenario de Eloísa"
                      className="flex min-w-0 flex-[1_1_260px] cursor-pointer flex-col items-start gap-0.5 rounded-[12px] border-0 bg-transparent p-0 text-left"
                    >
                      {texto}
                    </button>
                  ) : (
                    <div className="flex min-w-0 flex-[1_1_260px] flex-col items-start gap-0.5">{texto}</div>
                  )}

                  <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
                    {botones.secundaria && (
                      <button type="button" className={botonSecundario} onClick={botones.secundaria.run}>
                        {botones.secundaria.label}
                      </button>
                    )}
                    {botones.primaria && (
                      <button type="button" className={botonPrimario} onClick={botones.primaria.run}>
                        {botones.primaria.label}
                      </button>
                    )}

                    {n > 1 && (
                      <div role="group" aria-label="Decisiones pendientes" className="ml-1 flex items-center border-l border-[#ECE5DD] pl-1.5">
                        <button type="button" className={botonPaginador} aria-label="Decisión anterior" onClick={() => ir(-1)}>
                          <ChevronLeft size={16} aria-hidden />
                        </button>
                        <span className="min-w-[2.5ch] text-center font-mono text-[12px] text-[#5E544C] tabular-nums">
                          {Math.min(idx, n - 1) + 1}/{n}
                        </span>
                        <button type="button" className={botonPaginador} aria-label="Decisión siguiente" onClick={() => ir(1)}>
                          <ChevronRight size={16} aria-hidden />
                        </button>
                      </div>
                    )}
                  </div>
                </motion.div>
              </AnimatePresence>
            </motion.section>
          )}
        </AnimatePresence>
      </div>
    </>
  )
}
