import { VoiceLine } from '../VoiceLine'

export type EstadoVoz = 'marcando' | 'hablando' | 'escuchando' | 'en_llamada' | null

export function VoiceStatus({ estadoVoz, accionActual }: { estadoVoz: EstadoVoz; accionActual: string }) {
  return (
    <div className="voice-status">
      <div className="voice-readout">
        <h3>Eloísa</h3>
        <span role="status">{accionActual}</span>
      </div>
      <VoiceLine active={!!estadoVoz} />
    </div>
  )
}
