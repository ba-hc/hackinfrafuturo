import { gsap, useMotion } from '../../motion'
import {
  CalendarCheck,
  Check,
  CircleCheck,
  OctagonAlert,
  Phone,
  ShieldCheck,
  TriangleAlert,
  UserRoundSearch,
  XCircle,
  type LucideIcon,
} from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useNow } from '@/components/ui'
import { nombreCorto } from '@/data/format'
import { useStore } from '@/data/store'
import type { EstadoContacto, Evento, Fila, Intento, Reemplazo } from '@/data/types'
import { AutonomousStream } from './AutonomousStream'
import { ExtractionCapsules } from './ExtractionCapsules'
import { VoiceStatus, type EstadoVoz } from './VoiceStatus'

export interface EloisaStageProps {
  filaEnFoco: Fila | null
  /** Intento activo o el último relevante para la fila en foco. */
  intento: Intento | null
  eventos: Evento[]
  onLlamarFila: (id: string) => void
  onIniciarRonda: () => void
  onAbrirDemo?: () => void
  onCancelarDemo?: (filaId?: string | null) => void
  cancelandoDemo?: boolean
  pendientesCount: number
}

type Incidencia = { tono: 'risk' | 'severe'; titulo: string; texto: string }
/** `skip`: el flujo siguió sin necesitar este paso (la titular confirmó y no hubo que sondear). */
type PasoEstado = 'done' | 'active' | 'warn' | 'idle' | 'skip'
interface Paso {
  id: string
  label: string
  estado: PasoEstado
  /** Solo durante una llamada real de este paso: el nodo late. */
  vivo: boolean
}
interface Impacto {
  tono: 'ok' | 'info' | 'warn'
  icono: LucideIcon
  texto: string
}

const EASE = [0.22, 1, 0.36, 1] as const

const EN_LINEA = (i: Intento | null): boolean => !!i && (i.estado === 'marcando' || i.estado === 'en_curso')

/** La titular respondió algo concreto: el paso de confirmar ya se hizo, para bien o para mal. */
const RESPONDIO: EstadoContacto[] = ['confirmada', 'posterga', 'rechaza', 'alerta', 'riesgo_grave', 'no_confirmada']
const EN_RIESGO: EstadoContacto[] = ['alerta', 'riesgo_grave', 'posterga', 'no_confirmada', 'rechaza']

const mmss = (seg: number) => `${String(Math.floor(seg / 60)).padStart(2, '0')}:${String(seg % 60).padStart(2, '0')}`

/** Quién tiene la palabra: la última línea que llegó o llamada activa en proveedor. */
function estadoVozDe(i: Intento | null): EstadoVoz {
  if (!i || !EN_LINEA(i)) return null
  if (i.estado === 'marcando') return 'marcando'
  const ultima = i.transcripcion[i.transcripcion.length - 1]
  if (!ultima) return 'en_llamada'
  return ultima.quien === 'agente' ? 'hablando' : 'escuchando'
}

const TEMAS: [RegExp, string][] = [
  [/urgencia|131/i, 'Derivando a una persona del equipo'],
  [/liberar un cupo|disponibilidad/i, 'Consultando disponibilidad por cupo liberado'],
  [/aprob[oó] asignarle/i, 'Comunicando citación oficial'],
  [/repite|le indica/i, 'Repasando la indicación de ayuno'],
  [/medicamento|anticoagulante/i, 'Preguntando por medicamentos'],
  [/ex[aá]menes/i, 'Preguntando por exámenes'],
  [/cambio|reasign/i, 'Avisando el cambio'],
  [/buen d[ií]a|queda registrad|lo anoto/i, 'Cerrando la llamada'],
  [/le habla Eloísa/i, 'Presentándose'],
]

const ACCION_EN_CURSO: Record<Intento['proposito'], string> = {
  confirmacion: 'confirmando asistencia y preparación',
  sondeo: 'consultando disponibilidad por cupo liberado',
  citacion: 'comunicando citación oficial',
  aviso_cambio: 'avisando cambio de hora',
}

