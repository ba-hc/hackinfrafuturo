import type { Candidato, DatosGuion, Fila, Linea, ResultadoLlamada } from './types'
import { fechaLarga, nombreCorto } from './format'

// Guion de prueba del agente. Solo repite indicaciones escritas en la tabla y
// deriva dudas clínicas a una persona. Los textos de respuesta son sintéticos.

export const HOSPITAL = 'Hospital de demostración'

export function presentacion(nombre: string): string {
  return `Hola, le llamo de la unidad de coordinación quirúrgica del ${HOSPITAL}. Soy un asistente automático y esta llamada queda grabada. ¿Hablo con ${nombre}?`
}

export function guionConfirmacion(f: Fila): string[] {
  return [
    presentacion(f.paciente || 'la persona registrada'),
    'Para comprobar su identidad, ¿me indica su fecha de nacimiento y la comuna donde vive?',
    `Su cirugía está programada para el ${f.fecha ? fechaLarga(f.fecha).toLowerCase() : '(sin fecha)'} a las ${f.hora || '(sin hora)'}, en ${f.pabellon || '(sin pabellón)'}.`,
    `Indicaciones del equipo: ${f.indicaciones || '(sin indicaciones escritas)'}`,
    '¿Me puede repetir la indicación principal con sus palabras?',
    '¿Podrá asistir? ¿Está tomando algún medicamento? ¿Tiene sus exámenes?',
    'Si tiene dudas sobre su salud o sus medicamentos, una persona del equipo le devolverá el llamado.',
  ]
}

type Resultado = {
  resultado: ResultadoLlamada
  lineas: Linea[]
  datos: DatosGuion | null
  cita: string | null
  condicion?: string | null
}

const A = (texto: string): Linea => ({ quien: 'agente', texto })
const P = (texto: string): Linea => ({ quien: 'persona', texto })

function apertura(f: Fila): Linea[] {
  return [
    A(presentacion(nombreCorto(f.paciente))),
    P('Sí, soy yo.'),
    A('Para comprobar su identidad, ¿me indica su fecha de nacimiento y la comuna donde vive?'),
    P(`${f.nacimiento || 'No me acuerdo bien'}, ${f.comuna || 'no sé'}.`),
    A(`Gracias. Su cirugía es el ${fechaLarga(f.fecha).toLowerCase()} a las ${f.hora}, en ${f.pabellon}. ${f.indicaciones} ¿Me puede repetir la indicación principal?`),
  ]
}

export function conversacionConfirmacion(f: Fila, digito: number, intento: number): Resultado {
  if (digito === 5 && intento === 1) return { resultado: 'ocupado', lineas: [], datos: null, cita: null }
  if (digito === 6) return { resultado: 'no_contesta', lineas: [], datos: null, cita: null }
  const base = apertura(f)
  const repite = f.indicaciones.toLowerCase().includes('sin ayuno') ? 'Que no necesito ayuno.' : 'Que no coma nada desde las diez de la noche.'
  switch (digito) {
    case 7: {
      const cita = 'No voy a poder ir ese día, tengo a mi mamá hospitalizada. ¿Se podrá la otra semana?'
      return {
        resultado: 'posterga',
        lineas: [...base, P(repite), A('¿Podrá asistir ese día?'), P(cita), A('Entiendo. Dejo registrado que no puede asistir y que prefiere la semana siguiente. Coordinación le llamará para reagendar.')],
        datos: { identidad: true, asistencia: 'No puede asistir; prefiere la semana siguiente', ayuno: 'Repite la indicación' },
        cita,
      }
    }
    case 8: {
      const cita = 'Sigo tomando el anticoagulante que me dio el cardiólogo, nadie me dijo que lo dejara.'
      return {
        resultado: 'alerta',
        lineas: [...base, P(repite), A('¿Podrá asistir? ¿Está tomando algún medicamento?'), P(`Sí, voy a ir. ${cita}`), A('Gracias por contarme. No puedo darle indicaciones sobre medicamentos: una persona del equipo le llamará hoy para revisarlo.')],
        datos: { identidad: true, asistencia: 'Asistirá', ayuno: 'Repite la indicación', medicamentos: 'Anticoagulante sin suspender', examenes: 'No consultado' },
        cita,
      }
    }
    case 9: {
      const cita = 'La verdad no estoy segura de operarme, quiero hablar primero con el doctor.'
      return {
        resultado: 'rechaza',
        lineas: [...base, P(cita), A('Entiendo. No cambio nada de su cirugía: dejo su consulta para que una persona del equipo le llame.')],
        datos: { identidad: true, asistencia: 'Duda; pide hablar con su médico' },
        cita,
      }
    }
    case 0: {
      const cita = '[Texto de prueba] Me siento muy mal desde ayer, tengo un dolor fuerte en el pecho.'
      return {
        resultado: 'riesgo_grave',
        lineas: [
          A(presentacion(nombreCorto(f.paciente))),
          P(`Sí, soy yo. ${cita}`),
          A('Voy a avisar ahora a una persona del equipo. Si es una urgencia, llame al 131 o vaya al servicio de urgencia más cercano.'),
        ],
        datos: { identidad: false },
        cita,
      }
    }
    default: {
      const meds = digito % 2 ? 'Solo losartán para la presión. La aspirina la dejé hace una semana.' : 'No tomo nada.'
      return {
        resultado: 'confirma',
        lineas: [
          ...base,
          P(repite),
          A('Correcto. ¿Podrá asistir? ¿Está tomando algún medicamento?'),
          P(`Sí, voy a ir. ${meds}`),
          A('¿Tiene sus exámenes?'),
          P('Sí, los tengo impresos.'),
          A('Perfecto, queda confirmada su cirugía. Si algo cambia, llame a la unidad. Que esté bien.'),
        ],
        datos: { identidad: true, asistencia: 'Asistirá', ayuno: 'Repite la indicación', medicamentos: meds, examenes: 'Los tiene' },
        cita: null,
      }
    }
  }
}

