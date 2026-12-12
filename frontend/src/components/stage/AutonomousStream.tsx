import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react'
import { Maximize2, MessageSquareText } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Dialog } from '@/components/ui'
import { Conversation, ConversationContent } from '@/components/ui/conversation'
import { horaDe, horaSegDe, nombreCorto } from '@/data/format'
import type { Evento, Intento } from '@/data/types'
import type { EstadoVoz } from './VoiceStatus'

export interface AutonomousStreamProps {
  eventos: Evento[]
  /** Fila en foco. Con null se muestra la actividad general reciente. */
  filaId: string | null
  /** Intento cuya transcripción se muestra en el chat en tiempo real. */
  intento: Intento | null
  estadoVoz?: EstadoVoz
  /** Líneas visibles en la cinta de actividad (3 o 4). */
  max?: number
}

type Vista = 'chat' | 'actividad'

const VENTANA_MS = 15 * 60_000
const SONDEO = /^(Sondeo:|Consulta disponibilidad)/
const EASE = [0.22, 1, 0.36, 1] as const

const VISTAS: { id: Vista; label: string }[] = [
  { id: 'chat', label: 'Chat' },
  { id: 'actividad', label: 'Registro' },
]

/** Alto fijo y compartido por las dos vistas: amplio para lectura y sin saltos al cambiar de pestaña. */
const ALTO = 'h-[196px] min-[961px]:h-[clamp(142px,19.5vh,224px)]'

const PROPOSITO: Record<Intento['proposito'], string> = {
  confirmacion: 'Confirmación',
  sondeo: 'Sondeo',
  citacion: 'Citación',
  aviso_cambio: 'Aviso de cambio',
}

const EN_LINEA = (i: Intento | null): boolean => !!i && (i.estado === 'marcando' || i.estado === 'en_curso')

function relevantes(eventos: Evento[], filaId: string | null, max: number): Evento[] {
  const ahora = Date.now()
  const orden = [...eventos].sort((a, b) => a.at.localeCompare(b.at))
  const out: Evento[] = []
  for (let k = orden.length - 1; k >= 0 && out.length < max; k--) {
    const e = orden[k]
    const deLaFila = filaId !== null && e.filaId === filaId
    const reciente = ahora - new Date(e.at).getTime() <= VENTANA_MS
    const general =
      reciente &&
      (e.actor === 'Sistema' || e.tipo === 'sistema' || SONDEO.test(e.texto) || (filaId === null && (e.tipo === 'llamada' || e.tipo === 'alerta')))
    if (deLaFila || general) out.push(e)
  }
  return out.reverse()
}

/** Quién tiene la palabra ahora mismo y cómo se dice. */
function turnoDe(estadoVoz: EstadoVoz, nombre: string, hayLineas: boolean): { lado: 'agente' | 'persona'; texto: string } {
  switch (estadoVoz) {
    case 'hablando':
      return { lado: 'agente', texto: 'Eloísa hablando…' }
    case 'en_llamada':
      return { lado: 'agente', texto: `Llamada en curso con ${nombre}` }
    case 'escuchando':
      return { lado: 'persona', texto: `Escuchando a ${nombre}…` }
    case 'marcando':
      return { lado: 'agente', texto: `Marcando a ${nombre}…` }
    default:
      return { lado: 'agente', texto: hayLineas ? 'Eloísa pensando…' : 'Llamada en curso…' }
  }
}

/** Tres puntos del sistema (`.typing`); con movimiento reducido quedan quietos. */
function Puntos({ lado }: { lado: 'agente' | 'persona' }) {
  return (
    <span
      className={`typing self-center! rounded-[14px]! px-2.5! py-2! ${lado === 'persona' ? 'border border-[#ECE5DD] bg-white!' : 'bg-[#FCF1EA]!'}`}
      aria-hidden="true"
    >
      <i />
      <i />
      <i />
    </span>
  )
}

export function TranscripcionDialog({ intento, onClose }: { intento: Intento; onClose: () => void }) {
  const nombre = nombreCorto(intento.destinatario) || 'Paciente'
  const cuando = EN_LINEA(intento) ? 'en curso' : horaDe(intento.inicio ?? intento.previsto)
  return (
    <Dialog
      title="Transcripción completa"
      sub={`${PROPOSITO[intento.proposito]} con ${intento.destinatario} · intento ${intento.numero} · ${cuando}`}
      onClose={onClose}
      width={640}
    >
      <Conversation className="tx-log" aria-label="Líneas de la llamada">
        <ConversationContent className="tx-log__content">
          {intento.transcripcion.length ? (
            intento.transcripcion.map((l, k) => (
              <div key={k} className="tx-line" data-quien={l.quien}>
                <span className="tx-line__who">{l.quien === 'agente' ? 'Eloísa' : nombre}</span>
                <p className="tx-line__text">{l.texto}</p>
              </div>
            ))
          ) : (
            <p className="tx-empty">Esta llamada todavía no tiene líneas.</p>
          )}
        </ConversationContent>
      </Conversation>
    </Dialog>
  )
}