function accionDe(i: Intento | null, fila: Fila | null): string {
  if (i && EN_LINEA(i)) {
    const nombre = nombreCorto(i.destinatario) || 'la persona'
    if (i.estado === 'marcando') return `Marcando a ${nombre}…`
    const ultima = i.transcripcion[i.transcripcion.length - 1]
    if (!ultima) return `En llamada con ${nombre} · ${ACCION_EN_CURSO[i.proposito]}`
    if (ultima.quien === 'persona') return `Escuchando a ${nombre}…`
    const tema = TEMAS.find(([re]) => re.test(ultima.texto))
    return tema ? `${tema[1]}…` : `En llamada con ${nombre}…`
  }
  if (i && i.estado === 'completado' && !i.datos && i.transcripcion.length > 0) {
    return 'Analizando conversación y datos clínicos…'
  }
  if (!fila) return 'Agrega una cirugía para empezar.'
  if (fila.estadoContacto === 'pendiente' && fila.estadoCirugia === 'programada') {
    return 'Lista para llamar'
  }
  if (fila.estadoCupo === 'reasignado' || fila.estadoContacto === 'confirmada' || fila.estadoCirugia === 'realizada') {
    return 'Cupo cubierto'
  }
  if (fila.estadoCupo === 'en_riesgo' || EN_RIESGO.includes(fila.estadoContacto)) {
    return 'Revisión pendiente'
  }
  return 'Llamada finalizada'
}

function incidenciaDe(i: Intento | null): Incidencia | null {
  if (!i) return null
  if (i.estado === 'incierto') {
    return { tono: 'risk', titulo: 'Llamada incierta.', texto: 'Revísala antes de volver a marcar.' }
  }
  if (i.estado !== 'completado') return null
  const cita = i.cita ? `«${i.cita}»` : null
  switch (i.resultado) {
    case 'riesgo_grave':
      return { tono: 'severe', titulo: 'Revisión prioritaria.', texto: cita ?? 'Riesgo grave declarado en la llamada.' }
    case 'alerta':
      return { tono: 'risk', titulo: 'Requiere revisión.', texto: cita ?? 'Coordinación decide si se mantiene.' }
    case 'rechaza':
      return { tono: 'risk', titulo: 'Pide hablar con su médico.', texto: cita ?? 'Pasa a revisión humana.' }
    case 'posterga':
      return { tono: 'risk', titulo: 'No puede asistir.', texto: cita ?? 'El cupo queda en riesgo.' }
    default:
      return null
  }
}

// ---------- Avance del cupo: de confirmar a la titular a dejar el pabellón cubierto ----------

