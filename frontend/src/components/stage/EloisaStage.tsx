import { OctagonAlert, Phone, TriangleAlert } from 'lucide-react'
import { useNow } from '@/components/ui'
import { nombreCorto, plural } from '@/data/format'
import type { Evento, Fila, Intento } from '@/data/types'
import { AutonomousStream } from './AutonomousStream'
import { ExtractionCapsules } from './ExtractionCapsules'
import { OrbWrapper, type EstadoVoz } from './OrbWrapper'

export interface EloisaStageProps {
  filaEnFoco: Fila | null
  /** Intento activo o el último relevante para la fila en foco. */
  intento: Intento | null
  eventos: Evento[]
  onLlamarFila: (id: string) => void
  onIniciarRonda: () => void
  pendientesCount: number
}

type Incidencia = { tono: 'risk' | 'severe'; titulo: string; texto: string }

const EN_LINEA = (i: Intento | null): i is Intento => !!i && (i.estado === 'marcando' || i.estado === 'en_curso')

const mmss = (seg: number) => `${String(Math.floor(seg / 60)).padStart(2, '0')}:${String(seg % 60).padStart(2, '0')}`

/** Quién tiene la palabra: la última línea que llegó del proveedor. */
function estadoVozDe(i: Intento | null): EstadoVoz {
  if (!EN_LINEA(i)) return null
  if (i.estado === 'marcando') return 'marcando'
  const ultima = i.transcripcion[i.transcripcion.length - 1]
  if (!ultima) return 'pensando'
  return ultima.quien === 'agente' ? 'hablando' : 'escuchando'
}

// Lo que Eloísa está haciendo, leído de su última línea.
const TEMAS: [RegExp, string][] = [
  [/urgencia|131/i, 'Derivando a una persona del equipo'],
  [/nacimiento/i, 'Comprobando identidad'],
  [/repite|le indica/i, 'Repasando la indicación de ayuno'],
  [/medicamento/i, 'Preguntando por medicamentos'],
  [/ex[aá]menes/i, 'Preguntando por exámenes'],
  [/disponibilidad|podr[ií]a venir/i, 'Consultando disponibilidad'],
  [/cambio|reasign/i, 'Avisando el cambio'],
  [/buen d[ií]a|queda registrad|lo anoto/i, 'Cerrando la llamada'],
  [/le habla Eloísa/i, 'Presentándose'],
]

function accionDe(i: Intento | null, fila: Fila | null, pendientes: number): string {
  if (EN_LINEA(i)) {
    const nombre = nombreCorto(i.destinatario) || 'la persona'
    if (i.estado === 'marcando') return `Marcando a ${nombre}…`
    const ultima = i.transcripcion[i.transcripcion.length - 1]
    if (!ultima) return `Conectando con ${nombre}…`
    if (ultima.quien === 'persona') return `Escuchando a ${nombre}…`
    const tema = TEMAS.find(([re]) => re.test(ultima.texto))
    return tema ? `${tema[1]}…` : `En llamada con ${nombre}…`
  }
  if (fila && fila.estadoContacto === 'pendiente' && fila.estadoCirugia === 'programada') {
    return `Lista para llamar a ${nombreCorto(fila.paciente) || 'esta persona'}`
  }
  if (pendientes > 0) return `${plural(pendientes, 'paciente', 'pacientes')} por confirmar`
  return 'Sin llamadas pendientes'
}

/** Lo que coordinación debe revisar de la última llamada. Eloísa no decide: solo lo deja visible. */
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

/** Se aísla para que solo el cronómetro se vuelva a pintar cada segundo. */
function Cronometro({ desde }: { desde: string }) {
  const now = useNow(1000)
  const seg = Math.max(0, Math.floor((now - new Date(desde).getTime()) / 1000))
  return (
    // Sin aria-label: taparía el valor. role="timer" no se anuncia cada segundo.
    <span className="stage__timer" role="timer">
      <span className="stage__timer-dot" aria-hidden="true" />
      <span className="sr-only">Duración de la llamada: </span>
      {mmss(seg)}
    </span>
  )
}

export function EloisaStage({ filaEnFoco: fila, intento, eventos, onLlamarFila, onIniciarRonda, pendientesCount }: EloisaStageProps) {
  const enLinea = EN_LINEA(intento)
  const estadoVoz = estadoVozDe(intento)
  const accion = accionDe(intento, fila, pendientesCount)
  const incidencia = enLinea ? null : incidenciaDe(intento)
  const puedeLlamar = !!fila && fila.estadoContacto === 'pendiente' && fila.estadoCirugia === 'programada'
  const lugar = fila ? [fila.pabellon, fila.especialidad].filter(Boolean) : []

  return (
    <section className="stage" aria-label="Eloísa" data-en-llamada={enLinea}>
      <header className="stage__head">
        <div className="stage__slot">
          <span className="stage__hora">{fila?.hora || '--:--'}</span>
          <span className="stage__where">
            {fila
              ? lugar.length
                ? lugar.map((t, k) => (
                    <span key={k}>
                      {k > 0 && (
                        <span className="stage__where-sep" aria-hidden="true">
                          ·
                        </span>
                      )}
                      {t}
                    </span>
                  ))
                : 'Sin pabellón ni especialidad'
              : 'Sin cirugía en foco'}
          </span>
        </div>
        {/* Sin fila en foco solo pasa cuando el día visible no tiene cirugías. */}
        <h2 className="stage__paciente" data-vacio={!fila || !fila.paciente}>
          {fila ? fila.paciente || 'Paciente sin nombre' : 'Sin cirugías para este día'}
        </h2>
        {enLinea && intento && <Cronometro desde={intento.inicio ?? intento.previsto} />}
      </header>

      <div className="stage__center">
        <OrbWrapper estadoVoz={estadoVoz} activo={enLinea} accionActual={accion} />

        {!enLinea && (puedeLlamar || pendientesCount > 0) && (
          <div className="stage__actions">
            {puedeLlamar && fila && (
              <button type="button" className="stage-btn stage-btn--primary" onClick={() => onLlamarFila(fila.id)}>
                <Phone aria-hidden="true" />
                Llamar ahora
              </button>
            )}
            {pendientesCount > 0 && (
              <button type="button" className={`stage-btn ${puedeLlamar ? 'stage-btn--quiet' : 'stage-btn--primary'}`} onClick={onIniciarRonda}>
                Iniciar ronda autónoma <span className="stage-btn__n">({pendientesCount})</span>
              </button>
            )}
          </div>
        )}
      </div>

      <ExtractionCapsules intento={intento} fila={fila} />

      {incidencia && (
        <p className="stage-incidencia" data-tono={incidencia.tono} role="status">
          {incidencia.tono === 'severe' ? <OctagonAlert aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
          <span>
            <strong>{incidencia.titulo}</strong> {incidencia.texto}
          </span>
        </p>
      )}

      <AutonomousStream eventos={eventos} filaId={fila?.id ?? null} intento={intento} />
    </section>
  )
}
