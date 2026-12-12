import { gsap, useMotion } from '../motion'

// Indicador de actividad. No se procesa audio en el navegador.
const bars = Array.from({ length: 72 }, (_, i) => {
  const t = i / 71
  const height = 5 + Math.sin(Math.PI * t) ** 2 * (18 + 35 * Math.sin(13 * t) ** 2 + 23 * Math.sin(41 * t) ** 2)
  return { height, x: 4 + i * 6.65 }
})

export function VoiceLine({ active = false }: { active?: boolean }) {
  const ref = useMotion<HTMLDivElement>(String(active), (el) => {
    const lines = el.querySelectorAll('rect')
    gsap.from(lines, {
      scaleY: active ? 0.18 : 0.4,
      transformOrigin: 'center',
      duration: active ? 0.42 : 0.5,
      stagger: active ? { each: 0.018, repeat: -1, yoyo: true } : 0.003,
      ease: active ? 'sine.inOut' : 'power3.out',
    })
  })
  return (
    <div className="voice-line" ref={ref} aria-hidden="true">
      <svg width="100%" height="100%" viewBox="0 0 480 88" preserveAspectRatio="none" fill="currentColor">
        {bars.map(({ height, x }, i) => (
          <rect key={i} x={x} y={44 - height / 2} width="3.6" height={height} rx="1.8" opacity={0.6 + 0.4 * Math.sin((i / 71) * Math.PI)} />
        ))}
      </svg>
    </div>
  )
}