export function AutonomousStream({ eventos, filaId, intento, estadoVoz = null, max = 4 }: AutonomousStreamProps) {
  const uid = useId()
  const reducirMovimiento = useReducedMotion() ?? false
  const [abierto, setAbierto] = useState<Intento | null>(null)
  const enLinea = EN_LINEA(intento)
  const lineasChat = intento?.transcripcion ?? []
  const tieneMensajes = lineasChat.length > 0
  const [modoManual, setModoManual] = useState<Vista | null>(null)

  useEffect(() => {
    // Al empezar una llamada nueva o cambiar de fila, vuelve a automático para priorizar el chat en vivo.
    setModoManual(null)
  }, [filaId, intento?.id])

  const tabActiva: Vista = modoManual ?? 'chat'
  const lineas = useMemo(() => relevantes(eventos, filaId, Math.min(4, Math.max(3, max))), [eventos, filaId, max])
  const visible = abierto && intento && intento.id === abierto.id ? intento : abierto
  const nombrePaciente = intento ? nombreCorto(intento.destinatario) || 'Paciente' : 'Paciente'
  const turno = turnoDe(estadoVoz, nombrePaciente, tieneMensajes)

  // En llamada prioriza el estado en vivo; en reposo sigue a la pestaña seleccionada.
  const titulo = enLinea ? 'Chat en vivo' : tabActiva === 'chat' ? 'Chat' : 'Registro'
  const contexto = intento && (enLinea || (tabActiva === 'chat' && tieneMensajes)) ? `${PROPOSITO[intento.proposito]} con ${nombrePaciente}` : null

  const tabId = (v: Vista) => `${uid}-tab-${v}`
  const panelId = `${uid}-panel`

  /** Patrón de pestañas: flechas, Inicio y Fin mueven la selección y el foco. */
  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const destino: Vista | null =
      e.key === 'Home' ? 'chat' : e.key === 'End' ? 'actividad' : e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? (tabActiva === 'chat' ? 'actividad' : 'chat') : null
    if (!destino) return
    e.preventDefault()
    setModoManual(destino)
    document.getElementById(tabId(destino))?.focus()
  }

  const entrada = reducirMovimiento ? { opacity: 0 } : { opacity: 0, y: 6 }

  return (
    <section
      className="flex shrink-0 flex-col overflow-hidden rounded-[16px] border border-[#ECE5DD] bg-[#FEFCFA] shadow-[0_1px_2px_rgba(34, 28, 24,0.03)]"
      aria-label="Conversación y actividad de Eloísa"
    >
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-[#F1EFEC] bg-white px-4 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="eloisa-presence-dot" data-active={enLinea} aria-hidden="true" />
          <h3 className="shrink-0 text-[13px] leading-[18px] font-semibold tracking-normal text-[#221C18]">{titulo}</h3>
          {contexto && <span className="min-w-0 truncate text-[13px] leading-[18px] text-[#6B6158]">{contexto}</span>}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <div role="tablist" aria-label="Vista" className="flex items-center gap-0.5 rounded-[8px] bg-[#F7F3EE] p-0.5" onKeyDown={onTabKey}>
            {VISTAS.map((v) => {
              const activa = tabActiva === v.id
              return (
                <button
                  key={v.id}
                  id={tabId(v.id)}
                  type="button"
                  role="tab"
                  aria-selected={activa}
                  aria-controls={panelId}
                  tabIndex={activa ? 0 : -1}
                  onClick={() => setModoManual(v.id)}
                  className={`h-6 cursor-pointer rounded-[6px] border-0 px-2.5 py-0 text-[12px] font-medium transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#B0502C] ${
                    activa ? 'bg-white text-[#221C18] shadow-[0_1px_2px_rgba(34, 28, 24,0.06)]' : 'bg-transparent text-[#6B6158] hover:text-[#221C18]'
                  }`}
                >
                  {v.label}
                </button>
              )
            })}
          </div>

          {intento && tieneMensajes && (
            <>
              <span className="mx-0.5 h-4 w-px bg-[#ECE5DD]" aria-hidden="true" />
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => setAbierto(intento)}
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[6px] border-0 bg-transparent px-2 py-0 text-[13px] font-medium text-[#B0502C] transition-[background-color] duration-150 hover:bg-[#FBEDE4] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#B0502C]"
              >
                <Maximize2 className="size-3.5" strokeWidth={2} aria-hidden="true" />
                Ver completa
              </button>
            </>
          )}
        </div>
      </header>

      <div id={panelId} role="tabpanel" aria-labelledby={tabId(tabActiva)}>
        {tabActiva === 'chat' ? (
          tieneMensajes && intento ? (
            <Conversation className={ALTO} aria-label="Conversación de la llamada">
              <ConversationContent className="flex flex-col gap-1.5 px-4 py-3">
                {/* Se monta de nuevo con cada llamada: lo ya dicho no se vuelve a animar. */}
                <AnimatePresence key={intento.id} initial={false}>
                  {lineasChat.map((l, k) => {
                    const esEloisa = l.quien === 'agente'
                    const abreTurno = k === 0 || lineasChat[k - 1].quien !== l.quien
                    const cierraTurno = k === lineasChat.length - 1 || lineasChat[k + 1].quien !== l.quien
                    const cola = cierraTurno ? (esEloisa ? 'rounded-bl-[4px]' : 'rounded-br-[4px]') : ''
                    return (
                      <motion.div
                        key={k}
                        initial={entrada}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.24, ease: EASE }}
                        className={`flex flex-col ${esEloisa ? 'items-start' : 'items-end'} ${abreTurno && k > 0 ? 'mt-2' : ''}`}
                      >
                        {abreTurno && (
                          <span className={`mb-1 px-1 text-[12px] leading-none font-medium ${esEloisa ? 'text-[#B0502C]' : 'text-[#6B6158]'}`}>
                            {esEloisa ? 'Eloísa' : nombrePaciente}
                          </span>
                        )}
                        <p
                          className={`m-0 max-w-[85%] rounded-[16px] px-3.5 py-2 text-[13.5px] leading-[1.45] text-pretty text-[#221C18] [overflow-wrap:anywhere] ${cola} ${
                            esEloisa ? 'bg-[#FCEFE6]' : 'border border-[#E8E0D7] bg-white shadow-[0_1px_2px_rgba(34, 28, 24,0.04)]'
                          }`}
                        >
                          {l.texto}
                        </p>
                      </motion.div>
                    )
                  })}

                  {enLinea && (
                    <motion.div
                      key="turno"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.18, ease: EASE }}
                      className={`mt-2 flex items-center gap-2 ${turno.lado === 'persona' ? 'flex-row-reverse self-end' : 'self-start'}`}
                      aria-hidden="true"
                    >
                      <Puntos lado={turno.lado} />
                      <span className="text-[12px] text-[#6B6158]">{turno.texto}</span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </ConversationContent>
            </Conversation>
          ) : (
            <div className={`${ALTO} flex flex-col items-center justify-center gap-2 px-6 text-center`}>
              {enLinea ? (
                <>
                  <span className="flex items-center gap-2">
                    <Puntos lado="agente" />
                    <span className="text-[13px] font-medium text-[#221C18]">{turno.texto}</span>
                  </span>
                  <span className="max-w-[44ch] text-[13px] leading-[1.45] text-pretty text-[#6B6158]">
                    {estadoVoz === 'marcando'
                      ? 'Esperando que conteste…'
                      : 'La transcripción completa y los datos clínicos aparecerán automáticamente al colgar.'}
                  </span>
                </>
              ) : (
                <>
                  <span className="grid size-8 place-items-center rounded-full bg-[#FCEFE6] text-[#B0502C]" aria-hidden="true">
                    <MessageSquareText className="size-4" strokeWidth={1.75} />
                  </span>
                  <span className="max-w-[44ch] text-[13px] leading-[1.45] text-pretty text-[#6B6158]">
                    {intento && !tieneMensajes && intento.estado !== 'programado'
                      ? 'La última llamada no dejó transcripción.'
                      : 'La transcripción en vivo aparecerá aquí al iniciar la llamada.'}
                  </span>
                </>
              )}
            </div>
          )
        ) : (
          <div className={`${ALTO} overflow-y-auto overscroll-contain px-4 py-3`}>
            <ol className="stream__list" role="log" aria-live="polite" aria-relevant="additions" aria-label="Actividad reciente">
              {lineas.length ? (
                lineas.map((e) => (
                  <li key={e.id} className="stream__line" title={e.texto}>
                    <time className="stream__time" dateTime={e.at}>
                      {horaSegDe(e.at)}
                    </time>
                    <span className="stream__sep" aria-hidden="true">
                      {' · '}
                    </span>
                    <span className="stream__text">{e.texto}</span>
                  </li>
                ))
              ) : (
                <li className="stream__line stream__empty">{filaId ? 'Sin actividad para esta cirugía todavía.' : 'Sin actividad reciente.'}</li>
              )}
            </ol>
          </div>
        )}
      </div>

      {visible && <TranscripcionDialog intento={visible} onClose={() => setAbierto(null)} />}
    </section>
  )
}
