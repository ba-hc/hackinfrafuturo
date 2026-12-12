import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { CalendarCheck, Check, FlaskConical, Pill, TriangleAlert, UtensilsCrossed, X, type LucideIcon } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ShimmeringText } from '@/components/ui/shimmering-text'
import type { DatosGuion, Fila, Intento } from '@/data/types'

export type EstadoCapsula = 'idle' | 'extracting' | 'ok' | 'warn'

export interface ExtractionCapsulesProps {
  /** Intento activo o el último de la fila en foco. */
  intento: Intento | null
  fila: Fila | null
}

type Clave = 'asistencia' | 'ayuno' | 'medicamentos' | 'examenes'

interface Capsula {
  clave: Clave
  titulo: string
  icono: LucideIcon
  estado: EstadoCapsula
  valor: string
  detalle: string
  /** Indicación del cupo (solo ayuno), para mostrarla en el detalle. */
  indicacion?: string
}

const TITULO: Record<Clave, string> = {
  asistencia: 'Asistencia',
  ayuno: 'Ayuno',
  medicamentos: 'Medicamentos',
  examenes: 'Exámenes',
}

const ICONO: Record<Clave, LucideIcon> = {
  asistencia: CalendarCheck,
  ayuno: UtensilsCrossed,
  medicamentos: Pill,
  examenes: FlaskConical,
}

const ORDEN: Clave[] = ['asistencia', 'ayuno', 'medicamentos', 'examenes']

const PREGUNTA: Record<Clave, RegExp> = {
  asistencia: /asistir|disponibilidad|venir/i,
  ayuno: /repite|ayuno/i,
  medicamentos: /medicamento|f[aá]rmaco|anticoagulante/i,
  examenes: /ex[aá]men/i,
}

/** Lectura del estado en palabras: la tarjeta nunca depende solo del color. */
const LECTURA: Record<EstadoCapsula, string> = {
  idle: 'Pendiente',
  extracting: 'Verificando en vivo',
  ok: 'Verificado',
  warn: 'Requiere revisión',
}

// Superficie por estado. El naranjo aparece solo mientras Eloísa verifica en vivo;
// lo verificado se asienta en salvia y la alerta clínica pasa a ocre.
const FONDO: Record<EstadoCapsula, string> = {
  idle: 'bg-white',
  extracting: 'bg-[#FDF5F0]',
  ok: 'bg-[#EAF3EE]',
  warn: 'bg-[#FCF4D4]',
}

/** Borde en reposo y en hover (Tailwind 4 ya compila `hover:` bajo `@media (hover: hover)`). */
const BORDE: Record<EstadoCapsula, string> = {
  idle: 'border-[#ECE5DD] hover:border-[#D97757]',
  extracting: 'border-[#D97757]',
  ok: 'border-[#BFDCCB] hover:border-[#8DBFA3]',
  warn: 'border-[#A87C00] hover:border-[#86600A]',
}

/** Tarjeta abierta: borde terracota de 2px visuales, el mismo lenguaje de selección de la grilla. */
const SELECCION = 'border-[#B0502C] shadow-[0_0_0_1px_#B0502C]'

const CABEZA: Record<EstadoCapsula, string> = {
  idle: 'text-[#5E544C]',
  extracting: 'text-[#B0502C]',
  ok: 'text-[#5E544C]',
  warn: 'text-[#7A5506]',
}

const VALOR: Record<EstadoCapsula, string> = {
  idle: 'font-normal text-[#5E544C]',
  extracting: 'font-medium text-[#5E544C]',
  ok: 'font-medium text-[#221C18]',
  warn: 'font-medium text-[#7A5506]',
}

const LECTURA_COLOR: Record<EstadoCapsula, string> = {
  idle: 'text-[#6B6158]',
  extracting: 'text-[#B0502C]',
  ok: 'text-[#2F6B4E]',
  warn: 'text-[#7A5506]',
}

const EASE = [0.22, 1, 0.36, 1] as const

