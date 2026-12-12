import { AudioLines } from 'lucide-react'
export type EstadoVoz =
  'marcando' | 'en_llamada' | 'escuchando' | 'pensando' | 'hablando' | null
const labels = {
  marcando: 'Marcando',
  en_llamada: 'En llamada',
  escuchando: 'Escuchando',
  pensando: 'Procesando respuesta',
  hablando: 'Hablando',
}
interface Props {
  estadoVoz: EstadoVoz
  activo: boolean
  listo: boolean
  accionActual?: string | null
}
export function VoiceStatus({ estadoVoz, activo, listo, accionActual }: Props) {
  return (
    <div className="call-status" role="status">
      <div>
        <span>
          <AudioLines size={18} /> Eloísa
        </span>
        <h3>
          {activo && estadoVoz
            ? labels[estadoVoz]
            : listo
              ? 'Lista para llamar'
              : 'En espera'}
        </h3>
        {accionActual && <p>{accionActual}</p>}
      </div>
      <div className="call-wave" data-active={activo} aria-hidden>
        {Array.from({ length: 49 }, (_, i) => (
          <i
            key={i}
            style={{
              height:
                6 + Math.abs(Math.sin(i * 0.43) * Math.cos(i * 0.91)) * 66,
              animationDelay: -i * 0.17 + 's',
            }}
          />
        ))}
      </div>
    </div>
  )
}
