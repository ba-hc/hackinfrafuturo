import type { CampoExtraccion, Candidato, DatosGuion, EscenarioDemo, EstadoExtraccion, Fila, Linea, ResultadoLlamada } from './types'
import { fechaLarga, nombreCorto } from './format'

// Guion de prueba de Eloísa, asistente virtual. Solo repite indicaciones escritas
// en la tabla, no suspende ni promete nada y deriva dudas clínicas a una persona.
// Los textos de respuesta son sintéticos. Frases breves: se leen en vivo, línea a línea.
// Cada línea puede traer metadatos (extraccion, accion) que la simulación aplica
// en vivo; quien solo lee `texto` y `quien` no necesita cambiar nada.

export const HOSPITAL = 'Hospital de demostración'

const IDENTIDAD = 'Para confirmar que es usted, ¿me dice su fecha de nacimiento y su comuna?'

/** Nombre visible de cada escenario de demostración. */
export const ETIQUETA_ESCENARIO: Record<EscenarioDemo, string> = {
  riesgo_anticoagulante: 'Anticoagulante sin suspender',
  fiebre_desayuno: 'Fiebre y desayuno',
  confirmacion: 'Confirma todo',
  posterga: 'Posterga por motivo familiar',
}

/** Qué hace Eloísa mientras consulta cada punto del guion. */
export const ACCION_CAMPO: Record<CampoExtraccion, string> = {
  identidad: 'Verificando identidad...',
  ayuno: 'Validando ayuno...',
  medicamentos: 'Analizando medicación...',
  examenes: 'Consultando exámenes...',
}

export function presentacion(nombre: string): string {
  return `Hola, le habla Eloísa, asistente virtual del ${HOSPITAL}. Esta llamada es automática y puede quedar grabada. ¿Hablo con ${nombre}?`
}

const cuando = (f: Pick<Fila, 'fecha' | 'hora' | 'pabellon'>) =>
  `el ${f.fecha ? fechaLarga(f.fecha).toLowerCase() : '(sin fecha)'} a las ${f.hora || '(sin hora)'}, en ${f.pabellon || '(sin pabellón)'}`

export function guionConfirmacion(f: Fila): string[] {
  return [
    presentacion(f.paciente || 'la persona registrada'),
    IDENTIDAD,
    `Su cirugía es ${cuando(f)}.`,
    `El equipo le indica: ${f.indicaciones || '(sin indicaciones escritas)'}`,
    '¿Me repite la indicación principal con sus palabras?',
    '¿Podrá venir? ¿Toma algún medicamento? ¿Tiene sus exámenes?',
    'Si tiene dudas de salud o de medicamentos, las anoto y alguien del equipo le llamará.',
    'Listo, quedó registrado. Que tenga un buen día.',
  ]
}

export type ResultadoConversacion = {
  resultado: ResultadoLlamada
  lineas: Linea[]
  datos: DatosGuion | null
  cita: string | null
  condicion?: string | null
  motivo?: string // para la alerta que revisa coordinación
  prioridad?: 'urgente' | 'normal'
}

type Meta = Pick<Linea, 'extraccion' | 'accion'>

const A = (texto: string, meta: Meta = {}): Linea => ({ quien: 'agente', texto, ...meta })
const P = (texto: string, meta: Meta = {}): Linea => ({ quien: 'persona', texto, ...meta })

/** El agente pregunta por un punto: la cápsula pasa a 'extracting'. */
const consulta = (campo: CampoExtraccion, accion?: string): Meta => ({ extraccion: { campo, estado: 'extracting' }, accion })

/** La persona responde: breve pausa de clasificación y luego la cápsula queda con su estado y valor. */
const registra = (campo: CampoExtraccion, estado: EstadoExtraccion, valor?: string, evento?: string): Meta => ({
  extraccion: { campo, estado, valor, evento, pensando: true },
})

/** Datos finales del guion: las cápsulas no consultadas quedan en 'idle'. */
const datosGuion = (d: DatosGuion): DatosGuion => ({
  identidadEstado: 'idle',
  ayunoEstado: 'idle',
  medicamentosEstado: 'idle',
  examenesEstado: 'idle',
  ...d,
})

const sinPunto = (t: string) => t.replace(/\.\s*$/, '')

function saludo(nombre: string): Linea[] {
  return [A(presentacion(nombreCorto(nombre)), { accion: 'Presentándose...' }), P('Sí, soy yo.')]
}

function identidadCompleta(f: Pick<Fila, 'nacimiento' | 'comuna'>): boolean {
  return !!f.nacimiento.trim() && !!f.comuna.trim()
}

