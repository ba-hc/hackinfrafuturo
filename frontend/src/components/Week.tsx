import { addDays, diaSemana, fechaLarga, plural, weekStart } from '../data/format'
import { useStore } from '../data/store'
import { useNav } from '../app/nav'
import { gsap, useMotion } from '../motion'

export function Week() {
  const { fecha, setFecha } = useNav()
  const filas = useStore((s) => s.filas)
  const monday = weekStart(fecha)
  const ref = useMotion<HTMLDivElement>(monday, (el) => {
    gsap.from(el.children, { opacity: 0, y: 4, stagger: 0.016, duration: 0.2, ease: 'power3.out', clearProps: 'transform,opacity' })
  })
  return (
    <div ref={ref} className="week" role="group" aria-label="Agenda semanal">
      {Array.from({ length: 7 }, (_, i) => {
        const day = addDays(monday, i)
        const [name, num] = diaSemana(day).split(' ')
        const count = filas.filter((f) => f.fecha === day).length
        return (
          <button
            key={day}
            type="button"
            onClick={() => setFecha(day)}
            aria-pressed={day === fecha}
            aria-label={diaSemana(day) + ', ' + fechaLarga(day) + ', ' + plural(count, 'cirugía', 'cirugías')}
            title={fechaLarga(day) + ' · ' + plural(count, 'cirugía', 'cirugías')}
          >
            {name} <b>{num}</b>
            <i data-busy={count > 0} />
          </button>
        )
      })}
    </div>
  )
}
