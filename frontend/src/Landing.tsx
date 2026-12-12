import { useEffect, useState } from 'react'
import {
  ArrowRight,
  ArrowDown,
  Phone,
  CircleCheck,
  TriangleAlert,
  Users,
} from 'lucide-react'
import { AlbaLogo } from './components/brand/AlbaLogo'

const scenes = [
  {
    label: 'Confirmación',
    icon: CircleCheck,
    tone: 'ok',
    question:
      'Su cirugía está programada para mañana a las ocho. ¿Podrá asistir?',
    answer: 'Sí, mi hija me va a acompañar.',
    result: 'Asistencia confirmada',
    note: 'Eloísa registra la respuesta y sigue con las preguntas de preparación.',
  },
  {
    label: 'Alerta',
    icon: TriangleAlert,
    tone: 'risk',
    question: '¿Tiene alguna duda sobre las indicaciones que recibió?',
    answer: 'Sí, no sé qué hacer con mis medicamentos.',
    result: 'Revisión pendiente',
    note: 'El equipo recibe la consulta para responderla antes de la cirugía. Eloísa no da indicaciones clínicas.',
  },
  {
    label: 'Reemplazo',
    icon: Users,
    tone: 'review',
    question:
      'Se liberó un cupo para mañana. ¿Tendría disponibilidad si el equipo lo confirma?',
    answer: 'Sí, podría llegar a primera hora.',
    result: 'Disponible para el cupo',
    note: 'Coordinación revisa la disponibilidad y decide a quién citar. La llamada por sí sola no asigna el cupo.',
  },
]

function Amanecer() {
  return (
    <svg className="amanecer" viewBox="0 0 600 510" aria-hidden="true">
      <image
        href="/brand/eloisa/eloisa-avatar.svg"
        x="112"
        y="0"
        width="376"
        height="376"
      />
      {Array.from({ length: 21 }, (_, i) => {
        const y = 377 + i * 5.8
        const radius = (155 - i * 6) * (0.85 + Math.sin(i * 12.8) * 0.2)
        const x = 300 + Math.cos(i * 8) * i * 1.4
        return (
          <g key={i} strokeLinecap="round" strokeWidth={3.5 - i * 0.11}>
            <path
              stroke="#D97757"
              opacity={0.84 - i * 0.038}
              d={`M${x - radius} ${y}h${2 * radius}`}
            />
            <path
              stroke="#D6CCC1"
              opacity=".65"
              d={`M${x - radius - 16} ${y}h-${30 + ((i * 43) % 99)} M${x + radius + 16} ${y}h${25 + ((i * 61) % 104)}`}
            />
          </g>
        )
      })}
    </svg>
  )
}

export default function Landing() {
  const [index, select] = useState(0)
  useEffect(() => {
    if (location.hash === '#ejemplo')
      document.getElementById('ejemplo')?.scrollIntoView()
  }, [])
  const scene = scenes[index]
  return (
    <div className="alba-home" id="inicio">
      <header>
        <AlbaLogo width={164} />
        <a href="#/tablero">
          Abrir tablero <ArrowRight size={18} />
        </a>
      </header>
      <main>
        <section className="alba-intro">
          <div>
            <p className="alba-caption">Coordinación quirúrgica</p>
            <h1>
              Eloísa confirma.
              <br />
              <span>Tu equipo decide.</span>
            </h1>
            <p className="alba-lead">
              Eloísa llama a cada paciente antes de su cirugía. Si alguien tiene
              dudas o no puede asistir, tu equipo recibe el aviso a tiempo para
              actuar.
            </p>
            <div className="alba-links">
              <a className="alba-primary" href="#/tablero">
                Probar la demo <ArrowRight size={19} />
              </a>
              <a href="#ejemplo">
                Ver ejemplos <ArrowDown size={17} />
              </a>
            </div>
          </div>
          <Amanecer />
        </section>
        <section id="ejemplo" aria-labelledby="casos">
          <div>
            <h2 id="casos">Una llamada antes de entrar a pabellón</h2>
            <p>
              Explora tres conversaciones ficticias y mira qué queda registrado
              en el tablero.
            </p>
            <div className="alba-choices">
              {scenes.map(({ label, icon: Icon }, i) => (
                <button
                  key={label}
                  aria-pressed={index === i}
                  onClick={() => select(i)}
                >
                  <Icon size={19} />
                  {label}
                </button>
              ))}
            </div>
          </div>
          <article aria-live="polite" aria-atomic="true">
            <h3>
              <Phone size={17} /> Eloísa
            </h3>
            <p>{scene.question}</p>
            <h3>Paciente</h3>
            <p>{scene.answer}</p>
            <h3 className={scene.tone}>
              <scene.icon size={19} />
              {scene.result}
            </h3>
            <p>{scene.note}</p>
          </article>
        </section>
      </main>
      <footer>
        <p>Demo con datos ficticios. Usa solo números de prueba autorizados.</p>
        <a href="#/tabla">
          Ver tabla quirúrgica <ArrowRight size={18} />
        </a>
      </footer>
    </div>
  )
}
