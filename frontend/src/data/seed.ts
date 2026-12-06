import type { Candidato, Estado, Fila } from './types'
import { addDays, nextWorkday, weekStart } from './format'

// Escenario sintético de un hospital público chileno. Nombres, fechas de
// nacimiento, comunas y teléfonos son ficticios; los teléfonos son números de
// prueba. En la simulación, el último dígito del teléfono decide la respuesta.

export const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`

type Base = Omit<
  Fila,
  'id' | 'estadoContacto' | 'estadoCirugia' | 'estadoCupo' | 'intentos' | 'proximoIntento' | 'actualizado' | 'origen' | 'original' | 'avisoCambio'
>

export function nuevaFila(parcial: Partial<Fila> = {}): Fila {
  return {
    id: uid(),
    fecha: '',
    hora: '',
    pabellon: '',
    especialidad: '',
    duracion: null,
    paciente: '',
    nacimiento: '',
    comuna: '',
    telefono: '',
    indicaciones: '',
    estadoContacto: 'pendiente',
    estadoCirugia: 'programada',
    estadoCupo: 'asignado',
    intentos: 0,
    proximoIntento: null,
    actualizado: new Date().toISOString(),
    origen: 'manual',
    original: null,
    avisoCambio: null,
    ...parcial,
  }
}

export function nuevoCandidato(parcial: Partial<Candidato> = {}): Candidato {
  return {
    id: uid(),
    nombre: '',
    nacimiento: '',
    comuna: '',
    telefono: '',
    especialidad: '',
    bloques: [],
    duracion: null,
    preparacionHasta: '',
    avisoMinimoHoras: 24,
    requiereCama: false,
    insumos: '',
    prioridad: 99,
    reserva: false,
    compromiso: null,
    ...parcial,
  }
}

export const AYUNO = 'Ayuno desde las 22:00 del día anterior.'

export function crearEscenario(): Estado {
  const dia = nextWorkday()
  const lunes = weekStart(dia)
  const d = (n: number) => addDays(lunes, n)

  // Día principal en orden de hora y sin cruces dentro de cada pabellón.
  // El último dígito del teléfono decide la respuesta simulada: 7 posterga,
  // 8 anticoagulante, 9 duda, 0 riesgo grave, 6 no contesta, 5 ocupado al
  // primer intento. Sin comuna, la identidad no se comprueba y pasa a revisión.
  const filas: Base[] = [
    { fecha: dia, hora: '08:00', pabellon: 'Pabellón 1', especialidad: 'Cirugía general', duracion: 90, paciente: 'Carolina Muñoz Reyes', nacimiento: '14-03-1968', comuna: 'Puente Alto', telefono: '+56 9 0000 0101', indicaciones: `${AYUNO} Traer exámenes de sangre.` },
    { fecha: dia, hora: '08:00', pabellon: 'Pabellón 2', especialidad: 'Traumatología', duracion: 90, paciente: 'Luis Araya Gutiérrez', nacimiento: '09-01-1962', comuna: 'Maipú', telefono: '+56 9 0000 0135', indicaciones: `${AYUNO} Traer radiografías.` },
    { fecha: dia, hora: '08:00', pabellon: 'Pabellón CMA', especialidad: 'Oftalmología', duracion: 30, paciente: 'Elena Morales Bravo', nacimiento: '19-06-1950', comuna: 'Independencia', telefono: '+56 9 0000 0181', indicaciones: 'Sin ayuno. Venir sin maquillaje.' },
    { fecha: dia, hora: '08:30', pabellon: 'Pabellón 3', especialidad: 'Urología', duracion: 60, paciente: 'Ana María Castillo Vera', nacimiento: '05-12-1966', comuna: 'Macul', telefono: '+56 9 0000 0164', indicaciones: AYUNO },
    { fecha: dia, hora: '08:45', pabellon: 'Pabellón CMA', especialidad: 'Oftalmología', duracion: 30, paciente: 'Sergio Pizarro Cáceres', nacimiento: '03-10-1955', comuna: 'Conchalí', telefono: '+56 9 0000 0199', indicaciones: 'Sin ayuno. Traer gotas indicadas.' },
    { fecha: dia, hora: '09:00', pabellon: 'Pabellón 4', especialidad: 'Ginecología', duracion: 75, paciente: 'Claudia Figueroa Soto', nacimiento: '26-08-1980', comuna: 'Quilicura', telefono: '+56 9 0000 0120', indicaciones: AYUNO },
    // Bloque de la prueba en vivo: inyectarJuradoYLlamar reemplaza a esta persona.
    { fecha: dia, hora: '09:30', pabellon: 'Pabellón 2', especialidad: 'Cirugía general', duracion: 60, paciente: 'Tomás Bravo Sandoval', nacimiento: '24-04-1963', comuna: 'San Ramón', telefono: '+56 9 0000 0158', indicaciones: `${AYUNO} Traer exámenes de sangre.`, escenarioDemo: 'riesgo_anticoagulante' },
    { fecha: dia, hora: '09:30', pabellon: 'Pabellón CMA', especialidad: 'Otorrinolaringología', duracion: 45, paciente: 'Valentina Herrera Díaz', nacimiento: '22-03-1994', comuna: 'Estación Central', telefono: '+56 9 0000 0112', indicaciones: AYUNO },
    { fecha: dia, hora: '10:00', pabellon: 'Pabellón 1', especialidad: 'Cirugía general', duracion: 60, paciente: 'Héctor Valdés Fuentes', nacimiento: '02-11-1975', comuna: 'La Florida', telefono: '+56 9 0000 0117', indicaciones: AYUNO },
    { fecha: dia, hora: '10:30', pabellon: 'Pabellón 2', especialidad: 'Traumatología', duracion: 90, paciente: 'Patricia Rojas Navarro', nacimiento: '30-05-1971', comuna: 'Ñuñoa', telefono: '+56 9 0000 0144', indicaciones: `${AYUNO} Suspender aspirina 7 días antes.` },
    { fecha: dia, hora: '11:00', pabellon: 'Pabellón 3', especialidad: 'Urología', duracion: 90, paciente: 'Ricardo Sepúlveda Mora', nacimiento: '11-04-1958', comuna: 'Recoleta', telefono: '+56 9 0000 0176', indicaciones: `${AYUNO} Traer orden de examen de orina.` },
    { fecha: dia, hora: '11:30', pabellon: 'Pabellón 1', especialidad: 'Cirugía general', duracion: 90, paciente: 'Rosa Contreras Lillo', nacimiento: '21-07-1959', comuna: 'San Bernardo', telefono: '+56 9 0000 0122', indicaciones: `${AYUNO} Venir con acompañante.` },
    { fecha: dia, hora: '12:30', pabellon: 'Pabellón 2', especialidad: 'Traumatología', duracion: 60, paciente: 'Manuel Espinoza Tapia', nacimiento: '17-09-1984', comuna: 'Pudahuel', telefono: '+56 9 0000 0153', indicaciones: AYUNO },
    { fecha: dia, hora: '12:30', pabellon: 'Pabellón 4', especialidad: 'Ginecología', duracion: 60, paciente: 'Daniela Fuentes Ortiz', nacimiento: '13-02-1988', comuna: '', telefono: '+56 9 0000 0143', indicaciones: AYUNO },
    // Resto de la semana
    { fecha: d(1), hora: '08:00', pabellon: 'Pabellón 1', especialidad: 'Cirugía general', duracion: 120, paciente: 'Fernando Lagos Ruiz', nacimiento: '08-08-1970', comuna: 'Lo Espejo', telefono: '+56 9 0000 0131', indicaciones: AYUNO },
    { fecha: d(1), hora: '10:30', pabellon: 'Pabellón 2', especialidad: 'Traumatología', duracion: 90, paciente: 'Camila Olivares Peña', nacimiento: '15-11-1990', comuna: 'Cerrillos', telefono: '+56 9 0000 0142', indicaciones: AYUNO },
    { fecha: d(1), hora: '09:00', pabellon: 'Pabellón CMA', especialidad: 'Oftalmología', duracion: 30, paciente: 'Arturo Méndez Soto', nacimiento: '27-01-1949', comuna: 'Renca', telefono: '+56 9 0000 0154', indicaciones: 'Sin ayuno.' },
    { fecha: d(2), hora: '08:30', pabellon: 'Pabellón 3', especialidad: 'Urología', duracion: 60, paciente: 'Gabriel Rivas Ponce', nacimiento: '04-04-1977', comuna: 'Peñalolén', telefono: '+56 9 0000 0163', indicaciones: AYUNO },
    { fecha: d(2), hora: '11:00', pabellon: 'Pabellón 4', especialidad: 'Ginecología', duracion: 90, paciente: 'Marcela Ibáñez Torres', nacimiento: '18-12-1983', comuna: 'La Granja', telefono: '+56 9 0000 0172', indicaciones: AYUNO },
    { fecha: d(3), hora: '08:00', pabellon: 'Pabellón 1', especialidad: 'Cirugía general', duracion: 90, paciente: 'Osvaldo Zúñiga Rey', nacimiento: '29-09-1965', comuna: 'El Bosque', telefono: '+56 9 0000 0183', indicaciones: AYUNO },
    { fecha: d(3), hora: '09:30', pabellon: 'Pabellón CMA', especialidad: 'Otorrinolaringología', duracion: 45, paciente: 'Paula Cifuentes Vega', nacimiento: '10-06-2001', comuna: 'Lo Prado', telefono: '+56 9 0000 0191', indicaciones: AYUNO },
    { fecha: d(4), hora: '08:00', pabellon: 'Pabellón 2', especialidad: 'Traumatología', duracion: 120, paciente: 'Rodrigo Alarcón Mella', nacimiento: '12-02-1973', comuna: 'Quinta Normal', telefono: '+56 9 0000 0114', indicaciones: `${AYUNO} Traer radiografías.` },
  ]

  const prep = (n: number) => addDays(dia, n)
  // En sondeo y citación el último dígito también decide: 4 declina la citación,
  // 5 y 9 ponen condición, 7 y 0 no están disponibles, 6 no contesta.
  const candidatos: Candidato[] = [
    // #1 de Cirugía general: calza al 100 % con el bloque de las 09:30 en Pabellón 2 y acepta la citación.
    nuevoCandidato({ nombre: 'Marta Gallardo Ríos', nacimiento: '07-07-1969', comuna: 'La Cisterna', telefono: '+56 9 0000 0212', especialidad: 'Cirugía general', bloques: ['Pabellón 1', 'Pabellón 2'], duracion: 60, preparacionHasta: prep(30), avisoMinimoHoras: 6, prioridad: 1, insumos: '' }),
    // Declina la citación: muestra el avance al siguiente suplente aprobado.
    nuevoCandidato({ nombre: 'Pedro Salinas Mena', nacimiento: '23-03-1961', comuna: 'San Miguel', telefono: '+56 9 0000 0224', especialidad: 'Cirugía general', bloques: ['Pabellón 1'], duracion: 45, preparacionHasta: prep(20), avisoMinimoHoras: 12, prioridad: 2 }),
    nuevoCandidato({ nombre: 'Gloria Cárdenas Lagos', nacimiento: '01-05-1957', comuna: 'Pedro Aguirre Cerda', telefono: '+56 9 0000 0232', especialidad: 'Cirugía general', bloques: ['Pabellón 1', 'Pabellón 3'], duracion: 90, preparacionHasta: prep(25), avisoMinimoHoras: 12, prioridad: 3 }),
    nuevoCandidato({ nombre: 'Iván Toro Medina', nacimiento: '16-10-1979', comuna: 'Huechuraba', telefono: '+56 9 0000 0243', especialidad: 'Cirugía general', bloques: ['Pabellón 1'], duracion: 50, preparacionHasta: prep(-3), avisoMinimoHoras: 12, prioridad: 4 }),
    nuevoCandidato({ nombre: 'Francisca Riquelme Paz', nacimiento: '28-02-1986', comuna: 'Vitacura', telefono: '+56 9 0000 0252', especialidad: 'Cirugía general', bloques: ['Pabellón 2'], duracion: 60, preparacionHasta: prep(40), avisoMinimoHoras: 12, prioridad: 5 }),
    nuevoCandidato({ nombre: 'Raúl Henríquez Vidal', nacimiento: '09-09-1952', comuna: 'Lo Barnechea', telefono: '+56 9 0000 0261', especialidad: 'Cirugía general', bloques: ['Pabellón 1'], duracion: 60, preparacionHasta: prep(15), avisoMinimoHoras: 12, requiereCama: true, prioridad: 6, insumos: 'Malla quirúrgica' }),
    nuevoCandidato({ nombre: 'Sonia Paredes Molina', nacimiento: '14-01-1964', comuna: 'Providencia', telefono: '+56 9 0000 0278', especialidad: 'Cirugía general', bloques: ['Pabellón 1'], duracion: 60, preparacionHasta: prep(18), avisoMinimoHoras: 72, prioridad: 7 }),
    nuevoCandidato({ nombre: 'Andrés Vergara Silva', nacimiento: '30-11-1982', comuna: 'Cerro Navia', telefono: '+56 9 0000 0285', especialidad: 'Cirugía general', bloques: ['Pabellón 1'], duracion: 55, preparacionHasta: prep(12), avisoMinimoHoras: 12, prioridad: 8 }),
    nuevoCandidato({ nombre: 'Lorena Campos Aguilera', nacimiento: '06-06-1974', comuna: 'San Joaquín', telefono: '+56 9 0000 0293', especialidad: 'Cirugía general', bloques: ['Pabellón 1'], duracion: 60, preparacionHasta: prep(22), avisoMinimoHoras: 12, prioridad: 9, reserva: true }),
    nuevoCandidato({ nombre: 'Cristián Navarro Pinto', nacimiento: '19-04-1967', comuna: 'Maipú', telefono: '+56 9 0000 0311', especialidad: 'Traumatología', bloques: ['Pabellón 2'], duracion: 90, preparacionHasta: prep(28), avisoMinimoHoras: 12, prioridad: 1 }),
    nuevoCandidato({ nombre: 'Mónica Saavedra Rojas', nacimiento: '02-02-1978', comuna: 'Pudahuel', telefono: '+56 9 0000 0326', especialidad: 'Traumatología', bloques: ['Pabellón 2'], duracion: 80, preparacionHasta: prep(14), avisoMinimoHoras: 12, prioridad: 2 }),
    nuevoCandidato({ nombre: 'Felipe Orellana Díaz', nacimiento: '25-12-1960', comuna: 'Ñuñoa', telefono: '+56 9 0000 0333', especialidad: 'Traumatología', bloques: ['Pabellón 2'], duracion: 120, preparacionHasta: prep(30), avisoMinimoHoras: 12, prioridad: 3 }),
    nuevoCandidato({ nombre: 'Javiera Muñoz Leiva', nacimiento: '11-08-1991', comuna: 'Santiago', telefono: '+56 9 0000 0349', especialidad: 'Traumatología', bloques: ['Pabellón 2', 'Pabellón 4'], duracion: 60, preparacionHasta: prep(21), avisoMinimoHoras: 12, prioridad: 4 }),
    nuevoCandidato({ nombre: 'Hernán Castro Peña', nacimiento: '20-10-1955', comuna: 'Recoleta', telefono: '+56 9 0000 0412', especialidad: 'Urología', bloques: ['Pabellón 3'], duracion: 90, preparacionHasta: prep(26), avisoMinimoHoras: 12, prioridad: 1 }),
    nuevoCandidato({ nombre: 'Isabel Tapia Correa', nacimiento: '08-03-1972', comuna: 'Independencia', telefono: '+56 9 0000 0427', especialidad: 'Urología', bloques: ['Pabellón 3'], duracion: 60, preparacionHasta: prep(19), avisoMinimoHoras: 12, prioridad: 2 }),
    nuevoCandidato({ nombre: 'Ximena Bustos Rivas', nacimiento: '15-05-1948', comuna: 'Conchalí', telefono: '+56 9 0000 0511', especialidad: 'Oftalmología', bloques: ['Pabellón CMA'], duracion: 30, preparacionHasta: prep(33), avisoMinimoHoras: 12, prioridad: 1 }),
  ]

  const ahora = new Date().toISOString()
  return {
    version: 1,
    filas: filas.map((b) => nuevaFila({ ...b })),
    candidatos,
    intentos: [],
    alertas: [],
    reemplazos: [],
    eventos: [
      { id: uid(), at: ahora, tipo: 'sistema', actor: 'Sistema', filaId: null, texto: 'Escenario de demostración cargado con datos sintéticos.' },
    ],
    revisiones: [],
    config: { intervaloMin: 0.5, maxIntentos: 3, corte: '20:00', plazoCitacionMin: 1, camasDisponibles: false },
    jornadasCerradas: [],
  }
}