function pasosFlujo(fila: Fila, intento: Intento | null, reemplazo: Reemplazo | undefined): Paso[] {
  const prop = intento && EN_LINEA(intento) ? intento.proposito : null
  const contacto = fila.estadoContacto
  const reasignado = fila.estadoCupo === 'reasignado' || reemplazo?.estado === 'ratificado'
  const respuestas = reemplazo ? Object.values(reemplazo.respuestas) : []
  const hayDisponible = respuestas.some((v) => v === 'disponible' || v === 'condicion')

  // 1. Confirmar titular
  const vivo1 = prop === 'confirmacion'
  const p1: PasoEstado = vivo1
    ? 'active'
    : reemplazo || fila.estadoCupo !== 'asignado'
      ? 'done'
      : contacto === 'revision'
        ? 'warn'
        : contacto === 'llamando' || contacto === 'reintento'
          ? 'active'
          : RESPONDIO.includes(contacto)
            ? 'done'
            : 'idle'

  // 2. Detectar riesgo
  const enRiesgo = fila.estadoCupo === 'en_riesgo' || EN_RIESGO.includes(contacto) || fila.estadoCirugia === 'suspendida'
  const p2: PasoEstado = contacto === 'confirmada' || reasignado || reemplazo ? 'done' : enRiesgo ? 'warn' : 'idle'

  // 3. Sondear reemplazo
  const vivo3 = prop === 'sondeo' || respuestas.includes('llamando')
  const p3: PasoEstado =
    reasignado || reemplazo?.estado === 'citando' || reemplazo?.estado === 'decidir' || hayDisponible
      ? 'done'
      : vivo3 || reemplazo?.estado === 'sondeando' || reemplazo?.estado === 'buscando'
        ? 'active'
        : reemplazo?.estado === 'agotado'
          ? 'warn'
          : 'idle'

  // 4. Pabellón cubierto
  const vivo4 = prop === 'citacion'
  const p4: PasoEstado =
    reasignado || contacto === 'confirmada' || fila.estadoCirugia === 'realizada'
      ? 'done'
      : vivo4 || reemplazo?.estado === 'citando'
        ? 'active'
        : 'idle'

  return [
    { id: 'titular', label: 'Confirmar titular', estado: p1, vivo: vivo1 },
    { id: 'riesgo', label: 'Detectar riesgo', estado: p2, vivo: false },
    { id: 'sondeo', label: 'Sondear reemplazo', estado: p3 === 'idle' && p4 === 'done' ? 'skip' : p3, vivo: vivo3 },
    { id: 'cubierto', label: 'Pabellón cubierto', estado: p4, vivo: vivo4 },
  ]
}

/** Qué protege Eloísa ahora mismo, en una línea y en lenguaje de pabellón. */
function impactoDe(fila: Fila, intento: Intento | null, reemplazo: Reemplazo | undefined): Impacto {
  const prop = intento && EN_LINEA(intento) ? intento.proposito : null
  const min = fila.duracion
  // Sin duración registrada no se inventa un número.
  const cupo = min ? `${min} min de pabellón` : 'el cupo de pabellón'
  const respuestas = reemplazo ? Object.values(reemplazo.respuestas) : []
  const hayDisponible = respuestas.some((v) => v === 'disponible' || v === 'condicion')

  if (fila.estadoCirugia === 'realizada') return { tono: 'ok', icono: CircleCheck, texto: 'Cirugía realizada en su cupo' }
  if (fila.estadoCupo === 'reasignado' || reemplazo?.estado === 'ratificado') {
    return {
      tono: 'ok',
      icono: CircleCheck,
      texto: min
        ? `Pabellón cubierto: ${min} min recuperados con un paciente de reemplazo`
        : 'Pabellón cubierto: cupo recuperado con un paciente de reemplazo',
    }
  }
  if (fila.estadoContacto === 'confirmada') {
    const nombre = nombreCorto(fila.paciente)
    return {
      tono: 'ok',
      icono: CircleCheck,
      texto: nombre ? `Pabellón cubierto: ${nombre} confirmó su asistencia` : 'Pabellón cubierto: asistencia confirmada',
    }
  }
  if (prop === 'citacion' || reemplazo?.estado === 'citando') {
    return { tono: 'info', icono: CalendarCheck, texto: `Citando al reemplazo para no perder ${cupo}` }
  }
  if (reemplazo?.estado === 'decidir' || hayDisponible) {
    return { tono: 'ok', icono: ShieldCheck, texto: 'Cupo resguardado: paciente de reemplazo listo para confirmar' }
  }
  if (reemplazo?.estado === 'agotado') {
    return { tono: 'warn', icono: TriangleAlert, texto: 'Sin reemplazos disponibles: coordinación decide el destino del cupo' }
  }
  if (reemplazo || prop === 'sondeo') {
    return { tono: 'info', icono: UserRoundSearch, texto: `Buscando un paciente preparado para cubrir ${cupo}` }
  }
  if (fila.estadoCupo === 'en_riesgo' || EN_RIESGO.includes(fila.estadoContacto) || fila.estadoCirugia === 'suspendida') {
    return { tono: 'warn', icono: TriangleAlert, texto: `Riesgo detectado a tiempo: coordinación decide antes de perder ${cupo}` }
  }
  if (fila.estadoContacto === 'revision') {
    return { tono: 'warn', icono: TriangleAlert, texto: 'Llamada por revisar: el cupo sigue reservado mientras coordinación decide' }
  }
  if (fila.estadoContacto === 'reintento') {
    return { tono: 'info', icono: ShieldCheck, texto: `Sin respuesta todavía: Eloísa reintentará para proteger ${cupo}` }
  }
  return { tono: 'info', icono: ShieldCheck, texto: `Protegiendo ${cupo} para evitar una cancelación de último minuto` }
}

