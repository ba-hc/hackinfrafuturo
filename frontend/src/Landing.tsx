import { useEffect, useState } from 'react'
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Clock3,
  PhoneCall,
  Plus,
  UserRoundSearch,
} from 'lucide-react'
import { AlbaLogo } from './components/brand/AlbaLogo'
import { VoiceLine } from './components/VoiceLine'

const steps = [
  {
    title: 'Confirmar con anticipación',
    text: 'Eloísa deja la respuesta en el tablero. El equipo revisa el caso y decide si libera el cupo de Carolina.',
    person: 'Carolina',
    question: 'Carolina, ¿podrá venir mañana a las ocho para su cirugía?',
    answer: 'No tengo cómo llegar al hospital. Necesito cambiar la fecha.',
    result: 'Coordinación recibe el aviso',
    icon: CalendarClock,
  },
  {
    title: 'Consultar a otro paciente',
    text: 'Si el equipo libera el cupo, Alba filtra la lista de pacientes preparados por especialidad, duración y disponibilidad. Eloísa pregunta quién podría asistir.',
    person: 'Marta',
    question: 'Marta, hay un cupo mañana a las ocho. Si el equipo lo aprueba, ¿podría venir?',
    answer: 'Sí, puedo ir. Mi hija me puede acompañar.',
    result: 'Marta queda disponible para el cupo',
    icon: UserRoundSearch,
  },
  {
    title: 'Aprobar la nueva citación',
    text: 'Coordinación revisa las respuestas y elige a quién citar. Solo entonces Eloísa confirma la nueva hora y actualiza la tabla.',
    person: 'Marta',
    question: 'Marta, el equipo aprobó su cirugía para mañana a las ocho. ¿Confirma que asistirá?',
    answer: 'Sí, ahí estaré. Muchas gracias por avisarme.',
    result: 'Cupo de las 08:00 confirmado',
    icon: CheckCircle2,
  },
]

const questions = [
  [
    '¿Qué hace Eloísa si alguien no contesta?',
    'Vuelve a llamar según el intervalo y el máximo de intentos que define coordinación. Si no consigue confirmar antes de la hora de corte, el equipo recibe una alerta.',
  ],
  [
    '¿Quién decide si se suspende una cirugía?',
    'El equipo de coordinación revisa las alertas, decide si corresponde suspender y aprueba cada reemplazo. Eloísa registra lo que dice el paciente y deriva las dudas clínicas al equipo.',
  ],
  [
    '¿Se puede usar una tabla existente?',
    'Sí. Puedes importar la tabla quirúrgica y la lista de pacientes preparados desde archivos CSV, revisar los errores y editar las filas en el tablero. También puedes crearlas desde cero.',
  ],
  [
    '¿La demo hace llamadas reales?',
    'Sin el servidor local, todas las llamadas se simulan en el navegador. Con el servidor conectado se pueden hacer llamadas reales. Usa siempre datos ficticios y números de prueba autorizados.',
  ],
]

function Example() {
  const [index, setIndex] = useState(0)
  const step = steps[index]
  return (
    <section id="ejemplo" className="site-inner example" aria-labelledby="example-heading">
      <div>
        <h2 id="example-heading">Qué cambia si el equipo se entera hoy</h2>
        <p>Eloísa, la asistente de voz de Alba Salud, llama a Carolina un día antes de su cirugía. Así descubre que no podrá asistir.</p>
        <div className="steps" role="group" aria-label="Etapas del ejemplo">
          {steps.map((item, i) => (
            <button key={item.title} aria-pressed={index === i} onClick={() => setIndex(i)}>
              <span>{item.title}</span> <ChevronRight size={19} aria-hidden />
            </button>
          ))}
        </div>
      </div>
      <div className="case">
        <div className="case-heading">
          <span>
            <Clock3 size={17} aria-hidden /> <time>08:00</time> · Pabellón 1
          </span>
          Ejemplo ficticio
        </div>
        <div aria-live="polite" aria-atomic="true">
          <div className="case-script" key={step.title}>
            <VoiceLine />
            <p>
              <strong>Eloísa</strong>
              {step.question}
            </p>
            <p>
              <strong>{step.person}</strong>
              {step.answer}
            </p>
            <div className="case-result" data-done={index === 2}>
              <step.icon size={19} aria-hidden />
              {step.result}
            </div>
            <p>{step.text}</p>
          </div>
        </div>
        <button className="case-next" onClick={() => setIndex((index + 1) % steps.length)}>
          {index === 2 ? 'Volver al inicio del caso' : 'Siguiente paso'} <ArrowRight size={17} aria-hidden />
        </button>
      </div>
    </section>
  )
}

export default function Landing() {
  useEffect(() => {
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView()
  }, [])
  return (
    <div className="site" id="inicio">
      <a className="skip-link" href="#problema">
        Saltar al contenido
      </a>
      <header className="site-inner masthead">
        <a href="#inicio" aria-label="Alba Salud, inicio">
          <AlbaLogo width={156} ariaHidden />
        </a>
        <nav aria-label="En esta página">
          <a href="#ejemplo">Cómo funciona</a>
          <a href="#preguntas">Preguntas frecuentes</a>
        </nav>
        <a className="site-button board-link" href="#/tablero">
          Abrir tablero <ArrowUpRight size={17} aria-hidden />
        </a>
      </header>
      <main>
        <section id="problema" className="problem">
          <div className="intro">
            <h1>
              Un pabellón vacío.
              <br />
              <span>Alguien sigue esperando.</span>
            </h1>
            <p>Cuando un paciente cancela a última hora, el hospital puede quedarse sin tiempo para citar a otra persona.</p>
            <div className="intro-actions">
              <a className="site-button" href="#ejemplo">
                Cómo ayuda Alba <ArrowDown size={18} aria-hidden />
              </a>
              <a className="demo-link" href="#/tablero">
                <PhoneCall size={17} aria-hidden />
                Probar la demo
              </a>
            </div>
          </div>
          <div className="skyline">
            <img
              width="2172"
              height="724"
              src="/santiago.webp"
              alt="Un hospital de Santiago al amanecer, con la cordillera de los Andes al fondo."
              fetchPriority="high"
            />
          </div>
        </section>
        <Example />
        <section className="site-inner faq" id="preguntas" aria-labelledby="faqs-title">
          <h2 id="faqs-title">Preguntas frecuentes</h2>
          <div>
            {questions.map(([question, answer]) => (
              <details key={question}>
                <summary>
                  {question} <Plus size={20} aria-hidden />
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <footer>
        <div className="site-inner">
          <a href="#inicio" aria-label="Alba Salud, volver arriba">
            <AlbaLogo tone="noche" width={148} ariaHidden />
          </a>
          <a href="#/tablero">
            Probar el tablero <ArrowUpRight size={20} aria-hidden />
          </a>
        </div>
      </footer>
    </div>
  )
}