const EN_LINEA = (i: Intento) => i.estado === 'marcando' || i.estado === 'en_curso'

function preguntasDe(i: Intento): string {
  return i.transcripcion
    .filter((l) => l.quien === 'agente')
    .flatMap((l) => l.texto.match(/¿[^?]*\?/g) ?? [])
    .join(' ')
}

function desdeDatos(clave: Clave, d: DatosGuion, resultado: Intento['resultado'], fila: Fila | null): Pick<Capsula, 'estado' | 'valor' | 'detalle'> {
  switch (clave) {
    case 'asistencia':
      if (!d.asistencia) return { estado: 'idle', valor: 'No consultado', detalle: 'La persona no confirmó ni descartó su asistencia en la llamada.' }
      return /^asistir[aá]$/i.test(d.asistencia.trim())
        ? { estado: 'ok', valor: d.asistencia, detalle: 'La persona confirmó que asistirá.' }
        : { estado: 'warn', valor: d.asistencia, detalle: `Requiere revisión: ${d.asistencia}.` }
    case 'ayuno':
      if (!d.ayuno) return { estado: 'idle', valor: 'No consultado', detalle: fila?.indicaciones || 'Sin indicación de ayuno registrada aún.' }
      return /repite/i.test(d.ayuno)
        ? { estado: 'ok', valor: 'Repite la indicación', detalle: fila?.indicaciones ? `Indicaciones repetidas: ${fila.indicaciones}` : d.ayuno }
        : { estado: 'warn', valor: d.ayuno, detalle: fila?.indicaciones ? `Requiere revisión. Guion: ${fila.indicaciones}` : d.ayuno }
    case 'medicamentos':
      if (!d.medicamentos) return { estado: 'idle', valor: 'No consultado', detalle: 'Eloísa consulta fármacos y anticoagulantes tras validar el ayuno.' }
      return {
        estado: resultado === 'alerta' ? 'warn' : 'ok',
        valor: d.medicamentos,
        detalle: resultado === 'alerta' ? `Alerta reportada por el paciente: ${d.medicamentos}.` : `Sin riesgo reportado: ${d.medicamentos}.`,
      }
    case 'examenes':
      if (!d.examenes || /no consultado/i.test(d.examenes)) {
        return { estado: 'idle', valor: 'No consultado', detalle: 'Pendiente de confirmar disponibilidad de exámenes preoperatorios.' }
      }
      return { estado: 'ok', valor: d.examenes, detalle: `Estado de exámenes informado en llamada: ${d.examenes}.` }
  }
}

function capsulasDe(intento: Intento | null, fila: Fila | null): Capsula[] {
  const i = intento && (!fila || !intento.filaId || intento.filaId === fila.id) ? intento : null
  const preguntas = i && EN_LINEA(i) ? preguntasDe(i) : ''

  return ORDEN.map((clave): Capsula => {
    const base = {
      clave,
      titulo: TITULO[clave],
      icono: ICONO[clave],
      indicacion: clave === 'ayuno' && fila?.indicaciones ? fila.indicaciones : undefined,
    }
    if (!i) {
      return {
        ...base,
        estado: 'idle',
        valor: 'Pendiente',
        detalle:
          clave === 'ayuno' && fila?.indicaciones
            ? `Indicación del cupo: ${fila.indicaciones}`
            : 'Se completará automáticamente durante la llamada con el paciente.',
      }
    }
    if (EN_LINEA(i)) {
      if (i.transcripcion.length > 0) {
        const enCurso = PREGUNTA[clave].test(preguntas)
        return enCurso
          ? { ...base, estado: 'extracting', valor: 'Verificando…', detalle: 'Eloísa está validando este punto en vivo.' }
          : { ...base, estado: 'idle', valor: 'Pendiente', detalle: 'Eloísa aún no consulta este punto en la llamada.' }
      }
      if (i.estado === 'marcando') {
        return {
          ...base,
          estado: 'idle',
          valor: 'Al contestar',
          detalle: 'Eloísa verificará este punto apenas conteste el paciente.',
        }
      }
      if (i.proposito === 'sondeo' && clave !== 'asistencia') {
        return {
          ...base,
          estado: 'idle',
          valor: 'En citación',
          detalle: 'Se valida una vez aprobada la citación oficial.',
        }
      }
      return {
        ...base,
        estado: 'extracting',
        valor: 'En llamada…',
        detalle:
          i.proposito === 'sondeo'
            ? 'Eloísa está consultando la disponibilidad en la llamada.'
            : 'Eloísa está validando este punto durante la llamada. El resultado se completará al colgar.',
      }
    }
    if (i.estado === 'completado' && !i.datos && i.transcripcion.length > 0) {
      return {
        ...base,
        estado: 'extracting',
        valor: 'Analizando…',
        detalle: 'Extrayendo datos clínicos de la transcripción.',
      }
    }
    if (i.estado === 'completado' && i.datos) return { ...base, ...desdeDatos(clave, i.datos, i.resultado, fila) }
    return { ...base, estado: 'idle', valor: 'Pendiente', detalle: 'Sin extracción estructurada disponible para este intento.' }
  })
}