const LECTURA_PASO: Record<PasoEstado, string> = {
  done: 'hecho',
  active: 'en curso',
  warn: 'requiere revisión',
  idle: 'pendiente',
  skip: 'no fue necesario',
}

const ETIQUETA_PASO: Record<PasoEstado, string> = {
  done: 'font-medium text-[#221C18]',
  active: 'font-semibold text-[#B0502C]',
  warn: 'font-semibold text-[#7A5506]',
  idle: 'font-medium text-[#6B6158]',
  skip: 'font-medium text-[#6B6158]',
}

const TONO_IMPACTO: Record<Impacto['tono'], { texto: string; icono: string }> = {
  ok: { texto: 'text-[#2F6B4E]', icono: 'text-[#2F6B4E]' },
  info: { texto: 'text-[#5E544C]', icono: 'text-[#B0502C]' },
  warn: { texto: 'text-[#7A5506]', icono: 'text-[#86600A]' },
}

/** Nodo de 20px: cada estado cambia de forma, no solo de color. */
function NodoPaso({ estado, vivo }: { estado: PasoEstado; vivo: boolean }) {
  const base = 'relative grid size-5 shrink-0 place-items-center rounded-full transition-[background-color,border-color,color] duration-200'
  switch (estado) {
    case 'done':
      return (
        <span className={`${base} border border-[#F0C3A9] bg-[#FBEDE4] text-[#B0502C]`}>
          <Check className="size-3" strokeWidth={3} />
        </span>
      )
    case 'active':
      return (
        <span className={`${base} border-[1.5px] border-[#B0502C] bg-white`}>
          {vivo && (
            <span className="absolute -inset-[5px] rounded-full border-[1.5px] border-[#D97757] animate-[eloisa-ping_1.8s_var(--eloisa-ease)_infinite]" />
          )}
          <span className="size-2 rounded-full bg-[#B0502C]" />
        </span>
      )
    case 'warn':
      return (
        <span className={`${base} border border-[#A87C00] bg-[#FCF4D4] text-[#86600A]`}>
          <TriangleAlert className="size-[11px] -translate-y-px" strokeWidth={2.5} />
        </span>
      )
    case 'skip':
      return (
        <span className={`${base} border-[1.5px] border-dashed border-[#D6CCC1] bg-white`}>
          <span className="h-[1.5px] w-2 rounded-full bg-[#D6CCC1]" />
        </span>
      )
    default:
      return (
        <span className={`${base} border-[1.5px] border-[#DDD4CA] bg-white`}>
          <span className="size-1.5 rounded-full bg-[#D6CCC1]" />
        </span>
      )
  }
}

