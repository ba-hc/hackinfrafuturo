import { Component, Suspense, lazy, useId, useState, type ReactNode } from 'react'
import { useReducedMotion } from 'motion/react'
import type { AgentState } from '@/components/ui/orb'
import { LiveWaveform } from '@/components/ui/live-waveform'
import { ShimmeringText } from '@/components/ui/shimmering-text'
import { useDemoConfig } from '@/data/demoConfig'

const Orb = lazy(() => import('@/components/ui/orb').then((m) => ({ default: m.Orb })))

export type EstadoVoz = 'marcando' | 'en_llamada' | 'escuchando' | 'pensando' | 'hablando' | null

export interface OrbWrapperProps {
  estadoVoz: EstadoVoz
  activo: boolean
  listo?: boolean
  accionActual?: string | null
  /** Si se entrega, la píldora muestra el cronómetro de la llamada. */
  duracionSeg?: number
}

const COLORES_POR_TEMA = {
  amanecer: ['#F5AE8C', '#D06C4A'] as [string, string],
  durazno: ['#F6B896', '#D97757'] as [string, string],
  arcilla: ['#E8875F', '#8F3F21'] as [string, string],
}
const SEMILLA = 1866

const AGENTE: Record<NonNullable<EstadoVoz>, AgentState> = {
  marcando: null,
  en_llamada: 'talking',
  escuchando: 'listening',
  pensando: 'thinking',
  hablando: 'talking',
}

const ETIQUETA: Record<NonNullable<EstadoVoz>, string> = {
  marcando: 'Marcando',
  en_llamada: 'En llamada',
  escuchando: 'Escuchando',
  pensando: 'Pensando',
  hablando: 'Eloísa hablando',
}

