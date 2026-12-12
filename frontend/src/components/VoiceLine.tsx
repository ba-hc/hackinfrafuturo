// Motivo de voz de Alba. Las curvas indican actividad, no amplitud de audio.
const paths = Array.from({ length: 16 }, (_, i) => {
  const offset = i / 15
  const points = Array.from({ length: 241 }, (_, j) => {
    const x = j * 2
    const envelope = Math.sin((Math.PI * j) / 240) ** 2
    const y = 44 + envelope * (31 * Math.sin(x / 24 - 3 * offset) + 10 * Math.sin(x / 11 + offset)) * (0.38 + 0.62 * offset)
    return x + ',' + y.toFixed(1)
  })
  return points.join(' ')
})

export function VoiceLine({ active = false }: { active?: boolean }) {
  return (
    <svg className="voice-line" viewBox="0 0 480 88" preserveAspectRatio="none" fill="none" aria-hidden="true" data-active={active}>
      {paths.map((points, i) => (
        <polyline
          key={i}
          points={points}
          stroke="currentColor"
          strokeWidth="1.35"
          strokeOpacity={0.36 + i / 26}
          vectorEffect="non-scaling-stroke"
          style={{ animationDelay: -i * 0.075 + 's' }}
        />
      ))}
    </svg>
  )
}