function Avance({ pasos, impacto }: { pasos: Paso[]; impacto: Impacto | null }) {
  const reducirMovimiento = useReducedMotion() ?? false
  const Icono = impacto?.icono
  const tono = impacto ? TONO_IMPACTO[impacto.tono] : null
  return (
    <div className="flex flex-col gap-2.5">
      <ol className="m-0 grid list-none grid-cols-4 p-0" aria-label="Avance de Eloísa en esta cirugía">
        {pasos.map((p, k) => {
          const siguiente = pasos[k + 1]
          // El tramo se llena cuando el flujo ya pasó por este paso.
          const lleno = p.estado === 'done' || p.estado === 'skip'
          return (
            <li key={p.id} className="flex min-w-0 flex-col gap-1.5" aria-current={p.estado === 'active' ? 'step' : undefined}>
              <div className="flex items-center" aria-hidden="true">
                <NodoPaso estado={p.estado} vivo={p.vivo} />
                {siguiente && (
                  <span className="relative mx-2 h-[2px] flex-1 overflow-hidden rounded-full bg-[#ECE5DD]">
                    <span
                      className={`absolute inset-0 origin-left rounded-full bg-[#D97757] transition-transform duration-[400ms] ${lleno ? 'scale-x-100' : 'scale-x-0'}`}
                    />
                  </span>
                )}
              </div>
              <span className={`pr-2 text-[13px] leading-[1.25] text-balance transition-colors duration-200 ${ETIQUETA_PASO[p.estado]}`}>
                {p.label}
                <span className="sr-only">{`: ${LECTURA_PASO[p.estado]}`}</span>
              </span>
            </li>
          )
        })}
      </ol>

      {impacto && Icono && tono && (
        <AnimatePresence mode="wait" initial={false}>
          <motion.p
            key={impacto.texto}
            initial={reducirMovimiento ? { opacity: 0 } : { opacity: 0, filter: 'blur(2px)' }}
            animate={reducirMovimiento ? { opacity: 1 } : { opacity: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: EASE }}
            className={`flex items-start gap-2 text-[13px] leading-[1.4] text-pretty ${tono.texto}`}
          >
            <Icono className={`mt-px size-[15px] shrink-0 ${tono.icono}`} strokeWidth={1.9} aria-hidden="true" />
            <span>{impacto.texto}</span>
          </motion.p>
        </AnimatePresence>
      )}
    </div>
  )
}

/** Se aísla para que solo el cronómetro se vuelva a pintar cada segundo. */
function Cronometro({ desde }: { desde: string }) {
  const now = useNow(1000)
  const seg = Math.max(0, Math.floor((now - new Date(desde).getTime()) / 1000))
  return (
    <span className="stage__timer" role="timer">
      <span className="stage__timer-dot" aria-hidden="true" />
      <span className="sr-only">Duración de la llamada: </span>
      {mmss(seg)}
    </span>
  )
}