const mmss = (seg: number) => {
  const s = Math.max(0, Math.floor(seg))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

// ---------- WebGL ----------

let webglDisponible: boolean | null = null

/** Se prueba una sola vez, sin dejar contextos abiertos. Sin WebGL no se monta el Canvas. */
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

const R = 68

function OrbEstatico({ girar = false }: { girar?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  return (
    <svg className="orb-stage__static" data-girar={girar} viewBox="0 0 200 200" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={`${id}-halo`} cx="50%" cy="50%" r="50%">
          <stop offset="0.56" stopColor="#F6B48F" stopOpacity="0" />
          <stop offset="0.72" stopColor="#F6B48F" stopOpacity="0.58" />
          <stop offset="0.88" stopColor="#FAD3BD" stopOpacity="0.24" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-cuerpo`} cx="48%" cy="46%" r="58%">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.48" stopColor="#FDF0E8" />
          <stop offset="0.82" stopColor="#F2AC8A" />
          <stop offset="1" stopColor="#F9D9C4" />
        </radialGradient>
        <radialGradient id={`${id}-centro`} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.96" />
          <stop offset="0.65" stopColor="#FEF8F4" stopOpacity="0.55" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <clipPath id={`${id}-recorte`}>
          <circle cx="100" cy="100" r={R} />
        </clipPath>
        <filter id={`${id}-difuso`} x="-35%" y="-35%" width="170%" height="170%">
          <feGaussianBlur stdDeviation="11" />
        </filter>
      </defs>
      <circle cx="100" cy="100" r="96" fill={`url(#${id}-halo)`} />
      <g clipPath={`url(#${id}-recorte)`}>
        <circle cx="100" cy="100" r={R} fill={`url(#${id}-cuerpo)`} />
        <g className="orb-stage__swirl" filter={`url(#${id}-difuso)`}>
          <ellipse cx="64" cy="86" rx="44" ry="22" transform="rotate(-38 64 86)" fill="#F7C59F" opacity="0.62" />
          <ellipse cx="134" cy="112" rx="46" ry="20" transform="rotate(-32 134 112)" fill="#F4A077" opacity="0.72" />
          <ellipse cx="110" cy="52" rx="38" ry="16" transform="rotate(14 110 52)" fill="#FFD3BE" opacity="0.46" />
          <ellipse cx="112" cy="144" rx="34" ry="15" transform="rotate(-18 112 144)" fill="#FFD3BE" opacity="0.42" />
        </g>
        <circle cx="100" cy="100" r="34" fill={`url(#${id}-centro)`} />
        <path
          d="M 72 118 C 78 90, 96 74, 118 70"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          strokeLinecap="round"
          opacity="0.78"
        />
        <path
          d="M 88 134 C 110 128, 128 110, 134 86"
          fill="none"
          stroke="#FBE0CF"
          strokeWidth="2"
          strokeLinecap="round"
          opacity="0.82"
        />
      </g>
    </svg>
  )
}

function OndaQuieta({ activo }: { activo: boolean }) {
  const barras = 35
  return (
    <svg className="orb-wave__quieta" viewBox="0 0 280 36" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {activo ? (
        Array.from({ length: barras }, (_, i) => {
          const centro = 1 - Math.abs(i - (barras - 1) / 2) / ((barras - 1) / 2)
          const alto = 4 + centro * 18 + ((i * 7) % 5)
          return <rect key={i} x={i * 8 + 2.5} y={18 - alto / 2} width="3" height={alto} rx="1.5" fill="#D97757" opacity={0.45 + centro * 0.55} />
        })
      ) : (
        <line x1="0" y1="18" x2="280" y2="18" stroke="#D6CCC1" strokeWidth="2" strokeDasharray="2 4" />
      )}
    </svg>
  )
}

// ---------- Orbe 3D (reacciona exclusivamente a la voz de Eloísa) ----------

export function OrbWrapper({ estadoVoz, activo, listo = false, accionActual, duracionSeg }: OrbWrapperProps) {
  const reducirMovimiento = useReducedMotion() ?? false
  const [webgl] = useState(hayWebGL)
  const { visual } = useDemoConfig()

  const enLlamada = activo && estadoVoz !== null
  const eloisaHablando = enLlamada && (estadoVoz === 'hablando' || estadoVoz === 'en_llamada')
  const pillActiva = enLlamada || listo
  const etiqueta = enLlamada && estadoVoz ? ETIQUETA[estadoVoz] : listo ? 'Listo para iniciar' : 'En reposo'
  const texto = accionActual?.trim() || (enLlamada ? 'Eloísa está en la llamada' : listo ? 'Pacientes cargados · Listo para iniciar la demo' : 'Eloísa espera la próxima llamada')
  const usarWebGL = webgl && !reducirMovimiento
  const voz = enLlamada ? estadoVoz : listo ? 'listo' : 'reposo'
  const colores = COLORES_POR_TEMA[visual.temaOrbe]

  return (
    <div className="orb-wrap">
      <div className="orb-stage" data-activo={eloisaHablando} data-voz={voz}>
        {usarWebGL ? (
          <OrbBoundary fallback={<OrbEstatico girar={eloisaHablando} />}>
            <Suspense fallback={<OrbEstatico girar={false} />}>
              <Orb
                className="orb-stage__canvas"
                colors={colores}
                seed={SEMILLA}
                agentState={estadoVoz ? AGENTE[estadoVoz] : null}
                ready={listo && !enLlamada}
                theme={visual.temaOrbe}
                intensity={visual.intensidadOrbe}
                interactive
              />
            </Suspense>
          </OrbBoundary>
        ) : (
          <OrbEstatico girar={false} />
        )}
      </div>

      <div className="voice-pill" data-activo={pillActiva}>
        <span className="voice-pill__dot" aria-hidden="true" />
        <span className="voice-pill__label">{etiqueta}</span>
        {enLlamada && typeof duracionSeg === 'number' && <span className="voice-pill__time">{mmss(duracionSeg)}</span>}
      </div>

      {/* Onda reactiva exclusivamente cuando Eloísa está hablando (nunca activa el micrófono ni ensucia el reposo). */}
      {enLlamada && (
        <div className="orb-wave" data-voz={voz} aria-hidden="true">
          {reducirMovimiento ? (
            <OndaQuieta activo={eloisaHablando} />
          ) : (
            <LiveWaveform
              aria-hidden="true"
              active={false}
              processing={eloisaHablando}
              mode="static"
              barColor="#D97757"
              barWidth={3}
              barGap={2}
              barRadius={1.5}
              height={36}
              fadeEdges
              fadeWidth={28}
            />
          )}
        </div>
      )}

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
            color="#5E544C"
            shimmerColor="#B0502C"
          />
        )}
      </p>
    </div>
  )
}
