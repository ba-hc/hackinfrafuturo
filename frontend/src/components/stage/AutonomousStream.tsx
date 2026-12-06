import { useMemo, useState } from 'react'
import { Dialog } from '@/components/ui'
import { Conversation, ConversationContent } from '@/components/ui/conversation'
import { horaDe, horaSegDe } from '@/data/format'
import type { Evento, Intento } from '@/data/types'

export interface AutonomousStreamProps {
  eventos: Evento[]
  /** Fila en foco. Con null se muestra la actividad general reciente. */
  filaId: string | null
  /** Intento cuya transcripción se puede abrir. */
  intento: Intento | null
  /** Líneas visibles en la cinta (3 o 4). */
  max?: number
}

const VENTANA_MS = 15 * 60_000 // lo general (sistema, sondeo) solo si es de los últimos 15 minutos
const SONDEO = /^(Sondeo:|Consulta disponibilidad)/

const PROPOSITO: Record<Intento['proposito'], string> = {
  confirmacion: 'Confirmación',
  sondeo: 'Sondeo',
  citacion: 'Citación',
  aviso_cambio: 'Aviso de cambio',
}

const EN_LINEA = (i: Intento) => i.estado === 'marcando' || i.estado === 'en_curso'

/** Lo de la fila en foco, más lo reciente del sistema y del sondeo de reemplazos. */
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

function TranscripcionDialog({ intento, onClose }: { intento: Intento; onClose: () => void }) {
  const nombre = intento.destinatario.split(' ')[0] || 'Paciente'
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

export function AutonomousStream({ eventos, filaId, intento, max = 4 }: AutonomousStreamProps) {
  // Se guarda el intento abierto: si la ronda pasa a otra llamada, el diálogo no cambia de persona.
  const [abierto, setAbierto] = useState<Intento | null>(null)
  const lineas = useMemo(() => relevantes(eventos, filaId, Math.min(4, Math.max(3, max))), [eventos, filaId, max])
  const visible = abierto && intento && intento.id === abierto.id ? intento : abierto

  return (
    <section className="stream" aria-label="Actividad de Eloísa">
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
          <li className="stream__line stream__empty">{filaId ? 'Sin actividad para esta cirugía.' : 'Sin actividad reciente.'}</li>
        )}
      </ol>

      {intento && intento.transcripcion.length > 0 && (
        <div className="stream__foot">
          <button type="button" className="stream__link" aria-haspopup="dialog" onClick={() => setAbierto(intento)}>
            Ver transcripción completa
          </button>
        </div>
      )}

      {visible && <TranscripcionDialog intento={visible} onClose={() => setAbierto(null)} />}
    </section>
  )
}