/** Saludo y comprobación de dos datos ficticios de identidad. */
function identificacion(f: Fila): Linea[] {
  const ok = identidadCompleta(f)
  const faltan = [f.nacimiento.trim(), f.comuna.trim()].filter((x) => !x).length
  return [
    ...saludo(f.paciente),
    A(IDENTIDAD, consulta('identidad')),
    P(
      `${f.nacimiento || 'No me acuerdo bien'}, ${f.comuna || 'no sé'}.`,
      ok
        ? registra('identidad', 'ok', '2 datos coinciden', 'Identidad validada (2 datos)')
        : registra('identidad', 'warn', faltan === 1 ? 'Falta 1 de 2 datos' : 'Faltan los 2 datos', 'Identidad no verificada: pasa a revisión humana'),
    ),
  ]
}

/** Fecha, hora, lugar e indicación clave, que la persona debe repetir. */
function indicacion(f: Fila, pregunta = '¿Me la repite con sus palabras?'): Linea[] {
  return [
    A(`Gracias. Su cirugía es ${cuando(f)}.`, { accion: 'Informando fecha, hora y lugar...' }),
    A(`El equipo le indica: ${f.indicaciones} ${pregunta}`, consulta('ayuno')),
  ]
}

function escenarioDe(f: Fila, digito: number, escenario?: EscenarioDemo): EscenarioDemo | null {
  if (escenario) return escenario
  if (f.escenarioDemo) return f.escenarioDemo
  if (digito === 8) return 'riesgo_anticoagulante'
  if (digito === 7) return 'posterga'
  return null
}

/**
 * Conversación de confirmación. Si hay escenario (parámetro o `f.escenarioDemo`),
 * manda sobre el último dígito del teléfono; si no, decide el dígito como antes.
 */
