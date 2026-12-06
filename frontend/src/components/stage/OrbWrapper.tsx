import { Component, Suspense, lazy, useId, useState, type ReactNode } from 'react'
import { useReducedMotion } from 'motion/react'
import type { AgentState } from '@/components/ui/orb'
import { LiveWaveform } from '@/components/ui/live-waveform'
import { ShimmeringText } from '@/components/ui/shimmering-text'

// three.js, R3F y drei pesan cientos de kB: el orbe WebGL va en su propio chunk y
// solo se descarga si se va a mostrar (hay WebGL y no se pidió movimiento reducido).
// Mientras carga, el SVG de abajo ya ocupa su lugar.
const Orb = lazy(() => import('@/components/ui/orb').then((m) => ({ default: m.Orb })))

export type EstadoVoz = 'marcando' | 'escuchando' | 'pensando' | 'hablando' | null

export interface OrbWrapperProps {
  estadoVoz: EstadoVoz
  activo: boolean
  accionActual?: string | null
  /** Si se entrega, la píldora muestra el cronómetro de la llamada. */
  duracionSeg?: number
}

// Referencia estable: Orb reinicia sus colores objetivo cada vez que cambia el arreglo.
const COLORES: [string, string] = ['#85CED1', '#D8F1F2']
const SEMILLA = 1866 // año de nacimiento de Eloísa Díaz: el orbe se ve igual en cada carga

const AGENTE: Record<NonNullable<EstadoVoz>, AgentState> = {
  marcando: null,
  escuchando: 'listening',
  pensando: 'thinking',
  hablando: 'talking',
}

const ETIQUETA: Record<NonNullable<EstadoVoz>, string> = {
  marcando: 'Marcando',
  escuchando: 'Escuchando',
  pensando: 'Pensando',
  hablando: 'Hablando',
}

const mmss = (seg: number) => {
  const s = Math.max(0, Math.floor(seg))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

// ---------- WebGL ----------

let webglDisponible: boolean | null = null

/** Se prueba una sola vez, sin dejar contextos abiertos. Sin WebGL no se monta el Canvas
 *  y así three.js no escribe errores en consola (navegadores headless, GPU bloqueada). */
function hayWebGL(): boolean {
  if (webglDisponible !== null) return webglDisponible
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
    webglDisponible = gl !== null
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  } catch {
    webglDisponible = false
  }
  return webglDisponible
}

/** Si el orbe falla al montar (chunk o textura que no carga, contexto perdido), queda el respaldo. */
class OrbBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { fallo: boolean }> {
  state = { fallo: false }

  static getDerivedStateFromError(): { fallo: boolean } {
    return { fallo: true }
  }

  render() {
    return this.state.fallo ? this.props.fallback : this.props.children
  }
}

// ---------- Respaldos estáticos ----------

// El círculo del orbe WebGL mide 7 unidades en una vista de 7,67 (cámara por defecto
// de R3F): ocupa el 91% de la caja. El SVG usa el mismo radio para quedar justo debajo.
const R = 91