export function EloisaStage({
  filaEnFoco: fila,
  intento,
  eventos,
  onLlamarFila,
  onIniciarRonda,
  onAbrirDemo,
  onCancelarDemo,
  cancelandoDemo = false,
  pendientesCount,
}: EloisaStageProps) {
  const reemplazos = useStore((s) => s.reemplazos)

  const detail = useMotion<HTMLElement>(fila?.id ?? '', (el) => {
    gsap.from(el.querySelectorAll('.stage__head,.voice-readout,.call-script'), {
      opacity: 0.25,
      x: 6,
      duration: 0.18,
      ease: 'power3.out',
      clearProps: 'opacity,transform',
    })
  })
  const enLinea = EN_LINEA(intento)
  const vacio = !fila && !enLinea
  const estadoVoz = estadoVozDe(intento)
  const accion = accionDe(intento, fila)
  const incidencia = enLinea ? null : incidenciaDe(intento)
  const cerrada = useStore((s) => !!fila && s.jornadasCerradas.includes(fila.fecha))
  const puedeLlamar = !cerrada && !!fila && fila.estadoContacto === 'pendiente' && fila.estadoCirugia === 'programada'
  const lugar = fila ? [fila.pabellon, fila.especialidad].filter(Boolean) : []
  const reemplazo = fila ? reemplazos.find((r) => r.filaId === fila.id) : undefined
  const mostrarImpacto = !!fila && (enLinea || fila.estadoContacto !== 'pendiente' || fila.estadoCupo !== 'asignado' || !!reemplazo)
  const mostrarCancelar = enLinea && !!onCancelarDemo
  const hayRonda = pendientesCount > (puedeLlamar ? 1 : 0)
  const mostrarLlamadas = !cerrada && !enLinea && (puedeLlamar || hayRonda)

  return (
    <section ref={detail} className="stage" aria-label="Eloísa" data-en-llamada={enLinea}>
      <header className="stage__head">
        {fila && (
          <span className="initials" aria-hidden="true">
            {fila.paciente
              .trim()
              .split(/ +/)
              .slice(0, 2)
              .map((n) => n[0])
              .join('')
              .toUpperCase()}
          </span>
        )}
        <div className="stage__slot">
          {fila && (
            <>
              <time>{fila.hora || '--:--'}</time> · {lugar.join(' · ') || 'Sin pabellón'}
              {fila.duracion ? ' · ' + fila.duracion + ' min' : ''}
            </>
          )}
        </div>
        <h2 className="stage__paciente" data-vacio={!fila || !fila.paciente}>
          {fila ? fila.paciente || 'Paciente sin nombre' : 'Sin cirugías para este día'}
        </h2>
        {fila?.telefono && <p className="patient-number">{fila.telefono}</p>}
        {enLinea && intento && <Cronometro desde={intento.inicio ?? intento.previsto} />}
      </header>

      {fila && mostrarImpacto && <Avance pasos={pasosFlujo(fila, intento, reemplazo)} impacto={impactoDe(fila, intento, reemplazo)} />}

      <div className="stage__center">
        <VoiceStatus estadoVoz={estadoVoz} accionActual={cerrada ? 'Jornada cerrada' : accion} />

        {vacio
          ? onAbrirDemo && (
              <div className="stage__actions">
                <button type="button" className="btn btn--primary" onClick={onAbrirDemo}>
                  <Phone size={16} aria-hidden="true" />
                  Preparar demo
                </button>
              </div>
            )
          : (mostrarCancelar || mostrarLlamadas) && (
              <div className="stage__actions">
                {mostrarCancelar && (
                  <button
                    type="button"
                    disabled={cancelandoDemo}
                    onClick={() => onCancelarDemo?.(fila?.id ?? null)}
                    className="btn btn--danger"
                  >
                    <XCircle size={16} aria-hidden="true" />
                    {cancelandoDemo ? 'Cancelando demo…' : 'Cancelar demo'}
                  </button>
                )}

                {mostrarLlamadas && (
                  <>
                    {puedeLlamar && fila && (
                      <button type="button" className="btn btn--primary" onClick={() => onLlamarFila(fila.id)}>
                        <Phone size={16} aria-hidden="true" />
                        Llamar ahora
                      </button>
                    )}
                    {hayRonda && (
                      <button type="button" className={`btn ${puedeLlamar ? '' : 'btn--primary'}`} onClick={onIniciarRonda}>
                        Iniciar ronda <span className="tnum">({pendientesCount})</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
      </div>

      {incidencia && (
        <p className="stage-incidencia" data-tono={incidencia.tono} role="status">
          {incidencia.tono === 'severe' ? <OctagonAlert aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
          <span>
            <strong>{incidencia.titulo}</strong> {incidencia.texto}
          </span>
        </p>
      )}

      {fila && cerrada ? (
        <p>La jornada está cerrada. Puedes reabrirla en Jornada.</p>
      ) : fila && !intento && !enLinea && fila.estadoContacto === 'pendiente' ? (
        <div className="call-script">
          <h3>Antes de llamar</h3>
          <p>Eloísa verificará la identidad, la asistencia y la preparación de {nombreCorto(fila.paciente) || 'la persona'}.</p>
          <h3>Indicaciones registradas</h3>
          <p>{fila.indicaciones || 'Sin indicaciones en la tabla.'}</p>
        </div>
      ) : (
        fila && <AutonomousStream eventos={eventos} filaId={fila.id} intento={intento} estadoVoz={estadoVoz} />
      )}
      {/* Cápsulas clínicas visibles solo cuando la llamada ya inició o dejó resultados. */}
      {!vacio && (enLinea || !!intento) && <ExtractionCapsules key={intento?.id} intento={intento} fila={fila} />}
    </section>
  )
}
