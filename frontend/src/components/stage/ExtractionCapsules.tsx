import { Check, FlaskConical, IdCard, Pill, TriangleAlert, UtensilsCrossed, type LucideIcon } from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import { ShimmeringText } from '@/components/ui/shimmering-text'
import type { DatosGuion, Fila, Intento } from '@/data/types'

export type EstadoCapsula = 'idle' | 'extracting' | 'ok' | 'warn'

export interface ExtractionCapsulesProps {
  /** Intento activo o el último de la fila en foco. */
  intento: Intento | null
  fila: Fila | null
}

type Clave = 'identidad' | 'ayuno' | 'medicamentos' | 'examenes'

interface Capsula {
  clave: Clave
  titulo: string
  icono: LucideIcon
  estado: EstadoCapsula
  valor: string
  ayuda?: string
}

const TITULO: Record<Clave, string> = {
  identidad: 'Identidad',
  ayuno: 'Ayuno',
  medicamentos: 'Medicamentos',
  examenes: 'Exámenes',
}

const ICONO: Record<Clave, LucideIcon> = {
  identidad: IdCard,
  ayuno: UtensilsCrossed,
  medicamentos: Pill,
  examenes: FlaskConical,
}

const ORDEN: Clave[] = ['identidad', 'ayuno', 'medicamentos', 'examenes']

// Durante la llamada, un tema entra en verificación cuando Eloísa lo pregunta.
// Se miran solo las preguntas (¿…?) para que las indicaciones leídas en voz alta
// ("traer exámenes") no adelanten una cápsula.
const PREGUNTA: Record<Clave, RegExp> = {
  identidad: /nacimiento/i,
  ayuno: /repite|ayuno/i,
  medicamentos: /medicamento|f[aá]rmaco/i,
  examenes: /ex[aá]men/i,
}

// Solo se lee el estado que muestra el ícono; "Pendiente" y "Verificando…" ya lo dicen con palabras.
const LECTURA_ESTADO: Partial<Record<EstadoCapsula, string>> = {
  ok: 'verificado',
  warn: 'requiere revisión',
}

const EN_LINEA = (i: Intento) => i.estado === 'marcando' || i.estado === 'en_curso'

function preguntasDe(i: Intento): string {
  return i.transcripcion
    .filter((l) => l.quien === 'agente')
    .flatMap((l) => l.texto.match(/¿[^?]*\?/g) ?? [])
    .join(' ')
}

/** Resultado estructurado de una llamada terminada. Lo ambiguo nunca queda en "ok". */
function desdeDatos(clave: Clave, d: DatosGuion, resultado: Intento['resultado']): Pick<Capsula, 'estado' | 'valor'> {
  switch (clave) {
    case 'identidad':
      return d.identidad ? { estado: 'ok', valor: 'Comprobada' } : { estado: 'warn', valor: 'Sin comprobar' }
    case 'ayuno':
      if (!d.ayuno) return { estado: 'idle', valor: 'No consultado' }
      return /repite/i.test(d.ayuno) ? { estado: 'ok', valor: 'Repite la indicación' } : { estado: 'warn', valor: d.ayuno }
    case 'medicamentos':
      if (!d.medicamentos) return { estado: 'idle', valor: 'No consultado' }
      return { estado: resultado === 'alerta' ? 'warn' : 'ok', valor: d.medicamentos }
    case 'examenes':
      if (!d.examenes || /no consultado/i.test(d.examenes)) return { estado: 'idle', valor: 'No consultado' }
      return { estado: 'ok', valor: d.examenes }
  }
}

function capsulasDe(intento: Intento | null, fila: Fila | null): Capsula[] {
  // Un intento de otra cirugía no pinta las cápsulas de la fila en foco.
  const i = intento && (!fila || !intento.filaId || intento.filaId === fila.id) ? intento : null
  const preguntas = i && EN_LINEA(i) ? preguntasDe(i) : ''

  return ORDEN.map((clave): Capsula => {
    const base = {
      clave,
      titulo: TITULO[clave],
      icono: ICONO[clave],
      ayuda: clave === 'ayuno' && fila?.indicaciones ? `Indicación: ${fila.indicaciones}` : undefined,
    }
    if (!i) return { ...base, estado: 'idle', valor: 'Pendiente' }
    if (EN_LINEA(i)) {
      return PREGUNTA[clave].test(preguntas) ? { ...base, estado: 'extracting', valor: 'Verificando…' } : { ...base, estado: 'idle', valor: 'Pendiente' }
    }
    if (i.estado === 'completado' && i.datos) return { ...base, ...desdeDatos(clave, i.datos, i.resultado) }
    return { ...base, estado: 'idle', valor: 'Pendiente' }
  })
}

export function ExtractionCapsules({ intento, fila }: ExtractionCapsulesProps) {
  const reducirMovimiento = useReducedMotion() ?? false
  const capsulas = capsulasDe(intento, fila)

  return (
    <section className="capsules" aria-label="Datos que verifica Eloísa">
      <ul className="capsules__grid">
        {capsulas.map((c) => {
          const Icono = c.icono
          const lectura = LECTURA_ESTADO[c.estado]
          return (
            <li key={c.clave} className="capsule" data-estado={c.estado} aria-busy={c.estado === 'extracting' || undefined} title={c.ayuda}>
              <span className="capsule__head">
                <Icono className="capsule__icon" aria-hidden="true" />
                <span className="capsule__title">{c.titulo}</span>
                {c.estado === 'ok' && <Check className="capsule__mark" aria-hidden="true" strokeWidth={2.4} />}
                {c.estado === 'warn' && <TriangleAlert className="capsule__mark" aria-hidden="true" />}
              </span>
              <span className="sr-only">{lectura ? `, ${lectura}: ` : ': '}</span>
              {/* key por estado: el valor se monta de nuevo y entra con un fundido corto (tailwind.css). */}
              <span key={c.estado} className="capsule__value" title={lectura ? c.valor : undefined}>
                {c.estado === 'extracting' && !reducirMovimiento ? (
                  <ShimmeringText text={c.valor} startOnView={false} duration={1.8} repeatDelay={0.4} spread={1.6} color="#4E6467" shimmerColor="#116469" />
                ) : (
                  c.valor
                )}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