/** Orbe en SVG: mismo par de aquas, sin WebGL. Con `girar`, rota muy lento durante la llamada. */
function OrbEstatico({ girar = false }: { girar?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  return (
    <svg className="orb-stage__static" data-girar={girar} viewBox="0 0 200 200" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={`${id}-cuerpo`} cx="50%" cy="44%" r="62%">
          <stop offset="0" stopColor="#F4FBFB" />
          <stop offset="0.55" stopColor="#D8F1F2" />
          <stop offset="1" stopColor="#85CED1" />
        </radialGradient>
        <clipPath id={`${id}-recorte`}>
          <circle cx="100" cy="100" r={R} />
        </clipPath>
        <filter id={`${id}-difuso`} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="11" />
        </filter>
      </defs>
      <g clipPath={`url(#${id}-recorte)`}>
        <circle cx="100" cy="100" r={R} fill={`url(#${id}-cuerpo)`} />
        <g className="orb-stage__swirl" filter={`url(#${id}-difuso)`}>
          <ellipse cx="66" cy="128" rx="58" ry="23" transform="rotate(-28 66 128)" fill="#85CED1" opacity="0.7" />
          <ellipse cx="138" cy="70" rx="52" ry="19" transform="rotate(-28 138 70)" fill="#85CED1" opacity="0.5" />
          <ellipse cx="98" cy="95" rx="42" ry="29" fill="#FFFFFF" opacity="0.85" />
        </g>
      </g>
      <circle cx="100" cy="100" r={R - 0.5} fill="none" stroke="#FFFFFF" strokeOpacity="0.75" />
    </svg>
  )
}

/** Onda quieta para movimiento reducido: silueta de barras a media altura, o la línea de reposo. */
function OndaQuieta({ activo }: { activo: boolean }) {
  const barras = 35
  return (
    <svg className="orb-wave__quieta" viewBox="0 0 280 36" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {activo ? (
        Array.from({ length: barras }, (_, i) => {
          const centro = 1 - Math.abs(i - (barras - 1) / 2) / ((barras - 1) / 2)
          const alto = 4 + centro * 18 + ((i * 7) % 5)
          return <rect key={i} x={i * 8 + 2.5} y={18 - alto / 2} width="3" height={alto} rx="1.5" fill="#85CED1" opacity={0.45 + centro * 0.55} />
        })
      ) : (
        <line x1="0" y1="18" x2="280" y2="18" stroke="#C5D5D7" strokeWidth="2" strokeDasharray="2 4" />
      )}
    </svg>
  )
}

// ---------- Orbe ----------

export function OrbWrapper({ estadoVoz, activo, accionActual, duracionSeg }: OrbWrapperProps) {
  const reducirMovimiento = useReducedMotion() ?? false
  const [webgl] = useState(hayWebGL)
  const enLlamada = activo && estadoVoz !== null
  const etiqueta = enLlamada && estadoVoz ? ETIQUETA[estadoVoz] : 'En reposo'
  const texto = accionActual?.trim() || (enLlamada ? 'Eloísa está en la llamada' : 'Eloísa espera la próxima llamada')
  // Con movimiento reducido el orbe queda quieto: el Canvas anima en cada cuadro.
  const usarWebGL = webgl && !reducirMovimiento
  const voz = enLlamada ? estadoVoz : 'reposo'

  return (
    <div className="orb-wrap">
      <div className="orb-stage" data-activo={enLlamada} data-voz={voz}>
        {/* El SVG siempre está debajo: cubre la carga de la textura y el fundido de entrada del Canvas. */}
        <OrbEstatico girar={!usarWebGL} />
        {usarWebGL && (
          <OrbBoundary fallback={<OrbEstatico girar />}>
            <Suspense fallback={null}>
              <Orb className="orb-stage__canvas" colors={COLORES} seed={SEMILLA} agentState={estadoVoz ? AGENTE[estadoVoz] : null} />
            </Suspense>
          </OrbBoundary>
        )}
      </div>

      <div className="voice-pill" data-activo={enLlamada}>
        <span className="voice-pill__dot" aria-hidden="true" />
        <span className="voice-pill__label">{etiqueta}</span>
        {enLlamada && typeof duracionSeg === 'number' && <span className="voice-pill__time">{mmss(duracionSeg)}</span>}
      </div>

      {/* La onda es sintética: el audio de la llamada viaja por el backend, no por este navegador.
          Por eso nunca se activa el micrófono (active=false); `processing` la anima durante la llamada. */}
      <div className="orb-wave" data-voz={voz} aria-hidden="true">
        {reducirMovimiento ? (
          <OndaQuieta activo={enLlamada} />
        ) : (
          <LiveWaveform
            aria-hidden="true"
            active={false}
            processing={enLlamada}
            mode="static"
            barColor="#85CED1"
            barWidth={3}
            barGap={2}
            barRadius={1.5}
            height={36}
            fadeEdges
            fadeWidth={28}
          />
        )}
      </div>

      {/* Estado en vivo de Eloísa para lectores de pantalla. La píldora (Hablando,
          Escuchando…) cambia con cada línea y no se anuncia; esta frase sí. */}
      <p className="orb-accion" aria-live="polite" aria-atomic="true">
        {reducirMovimiento ? (
          texto
        ) : (
          <ShimmeringText
            key={texto}
            text={texto}
            startOnView={false}
            repeat={enLlamada}
            duration={2.4}
            repeatDelay={0.8}
            spread={1.6}
            color="#4E6467"
            shimmerColor="#116469"
          />
        )}
      </p>
    </div>
  )
}