/** Sello de estado en la esquina: forma distinta por estado, además del color. */
function Sello({ estado, reducirMovimiento }: { estado: EstadoCapsula; reducirMovimiento: boolean }) {
  if (estado === 'ok') {
    return (
      <span className="grid size-[18px] shrink-0 place-items-center rounded-full bg-[#D97757] text-[#8F3F21]" aria-hidden="true">
        <Check className="size-[11px]" strokeWidth={3} />
      </span>
    )
  }
  if (estado === 'warn') {
    return (
      <span className="grid size-[18px] shrink-0 place-items-center rounded-full bg-[#86600A] text-white" aria-hidden="true">
        <TriangleAlert className="size-[11px] -translate-y-px" strokeWidth={2.5} />
      </span>
    )
  }
  if (estado === 'extracting') {
    return (
      <span className="relative grid size-[18px] shrink-0 place-items-center" aria-hidden="true">
        {!reducirMovimiento && <span className="absolute inset-[3px] rounded-full border-[1.5px] border-[#D97757] animate-[eloisa-ping_1.8s_var(--eloisa-ease)_infinite]" />}
        <span className="size-2 rounded-full bg-[#D97757] shadow-[0_0_0_1px_#B0502C]" />
      </span>
    )
  }
  return null
}

export function ExtractionCapsules({ intento, fila }: ExtractionCapsulesProps) {
  const reducirMovimiento = useReducedMotion() ?? false
  const capsulas = capsulasDe(intento, fila)
  const [abierta, setAbierta] = useState<Clave | null>(null)
  const detalleActivo = abierta ? (capsulas.find((c) => c.clave === abierta) ?? null) : null
  const panelId = `${useId()}-detalle`
  const botones = useRef<Partial<Record<Clave, HTMLButtonElement | null>>>({})

  /** Cierra el detalle y devuelve el foco a la tarjeta que lo abrió. */
  const cerrar = () => {
    if (!abierta) return
    const origen = botones.current[abierta]
    setAbierta(null)
    origen?.focus()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape' && abierta) {
      e.stopPropagation()
      cerrar()
    }
  }

  return (
    <section className="flex flex-col" aria-label="Datos que verifica Eloísa" onKeyDown={onKeyDown}>
      <ul className="capsules__grid">
        {capsulas.map((c) => {
          const Icono = c.icono
          const seleccionada = abierta === c.clave
          const enVivo = c.estado === 'extracting'
          return (
            <li key={c.clave} className="min-w-0">
              <button
                ref={(el) => {
                  botones.current[c.clave] = el
                }}
                type="button"
                data-estado={c.estado}
                aria-busy={enVivo || undefined}
                aria-expanded={seleccionada}
                aria-controls={seleccionada ? panelId : undefined}
                onClick={() => setAbierta((prev) => (prev === c.clave ? null : c.clave))}
                className={`flex h-full min-h-[76px] w-full min-w-0 cursor-pointer flex-col gap-1.5 rounded-[12px] border px-3.5 py-3 text-left transition-[border-color,background-color,box-shadow,transform] duration-200 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B0502C] ${
                  FONDO[c.estado]
                } ${seleccionada ? SELECCION : BORDE[c.estado]}`}
              >
                <span className={`flex min-w-0 items-center gap-1.5 text-[13px] leading-[18px] font-medium transition-colors duration-200 ${CABEZA[c.estado]}`}>
                  <Icono className="size-[15px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{c.titulo}</span>
                  <Sello estado={c.estado} reducirMovimiento={reducirMovimiento} />
                </span>
                <span className="sr-only">{`, ${LECTURA[c.estado].toLowerCase()}: `}</span>
                <motion.span
                  key={`${c.estado}:${c.valor}`}
                  initial={reducirMovimiento ? { opacity: 0 } : { opacity: 0, filter: 'blur(2px)' }}
                  animate={reducirMovimiento ? { opacity: 1 } : { opacity: 1, filter: 'blur(0px)' }}
                  transition={{ duration: 0.22, ease: EASE }}
                  className={`line-clamp-2 text-[14px] leading-[1.35] [overflow-wrap:anywhere] ${VALOR[c.estado]}`}
                >
                  {enVivo && !reducirMovimiento ? (
                    <ShimmeringText text={c.valor} startOnView={false} duration={1.8} repeatDelay={0.4} spread={1.6} color="#5E544C" shimmerColor="#B0502C" />
                  ) : (
                    c.valor
                  )}
                </motion.span>
              </button>
            </li>
          )
        })}
      </ul>

      {/* El detalle se abre con altura animada: empuja el contenido de abajo sin saltos. */}
      <AnimatePresence initial={false}>
        {detalleActivo && (
          <motion.div
            key="detalle"
            id={panelId}
            role="region"
            aria-label={`Detalle de ${detalleActivo.titulo}`}
            initial={reducirMovimiento ? { opacity: 0 } : { opacity: 0, height: 0 }}
            animate={reducirMovimiento ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
            exit={reducirMovimiento ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: 0.24, ease: EASE }}
            className="overflow-hidden"
          >
            <div className="pt-2.5">
              <div className="flex items-start gap-3 rounded-[12px] border border-[#ECE5DD] bg-[#FAF8F4] py-2.5 pr-1.5 pl-3.5">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={detalleActivo.clave}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.12, ease: EASE }}
                    className="flex min-w-0 flex-1 flex-col gap-0.5 py-0.5"
                  >
                    <p className="flex flex-wrap items-baseline gap-x-2 text-[13px] leading-[1.4]">
                      <span className="font-semibold text-[#221C18]">{detalleActivo.titulo}</span>
                      <span className={`font-medium ${LECTURA_COLOR[detalleActivo.estado]}`}>{LECTURA[detalleActivo.estado]}</span>
                    </p>
                    <p className="text-[13px] leading-[1.45] text-pretty text-[#5E544C] [overflow-wrap:anywhere]">{detalleActivo.detalle}</p>
                    {/* La indicación del guion, solo si el detalle no la repite ya. */}
                    {detalleActivo.indicacion && !detalleActivo.detalle.includes(detalleActivo.indicacion) && (
                      <p className="text-[13px] leading-[1.45] text-pretty text-[#6B6158]">Indicación del guion: {detalleActivo.indicacion}</p>
                    )}
                  </motion.div>
                </AnimatePresence>
                <button
                  type="button"
                  onClick={cerrar}
                  aria-label={`Cerrar detalle de ${detalleActivo.titulo}`}
                  className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent p-0 text-[#5E544C] transition-[background-color,color] duration-150 hover:bg-[#FBEDE4] hover:text-[#221C18] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#B0502C]"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}
