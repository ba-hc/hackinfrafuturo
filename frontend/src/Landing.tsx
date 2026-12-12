import { useEffect, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  Phone,
  CircleCheck,
  TriangleAlert,
  Users,
} from 'lucide-react'
import { AlbaLogo } from './components/brand/AlbaLogo'
import '@fontsource-variable/newsreader'
import '@fontsource-variable/newsreader/wght-italic.css'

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

export default function Landing() {
  const [index, choose] = useState(0)
  const sample = scenes[index]
  useEffect(() => {
    if (location.hash === '#ejemplo')
      document.getElementById('ejemplo')?.scrollIntoView()
  }, [])
  return (
    <div className="portada" id="inicio">
      <header>
        <AlbaLogo width={160} />
        <nav>
          <a href="#ejemplo">Cómo funciona</a>
          <a href="#/tabla">Tabla quirúrgica</a>
        </nav>
        <a className="access" href="#/tablero">
          Abrir tablero <ArrowUpRight />
        </a>
      </header>
      <main>
        <section className="cover">
          <div className="intro">
            <strong>
              <AudioLines /> Coordinación quirúrgica
            </strong>
            <h1>
              Cada cirugía
              <br />
              empieza con
              <br />
              <em>una llamada.</em>
            </h1>
            <p>
              Eloísa llama a tus pacientes para confirmar su asistencia. Si
              surge un problema, tu equipo tiene tiempo para resolverlo o
              reasignar el cupo.
            </p>
            <div>
              <a className="launch" href="#/tablero">
                Probar la demo <ArrowRight />
              </a>
              <a href="#ejemplo">Ver una llamada</a>
            </div>
          </div>
          <figure>
            <img
              src="/coordinacion.png"
              alt="Coordinadora de pabellón atendiendo una llamada"
              fetchPriority="high"
            />
            <a href="#ejemplo">
              <Phone /> «Sí, mañana puedo asistir». <ArrowUpRight />
            </a>
          </figure>
        </section>
        <section id="ejemplo">
          <div>
            <h2>
              Al otro lado
              <br />
              de la línea
            </h2>
            <p>Elige una situación para ver cómo responde el equipo.</p>
            <div className="options">
              {scenes.map(({ label, icon: Icon }, i) => (
                <button
                  key={label}
                  aria-pressed={index === i}
                  onClick={() => choose(i)}
                >
                  <Icon />
                  {label}
                  <ArrowRight />
                </button>
              ))}
            </div>
          </div>
          <article aria-live="polite" aria-atomic="true">
            <strong>
              <AudioLines /> Eloísa
            </strong>
            <p>{sample.question}</p>
            <strong>
              <Phone /> Paciente
            </strong>
            <p>{sample.answer}</p>
            <aside>
              <h3 className={sample.tone}>
                <sample.icon />
                {sample.result}
              </h3>
              <p>{sample.note}</p>
            </aside>
          </article>
        </section>
      </main>
      <footer>
        Demo con datos ficticios. Usa solo números de prueba autorizados.
        <a href="#/tablero">
          Abrir tablero <ArrowUpRight />
        </a>
      </footer>
    </div>
  )
}