export function conversacionConfirmacion(f: Fila, digito: number, intento: number, escenario?: EscenarioDemo): ResultadoConversacion {
  const esc = escenarioDe(f, digito, escenario)
  if (!esc) {
    if (digito === 5 && intento === 1) return { resultado: 'ocupado', lineas: [], datos: null, cita: null }
    if (digito === 6) return { resultado: 'no_contesta', lineas: [], datos: null, cita: null }
    if (digito === 0) {
      const cita = '[Texto de prueba] Me siento muy mal desde ayer, tengo un dolor fuerte en el pecho.'
      return {
        resultado: 'riesgo_grave',
        lineas: [
          A(presentacion(nombreCorto(f.paciente)), { accion: 'Presentándose...' }),
          P(`Sí, soy yo. ${cita}`),
          A('Aviso ahora mismo a una persona del equipo. Si es una urgencia, llame al 131 o vaya a la urgencia más cercana.', { accion: 'Derivando a revisión humana prioritaria...' }),
        ],
        datos: datosGuion({ identidad: false }),
        cita,
        motivo: 'Riesgo grave declarado en la llamada. El guion automático se cortó.',
        prioridad: 'urgente',
      }
    }
  }

  const ident = identificacion(f)

  // Sin dos datos de identidad no se dan detalles ni se confirma: revisión humana.
  if (!identidadCompleta(f)) {
    const cita = ident[ident.length - 1].texto
    return {
      resultado: 'alerta',
      lineas: [...ident, A('No pude comprobar sus datos. Por seguridad no doy detalles de su cirugía por teléfono. Alguien del equipo le llamará.', { accion: 'Derivando a revisión humana...' })],
      datos: datosGuion({ identidad: false, identidadEstado: 'warn' }),
      cita,
      motivo: 'Identidad no verificada: faltan datos para comprobarla.',
      prioridad: 'normal',
    }
  }

  const sinAyuno = f.indicaciones.toLowerCase().includes('sin ayuno')
  const repite = sinAyuno ? 'Que no necesito ayuno.' : 'Que no coma nada desde las diez de la noche.'
  const ayunoOk = registra('ayuno', 'ok', 'Repite la indicación', sinAyuno ? 'Indicación confirmada: sin ayuno' : 'Ayuno confirmado')

  switch (esc) {
    case 'riesgo_anticoagulante': {
      const cita = 'Sigo tomando el anticoagulante que me dio el cardiólogo, nadie me dijo que lo dejara.'
      return {
        resultado: 'alerta',
        lineas: [
          ...ident,
          ...indicacion(f),
          P(repite, ayunoOk),
          A('Correcto. ¿Podrá venir? ¿Toma algún medicamento?', consulta('medicamentos')),
          P(`Sí, voy a ir. ${cita}`, registra('medicamentos', 'warn', 'Anticoagulante sin suspender', 'Riesgo detectado: no suspendió anticoagulante')),
          A('Gracias por contarme. No puedo indicarle nada sobre medicamentos. Lo anoto y alguien del equipo le llamará hoy.', { accion: 'Derivando a revisión humana...' }),
        ],
        datos: datosGuion({
          identidad: true,
          identidadEstado: 'ok',
          asistencia: 'Asistirá',
          ayuno: 'Repite la indicación',
          ayunoEstado: 'ok',
          medicamentos: 'Anticoagulante sin suspender',
          medicamentosEstado: 'warn',
          examenes: 'No consultado',
        }),
        cita,
        motivo: 'Anticoagulante sin suspender.',
        prioridad: 'normal',
      }
    }
    case 'fiebre_desayuno': {
      const cita = 'Es que ya tomé desayuno, no sabía. Y amanecí con fiebre: me tomé la temperatura y tengo 38,2.'
      const valor = 'Desayunó; fiebre de 38,2 °C'
      return {
        resultado: 'alerta',
        lineas: [
          ...ident,
          ...indicacion(f, '¿Me la repite con sus palabras? ¿Cómo amaneció hoy?'),
          P(cita, registra('ayuno', 'warn', valor, 'Riesgo detectado: desayunó y amaneció con fiebre (38,2 °C)')),
          A('Gracias por contarme. No puedo indicarle nada sobre su cirugía. Lo anoto como prioritario y alguien del equipo le llamará ahora.', { accion: 'Derivando a revisión humana prioritaria...' }),
        ],
        datos: datosGuion({ identidad: true, identidadEstado: 'ok', asistencia: 'Sin confirmar', ayuno: valor, ayunoEstado: 'warn' }),
        cita,
        motivo: 'Fiebre y ayuno incumplido: no puede operarse hoy',
        prioridad: 'urgente',
      }
    }
    case 'posterga': {
      const cita = 'No voy a poder ir ese día, tengo a mi mamá hospitalizada. ¿Se podrá la otra semana?'
      return {
        resultado: 'posterga',
        lineas: [
          ...ident,
          ...indicacion(f),
          P(repite, ayunoOk),
          A('Correcto. ¿Podrá venir ese día?', { accion: 'Confirmando asistencia...' }),
          P(cita),
          A('Gracias por avisar. Lo anoto y coordinación le llamará para reagendar.', { accion: 'Registrando postergación...' }),
        ],
        datos: datosGuion({
          identidad: true,
          identidadEstado: 'ok',
          asistencia: 'No puede asistir; prefiere la semana siguiente',
          ayuno: 'Repite la indicación',
          ayunoEstado: 'ok',
        }),
        cita,
        motivo: 'No puede asistir por un motivo familiar. Prefiere la semana siguiente.',
        prioridad: 'normal',
      }
    }
    case 'confirmacion':
    case null:
      break
  }

  if (!esc && digito === 9) {
    const cita = 'La verdad no estoy segura de operarme, quiero hablar primero con el doctor.'
    return {
      resultado: 'rechaza',
      lineas: [
        ...ident,
        ...indicacion(f),
        P(cita, registra('ayuno', 'idle', undefined, 'Duda sobre operarse: pasa a revisión humana')),
        A('Entiendo. No cambio nada de su cirugía. Anoto su consulta y alguien del equipo le llamará.', { accion: 'Derivando a revisión humana...' }),
      ],
      datos: datosGuion({ identidad: true, identidadEstado: 'ok', asistencia: 'Duda; pide hablar con su médico' }),
      cita,
      motivo: 'Duda sobre operarse. Pide hablar con su médico.',
      prioridad: 'normal',
    }
  }

  const meds = esc === 'confirmacion' || digito % 2 === 0 ? 'No tomo nada.' : 'Solo losartán para la presión. La aspirina la dejé hace una semana.'
  return {
    resultado: 'confirma',
    lineas: [
      ...ident,
      ...indicacion(f),
      P(repite, ayunoOk),
      A('Correcto. ¿Podrá venir? ¿Toma algún medicamento?', consulta('medicamentos')),
      P(`Sí, voy a ir. ${meds}`, registra('medicamentos', 'ok', meds, 'Medicación registrada (dato reportado)')),
      A('¿Tiene sus exámenes?', consulta('examenes')),
      P('Sí, los tengo impresos.', registra('examenes', 'ok', 'Los tiene', 'Exámenes confirmados')),
      A('Perfecto, queda confirmada. Si algo cambia, llame a la unidad. Que tenga un buen día.', { accion: 'Cerrando la llamada...' }),
    ],
    datos: datosGuion({
      identidad: true,
      identidadEstado: 'ok',
      asistencia: 'Asistirá',
      ayuno: 'Repite la indicación',
      ayunoEstado: 'ok',
      medicamentos: meds,
      medicamentosEstado: 'ok',
      examenes: 'Los tiene',
      examenesEstado: 'ok',
    }),
    cita: null,
  }
}

