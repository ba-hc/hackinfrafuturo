---
name: Alba Salud
description: Coordinación quirúrgica preventiva con llamadas de Eloísa y revisión humana.
colors:
  alba: "#D97757"
  alba-claro: "#E89B7A"
  alba-hondo: "#C4613F"
  terracota: "#B0502C"
  terracota-hondo: "#8F3F21"
  durazno: "#FBEDE4"
  durazno-suave: "#F6DCCD"
  crema-accion: "#FFFBF7"
  lienzo: "#F7F6F4"
  superficie: "#FFFFFF"
  hundido: "#F1EFEC"
  borde: "#ECE5DD"
  borde-fuerte: "#D6CCC1"
  tinta: "#221C18"
  tinta-secundaria: "#5E544C"
  tinta-tenue: "#6B6158"
  tinta-decorativa: "#9A8F85"
  noche: "#1A1512"
  salvia: "#2F6B4E"
  salvia-fondo: "#EAF3EE"
  salvia-borde: "#BFDCCB"
  ocre-texto: "#7A5506"
  ocre: "#A87C00"
  ocre-fondo: "#FCF4D4"
  carmin: "#B42345"
  carmin-fondo: "#FCF0F3"
  pendiente: "#5A534C"
  pendiente-fondo: "#F1EDE8"
  sondeo: "#3B5CCC"
  sondeo-fondo: "#EEF1FB"
typography:
  display:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "clamp(50px, 5.45vw, 88px)"
    fontWeight: 550
    lineHeight: 1.01
    letterSpacing: "-0.04em"
  display-mobile:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "clamp(35px, 10.1vw, 52px)"
    fontWeight: 550
    lineHeight: 1.01
    letterSpacing: "-0.04em"
  section:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "clamp(36px, 3.7vw, 54px)"
    fontWeight: 560
    lineHeight: 1.08
    letterSpacing: "-0.035em"
  page:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "clamp(26px, 2.2vw, 36px)"
    fontWeight: 570
    lineHeight: 1.15
    letterSpacing: "-0.03em"
  page-mobile:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 570
  patient:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "clamp(24px, 5.4cqw, 32px)"
    fontWeight: 560
    lineHeight: 1.17
  patient-row:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 530
    lineHeight: 1.35
  summary:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 560
  dialogue:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 400
    lineHeight: 1.4
  compact:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "14px"
  telemetry:
    fontFamily: "IBM Plex Mono, ui-monospace, monospace"
    fontSize: "12px"
    fontWeight: 400
  title:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  heading:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "19px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.015em"
  body:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.4
  data:
    fontFamily: "IBM Plex Mono, ui-monospace, monospace"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.3
    fontFeature: "\"tnum\""
  wordmark-alba:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontWeight: 600
    letterSpacing: "-0.015em"
  wordmark-salud:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontWeight: 340
    letterSpacing: "-0.015em"
rounded:
  cell: "2px"
  compact: "6px"
  small: "4px"
  medium: "8px"
  large: "12px"
  pill: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "6": "24px"
  "8": "32px"
  "12": "48px"
  "16": "64px"
components:
  navigation-current:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.terracota}"
    rounded: "{rounded.medium}"
    height: "44px"
    padding: "0 14px"
  input:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.medium}"
    height: "40px"
  landing-action:
    backgroundColor: "{colors.terracota}"
    textColor: "{colors.crema-accion}"
    rounded: "{rounded.medium}"
    height: "50px"
    padding: "0 22px"
  button-primary:
    backgroundColor: "{colors.terracota}"
    textColor: "{colors.crema-accion}"
    rounded: "{rounded.medium}"
    height: "40px"
    padding: "0 16px"
  button-primary-hover:
    backgroundColor: "{colors.terracota-hondo}"
    textColor: "{colors.crema-accion}"
  button-secondary:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.medium}"
    height: "40px"
    padding: "0 16px"
  button-destructive:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.carmin}"
    rounded: "{rounded.medium}"
    height: "40px"
  chip-confirmado:
    backgroundColor: "{colors.salvia-fondo}"
    textColor: "{colors.salvia}"
    rounded: "{rounded.pill}"
    height: "24px"
  chip-en-llamada:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.terracota}"
    rounded: "{rounded.pill}"
    height: "24px"
  chip-pendiente:
    backgroundColor: "{colors.pendiente-fondo}"
    textColor: "{colors.pendiente}"
    rounded: "{rounded.pill}"
    height: "24px"
  chip-riesgo:
    backgroundColor: "{colors.ocre-fondo}"
    textColor: "{colors.ocre-texto}"
    rounded: "{rounded.pill}"
    height: "24px"
  chip-riesgo-grave:
    backgroundColor: "{colors.carmin-fondo}"
    textColor: "{colors.carmin}"
    rounded: "{rounded.pill}"
    height: "24px"
  card:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.large}"
    padding: "16px"