export function conversacionSondeo(c: Candidato, digito: number, cupo: Fila): Resultado {
  if (digito === 6) return { resultado: 'no_contesta', lineas: [], datos: null, cita: null }
  const intro: Linea[] = [
    A(presentacion(nombreCorto(c.nombre))),
    P('Sí, soy yo.'),
    A('Para comprobar su identidad, ¿me indica su fecha de nacimiento y la comuna donde vive?'),
    P(`${c.nacimiento}, ${c.comuna}.`),
    A(`Gracias. Le llamo solo para consultar su disponibilidad: podría liberarse una hora de ${cupo.especialidad.toLowerCase()} el ${fechaLarga(cupo.fecha).toLowerCase()} por la mañana. Esto no es una citación ni le asegura la hora. ¿Tendría disponibilidad?`),
  ]
  if ([5, 9].includes(digito)) {
    const condicion = digito === 5 ? 'Solo si le avisan antes de las 18:00 de hoy.' : 'Necesita que alguien la acompañe; confirma después de hablar con su hija.'
    const cita = digito === 5 ? 'Sí, pero tendrían que avisarme antes de las seis de la tarde para organizarme.' : 'Podría, pero necesito que alguien me acompañe. Tengo que hablarlo con mi hija.'
    return { resultado: 'condicion', lineas: [...intro, P(cita), A('Dejo registrada su disponibilidad con esa condición. Coordinación decide y, si corresponde, le llamaremos para citarle.')], datos: { identidad: true }, cita, condicion }
  }
  if ([7, 0].includes(digito)) {
    const cita = 'Esta semana no puedo, estoy fuera de Santiago.'
    return { resultado: 'no_disponible', lineas: [...intro, P(cita), A('Entiendo, gracias. Mantiene su lugar en la lista como hasta ahora.')], datos: { identidad: true }, cita }
  }
  return { resultado: 'disponible', lineas: [...intro, P('Sí, tengo disponibilidad. Puedo ir.'), A('Gracias. Coordinación revisa los casos y, si corresponde, le llamaremos para citarle.')], datos: { identidad: true }, cita: null }
}

export function conversacionCitacion(c: Candidato, digito: number, cupo: Fila): Resultado {
  if (digito === 6) return { resultado: 'no_contesta', lineas: [], datos: null, cita: null }
  const intro: Linea[] = [
    A(presentacion(nombreCorto(c.nombre))),
    P('Sí, soy yo.'),
    A('Para comprobar su identidad, ¿me indica su fecha de nacimiento y la comuna donde vive?'),
    P(`${c.nacimiento}, ${c.comuna}.`),
    A(`Coordinación aprobó citarle: su cirugía queda el ${fechaLarga(cupo.fecha).toLowerCase()} a las ${cupo.hora}, en ${cupo.pabellon}. ${cupo.indicaciones} ¿Confirma que asistirá?`),
  ]
  if (digito === 4) {
    const cita = 'Lo conversé con mi familia y al final no puedo, perdón.'
    return { resultado: 'declina', lineas: [...intro, P(cita), A('Entiendo, gracias por avisar. Mantiene su lugar en la lista.')], datos: { identidad: true, asistencia: 'Declina la citación' }, cita }
  }
  return {
    resultado: 'confirma',
    lineas: [...intro, P('Sí, ahí estaré. Ayuno desde las diez de la noche.'), A('Perfecto, queda citada su cirugía. Que esté bien.')],
    datos: { identidad: true, asistencia: 'Asistirá', ayuno: 'Repite la indicación', examenes: 'Vigentes según lista de preparados' },
    cita: null,
  }
}

export function conversacionAviso(nombre: string, nacimiento: string, comuna: string, texto: string): Resultado {
  return {
    resultado: 'informado',
    lineas: [
      A(presentacion(nombreCorto(nombre))),
      P('Sí, soy yo.'),
      A('Para comprobar su identidad, ¿me indica su fecha de nacimiento y la comuna donde vive?'),
      P(`${nacimiento || 'No me acuerdo'}, ${comuna || 'no sé'}.`),
      A(texto),
      P('Ya, entiendo. Gracias por avisar.'),
    ],
    datos: { identidad: true },
    cita: null,
  }
}