/** Saludo e identidad de un candidato o del original (sin evento en el stream). */
function introCandidato(nombre: string, nacimiento: string, comuna: string): Linea[] {
  return [
    ...saludo(nombre),
    A(IDENTIDAD, consulta('identidad')),
    P(`${nacimiento || 'No me acuerdo'}, ${comuna || 'no sé'}.`, registra('identidad', 'ok', '2 datos coinciden')),
  ]
}

const datosIdentidad = (extra: Omit<DatosGuion, 'identidad'> = {}): DatosGuion => ({ identidad: true, identidadEstado: 'ok', ...extra })

export function conversacionSondeo(c: Candidato, digito: number, cupo: Fila): ResultadoConversacion {
  if (digito === 6) return { resultado: 'no_contesta', lineas: [], datos: null, cita: null }
  const intro: Linea[] = [
    ...introCandidato(c.nombre, c.nacimiento, c.comuna),
    A(`Gracias. Podría liberarse una hora de ${cupo.especialidad.toLowerCase()} el ${fechaLarga(cupo.fecha).toLowerCase()} en la mañana.`, { accion: 'Consultando disponibilidad...' }),
    A('Solo consulto su disponibilidad: no es una citación. ¿Podría venir?'),
  ]
  const cierre = { accion: 'Registrando disponibilidad...' }
  if ([5, 9].includes(digito)) {
    const condicion = digito === 5 ? 'Solo si le avisan antes de las 18:00 de hoy.' : 'Necesita que alguien la acompañe; confirma después de hablar con su hija.'
    const cita = digito === 5 ? 'Sí, pero tendrían que avisarme antes de las seis de la tarde para organizarme.' : 'Podría, pero necesito que alguien me acompañe. Tengo que hablarlo con mi hija.'
    return {
      resultado: 'condicion',
      lineas: [...intro, P(cita), A('Anoto su disponibilidad con esa condición. Coordinación decide y, si corresponde, le llamará.', cierre)],
      datos: datosIdentidad(),
      cita,
      condicion,
    }
  }
  if ([7, 0].includes(digito)) {
    const cita = 'Esta semana no puedo, estoy fuera de Santiago.'
    return { resultado: 'no_disponible', lineas: [...intro, P(cita), A('Entiendo, gracias. Mantiene su lugar en la lista.', cierre)], datos: datosIdentidad(), cita }
  }
  return {
    resultado: 'disponible',
    lineas: [...intro, P('Sí, tengo disponibilidad. Puedo ir.'), A('Gracias, lo anoto. Coordinación decide y, si corresponde, le llamará para citarle.', cierre)],
    datos: datosIdentidad(),
    cita: null,
  }
}

export function conversacionCitacion(c: Candidato, digito: number, cupo: Fila): ResultadoConversacion {
  if (digito === 6) return { resultado: 'no_contesta', lineas: [], datos: null, cita: null }
  const intro: Linea[] = [
    ...introCandidato(c.nombre, c.nacimiento, c.comuna),
    A(`Gracias. Coordinación aprobó citarle: su cirugía es ${cuando(cupo)}.`, { accion: 'Citando al candidato aprobado...' }),
    A(`El equipo le indica: ${cupo.indicaciones} ¿Confirma que vendrá?`, consulta('ayuno')),
  ]
  if (digito === 4) {
    const cita = 'Lo conversé con mi familia y al final no puedo, perdón.'
    return {
      resultado: 'declina',
      lineas: [...intro, P(cita, registra('ayuno', 'idle')), A('Entiendo, gracias por avisar. Mantiene su lugar en la lista.', { accion: 'Registrando respuesta...' })],
      datos: datosIdentidad({ asistencia: 'Declina la citación' }),
      cita,
    }
  }
  return {
    resultado: 'confirma',
    lineas: [
      ...intro,
      P('Sí, ahí estaré. Ayuno desde las diez de la noche.', registra('ayuno', 'ok', 'Repite la indicación')),
      A('Perfecto, queda registrado. Que tenga un buen día.', { accion: 'Cerrando la llamada...' }),
    ],
    datos: datosIdentidad({ asistencia: 'Asistirá', ayuno: 'Repite la indicación', ayunoEstado: 'ok', examenes: 'Vigentes según lista de preparados' }),
    cita: null,
  }
}

export function conversacionAviso(nombre: string, nacimiento: string, comuna: string, texto: string): ResultadoConversacion {
  return {
    resultado: 'informado',
    lineas: [...introCandidato(nombre, nacimiento, comuna), A(texto, { accion: 'Avisando el cambio...' }), P('Ya, entiendo. Gracias por avisar.')],
    datos: datosIdentidad(),
    cita: null,
  }
}

/** Motivo en minúscula y sin punto final, para insertarlo en una frase. */
export function motivoEnFrase(motivo: string): string {
  const t = sinPunto(motivo)
  return t ? t[0].toLowerCase() + t.slice(1) : t
}