---

# Alba Salud

## Overview

**Amanecer en agua quieta**

Una cancelación tardía puede dejar vacío un pabellón mientras otra persona espera. La portada empieza con ese problema. El horizonte de Santiago y el hospital sitúan la historia en Chile. Después, el ejemplo de Carolina y Marta muestra en qué momento puede intervenir coordinación.

En la aplicación, las horas y los nombres guían la lectura. La voz de Eloísa se reconoce por una onda plana y por el texto de su actividad. El equipo decide cuándo liberar un cupo y a quién citar.

- Un solo acento naranjo sobre fondo blanco o gris cálido.
- Agenda y detalle visibles a la vez cuando hay espacio.
- Estados con texto e ícono, legibles con el movimiento reducido.

[Portada](referencias/portada-2d.png) · [Agenda](referencias/agenda-2d.png). Las demás imágenes de `referencias/` conservan la propuesta histórica.

## Colors

### Primary

El naranjo Alba (#D97757) aparece en el sol del logotipo, el paisaje, las ondas y la llamada en curso. En la portada se reserva también para el titular de gran tamaño. En texto corriente y acciones se usa terracota (#B0502C). El botón primario lleva texto crema sobre terracota y se oscurece al pasar el puntero.

### Neutral

La agenda se lee sobre blanco. La barra lateral y la ficha de llamada se distinguen por su fondo gris cálido (#F7F6F4). La tinta principal identifica al paciente, la secundaria acompaña los datos y la tenue se reserva para información auxiliar. El fondo durazno señala la fila activa. La portada utiliza blanco continuo para integrar el cielo de la ilustración.

### Estados

La confirmación combina salvia y un visto bueno. El riesgo exige ocre y un ícono de advertencia. Una alerta grave lleva carmín. El sondeo de candidatos tiene su propio azul. Un contacto pendiente se reconoce por el círculo discontinuo y la etiqueta «Por llamar».

## Typography

Outfit variable y las dos variantes de IBM Plex Mono se sirven desde `public/brand/fonts/`, con sus licencias. La fuente monoespaciada se reserva para horas, teléfonos y datos tabulares.

### Hierarchy

El titular de portada se ajusta al ancho disponible. Por debajo de 540 px, la segunda frase puede ocupar dos líneas. En el tablero, los nombres tienen más peso que la especialidad. La hora conserva su alineación al cambiar de paciente. Los controles de planilla usan la escala compacta para dejar espacio a los datos.

## Layout

La portada sitúa el problema a la izquierda y el ejemplo de la agenda a la derecha. El paisaje se extiende de borde a borde. El caso y las preguntas pasan de dos columnas a una a los 760 px. En pantallas pequeñas, el encuadre mantiene el hospital a la izquierda y el amanecer cerca del horizonte.

La navegación se sitúa a la izquierda en escritorio, se compacta hasta 1260 px y pasa al pie de la pantalla hasta 900 px. La agenda y el detalle comparten el ancho en una proporción de 1,45 a 1. Hasta 900 px, la selección abre la ficha y «Volver a la agenda» devuelve el foco a la fila. La barra de decisiones ocupa espacio propio. La planilla y la consola de Eloísa se alternan hasta 860 px. La planilla mantiene el desplazamiento horizontal dentro del área de datos.

## Elevation & Depth

Las superficies se separan con bordes de 1 px. La sombra cálida `0 16px 40px -24px rgba(34,24,18,.28)` identifica un menú o diálogo que flota sobre la interfaz.

## Shapes

La grilla parte de 4 px. Las esquinas de 2 y 6 px se usan en selecciones de planilla y controles compactos. Los botones y campos usan 8 px, los paneles 12 o 16 px. El redondeo completo se reserva para estados breves y puntos de actividad.

## Components

### Firma Alba Salud (logo)

El símbolo es medio sol que asoma sobre el horizonte, con tres líneas de reflejo que se acortan para representar el amanecer sobre agua quieta.

El símbolo se dibuja en una caja de 100 × 100.
- El sol es un medio círculo de radio 27, centrado en x = 50, con la base en y = 55.
- Los reflejos son tres barras redondeadas de 6,5 de alto centradas en x = 50.
  - en y = 62, de 84 de ancho.
  - en y = 72,5, de 58 de ancho.
  - en y = 83, de 30 de ancho.

El nombre va en minúsculas. **alba** va en Outfit 600 y **salud** en Outfit 340, ambos con tracking de −0,015 em. En el logo horizontal, el símbolo va desde la ascendente de la "l" hasta un poco bajo la línea base, a 0,32 em del texto.

Variantes de la firma
- En color, sol en alba, líneas y "alba" en tinta, "salud" en tinta secundaria.
- En noche, sol en alba, resto en crema (#FFFBF7) y "salud" en #D9CFC4.
- **Una tinta** y **blanco**.

El ícono de app lleva el símbolo en crema sobre un cuadrado alba con esquinas del 22,5 %. Tiene variantes sobre noche y sobre durazno.

El favicon (16 a 48 px) usa una versión simplificada de dos líneas, con el sol de radio 31 y barras de 10 de alto.

El espacio libre alrededor es igual al alto del medio sol. El logo horizontal mide como mínimo 96 px de ancho. bajo eso se usa el ícono.

### Eloísa

`VoiceLine` dibuja barras SVG con GSAP. En reposo la onda permanece quieta. Durante una llamada, el texto indica si Eloísa marca, habla o escucha. La onda representa actividad y no mide la amplitud del audio. El cronómetro, la transcripción y las respuestas registradas siguen disponibles con movimiento reducido.

### Agenda

La semana permite cambiar de día sin abrir un calendario. Un punto marca los días con cirugías y el nombre accesible incluye la cantidad. Cada fila agrupa hora y pabellón, paciente y especialidad, estado y acceso al detalle. La búsqueda admite nombres, pabellones, horas y especialidades. Los posibles reemplazos aparecen junto al cupo en riesgo. La decisión se presenta con el nombre de la persona y las acciones disponibles.

### Navegación y acciones

La barra ofrece Tablero, Tabla, Preparados y Jornada. El modo de conexión se muestra junto a la configuración y la preparación de la demo. El botón terracota identifica la acción principal. Una acción secundaria usa fondo blanco y borde neutro. Una acción destructiva usa carmín. El foco de teclado se marca con un contorno terracota de 2 px.

### Movimiento

La entrada del titular y los horarios usa una secuencia GSAP. ScrollTrigger enlaza el horizonte y el ejemplo al desplazamiento nativo. En la aplicación, el cambio de vista dura 220 ms y la selección de un paciente 180 ms. Las barras de voz se mueven durante la llamada. Con movimiento reducido todas las vistas conservan su contenido y sus estados.

### Campos y planillas

Los campos llevan etiqueta, y los errores aparecen junto al dato que debe corregirse. La vista previa de CSV permite revisar filas antes de importar. La grilla conserva las alturas de encabezado y fila que utiliza el editor para calcular la selección.

## Do's and Don'ts

### Do

- Mantener el símbolo, la paleta naranjo y las tipografías locales.
- Mostrar el nombre y la hora junto a las decisiones sobre el cupo.
- Explicar quién decide y qué ocurrió en cada llamada.

### Don't

- Evitar las esferas tridimensionales, los rayos de sol y los brillos animados.
- Evitar el naranjo de marca para alertas y textos pequeños sobre blanco.
- Evitar que los paneles de decisión tapen la agenda o la transcripción.
