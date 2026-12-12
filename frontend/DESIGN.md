---
name: Alba Salud
description: Coordinación quirúrgica preventiva. Eloísa confirma; tu equipo decide.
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
  button-primary:
    backgroundColor: "{colors.terracota}"
    textColor: "{colors.crema-accion}"
    rounded: "{rounded.medium}"
    height: "40px"
    padding: "0 18px"
  button-primary-hover:
    backgroundColor: "{colors.terracota-hondo}"
    textColor: "{colors.crema-accion}"
  button-secondary:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.medium}"
    height: "40px"
    padding: "0 18px"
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

# Design System: Alba Salud

> **Estado:** identidad de referencia, todavía no aplicada al código. La app en `main` sigue con la paleta teal de "eloisa". Una implementación completa de esta guía (tokens, componentes, logos, favicons, imagen para redes y el generador de la marca) quedó guardada en la rama `identidad-alba-salud-completa`. Las fotos de `referencias/` muestran cómo se ve aplicada.

## Overview

**Creative North Star: "Amanecer en agua quieta"**

Alba Salud es la marca y Eloísa es la asistente de voz que vive dentro de ella. Eloísa confirma a los pacientes por teléfono, detecta riesgos y propone reemplazos, y una persona de coordinación decide siempre. La identidad tiene que transmitir confianza y calma a un equipo clínico que trabaja con poco margen y mira esta pantalla durante toda la jornada.

El motivo es el amanecer sobre agua quieta: un día que empieza en orden. El calor lo pone un solo naranjo, inspirado en el de Claude y usado con disciplina; el resto es papel casi neutro y tinta cálida. Es una herramienta de trabajo (modo Operate), así que la ambición se nota en la precisión y la contención, no en efectos.

Quedan fuera a propósito:
- Fondos beige o crema genéricos.
- Texto con degradado y brillos animados.
- Rayos de sol en el logo o en cualquier ilustración.
- Estados de alerta pintados con el naranjo de marca.

**Key Characteristics:**
- Un solo acento cálido (`alba`) y un color de acción más profundo (`terracota`).
- Lienzo casi neutro y superficies blancas con borde de 1 px.
- Estados con su propio color, ícono y palabra, nunca en naranjo.
- Eloísa se presenta como un sol entero y cálido, nunca como un personaje.

**Referencias visuales** (`frontend/referencias/`):
- `identidad-alba-salud.png`: logo, ícono de app, favicons, avatar de Eloísa, paleta, estados y tipografía.
- `app-tablero-reposo.png`: tablero en vivo antes de iniciar, en escritorio.
- `app-tablero-ronda.png`: tablero durante una ronda de llamadas, con los estados en riesgo, riesgo grave y en llamada.
- `app-tabla.png`: tabla quirúrgica con la identidad aplicada.
- `app-movil.png`: tablero en móvil (390 × 844).
- `imagen-redes-og.png`: imagen para compartir (1200 × 630).

## Colors

Un naranjo de amanecer sobre papel casi neutro, con tinta cálida y estados que nunca se confunden con la marca.

### Primary
- **Alba** (#D97757): el color de marca. Se usa en el sol del logo, el orbe de Eloísa, las ondas de audio, los bordes de lo que está pasando ahora y las barras de progreso. Nunca como texto sobre blanco (3,1:1).
- **Alba claro** (#E89B7A) y **Alba hondo** (#C4613F): degradados del sol y profundidad del orbe.
- **Terracota** (#B0502C): acción. Se usa en botones primarios, enlaces, foco, selección y la fila activa. Tiene 5,2:1 sobre blanco. El texto encima va en **Crema de acción** (#FFFBF7, 5,1:1).
- **Terracota hondo** (#8F3F21): hover y presionado (7,0:1 con crema).
- **Durazno** (#FBEDE4) y **Durazno suave** (#F6DCCD): tinte de selección, evidencia de Eloísa y superficies de algo en curso.

### Neutral
- **Lienzo** (#F7F6F4): fondo de la aplicación. Es casi neutro a propósito, porque el calor lo pone el naranjo y no el fondo.
- **Superficie** (#FFFFFF): tarjetas, paneles y tablas.
- **Hundido** (#F1EFEC): zonas hundidas y hover neutro.
- **Borde** (#ECE5DD) y **Borde fuerte** (#D6CCC1): separadores de 1 px e inputs.
- **Tinta** (#221C18): texto principal (16,8:1).
- **Tinta secundaria** (#5E544C): texto secundario (7,4:1).
- **Tinta tenue** (#6B6158): metadatos (6,0:1).
- **Tinta decorativa** (#9A8F85): solo placeholders y decoración, nunca información.
- **Noche** (#1A1512): fondos oscuros de marca (logo en negativo, ícono noche).

### Estados
- **Confirmado, en salvia:** texto #2F6B4E sobre #EAF3EE, con borde #BFDCCB. Comunica calma y "todo en orden".
- **En llamada, en marca:** texto #B0502C con borde vivo #D97757. Es el único estado que usa el naranjo, porque es Eloísa trabajando.
- **Pendiente:** texto #5A534C sobre #F1EDE8.
- **Riesgo, en ocre:** texto #7A5506 sobre #FCF4D4; íconos y bordes en #A87C00.
- **Riesgo grave, en carmín:** texto #B42345 sobre #FCF0F3. Las acciones destructivas usan la misma familia.
- **Sondeo:** texto #3B5CCC sobre #EEF1FB.

### Named Rules
**The One Sun Rule.** El naranjo `alba` aparece solo donde Eloísa está presente o donde algo está pasando ahora. Si un elemento naranjo no se mueve ni significa "en curso", debe ir en terracota o en un neutro.

**The Honest State Rule.** Ningún estado de alerta usa el naranjo de marca. El riesgo va en ocre y el riesgo grave en carmín, siempre con ícono y palabra.

## Typography

**Interfaz y logo:** Outfit (variable, OFL), servida localmente. Es geométrica y cercana, sin frialdad.

**Datos:** IBM Plex Mono (400 y 500) con cifras tabulares, solo para horas, teléfonos, duraciones y telemetría. Nunca se usa como disfraz "técnico".

### Hierarchy
- **Title** (600, 24 px, 1,15, −0,025 em): h1 de página.
- **Heading** (600, 19 px, 1,25, −0,015 em): h2, nombre del paciente en curso y títulos de panel. Queda a 1,27:1 sobre el cuerpo.
- **Body** (400, 15 px, 1,5): cuerpo, celdas y controles.
- **Label** (500, 13 px): etiquetas, metadatos y encabezados de columna.
- **Data** (IBM Plex Mono 400, 15 px, cifras tabulares): horas y teléfonos.

## Layout

La densidad es la de una herramienta de trabajo. La grilla es de 4 px (4, 8, 12, 16, 24, 32, 48 y 64 px), con grupos apretados y separaciones generosas.

En escritorio, el tablero en vivo usa dos columnas: el escenario de Eloísa a la izquierda y los pabellones a la derecha. En móvil se apila en una sola columna y la barra superior muestra el ícono en vez del logo completo.

## Elevation & Depth

El sistema es plano, con capas tonales: superficies blancas sobre el lienzo, separadas por bordes de 1 px. Hay una sola sombra, para lo que flota (barra de decisión y popovers).

**Shadow Vocabulary:**
- `0 16px 40px -24px rgba(34, 24, 18, 0.28)`: elementos flotantes. Es una sombra cálida, desplazada y difusa.

## Shapes

Las curvas son suaves:
- 4 px en controles pequeños.
- 8 px en botones e inputs.
- 12 px en tarjetas y paneles.
- Píldora completa en los chips de estado.

Los bordes son de 1 px y van completos, nunca solo de un lado. La tarjeta de pabellón conserva su forma de pase de embarque, con muescas y una perforación punteada de 1 px.

## Components

### Firma Alba Salud (logo)

El símbolo es medio sol que asoma sobre el horizonte, con tres líneas de reflejo que se acortan: el amanecer sobre agua quieta.

**Construcción** (caja de 100 × 100):
- **Sol:** medio círculo de radio 27, centrado en x = 50, con la base en y = 55.
- **Reflejos:** tres barras redondeadas de 6,5 de alto, centradas en x = 50:
  - en y = 62, de 84 de ancho;
  - en y = 72,5, de 58 de ancho;
  - en y = 83, de 30 de ancho.

**Nombre:** va en minúsculas. **alba** va en Outfit 600 y **salud** en Outfit 340, ambos con tracking de −0,015 em. En el logo horizontal, el símbolo va desde la ascendente de la "l" hasta un poco bajo la línea base, a 0,32 em del texto.

**Variantes:**
- **Color:** sol en alba, líneas y "alba" en tinta, "salud" en tinta secundaria.
- **Noche:** sol en alba, resto en crema (#FFFBF7) y "salud" en #D9CFC4.
- **Una tinta** y **blanco**.

**Ícono de app:** el símbolo en crema sobre un cuadrado alba con esquinas del 22,5 %. Tiene variantes sobre noche y sobre durazno.

**Favicon (16 a 48 px):** versión simplificada de dos líneas, con el sol de radio 31 y barras de 10 de alto.

**Uso:** el espacio libre alrededor es igual al alto del medio sol. El logo horizontal mide como mínimo 96 px de ancho; bajo eso se usa el ícono.

### Eloísa

Eloísa es el sol entero: un orbe con degradado radial cálido, de #FDE6D8 al centro, pasando por #E89B7A y #D97757, hasta #C4613F en el borde.

En la app es el orbe 3D, con tres temas:
- **Amanecer:** el tema por defecto.
- **Durazno:** más suave.
- **Arcilla:** más profundo.

Bajo el orbe, el estado ("Escuchando", "Eloísa hablando") va en un chip con punto. El texto que dice qué está haciendo respira con un cambio suave de opacidad en un solo color; con movimiento reducido queda fijo.

### Botones

- **Primario:** relleno terracota con texto crema, de 40 px de alto y 8 px de radio; en hover pasa a terracota hondo.
- **Secundario:** blanco, con borde fuerte y texto en tinta.
- **Destructivo:** blanco, con borde y texto carmín.

Todos muestran el foco con un anillo terracota visible.

### Chips de estado

Son píldoras de 24 px con ícono, palabra y los colores de la sección Estados. "En llamada" es el único con borde vivo naranjo.

### Tarjeta de pabellón (pase de embarque)

Es una superficie blanca con borde de 1 px y radio de 12 px. La hora va a la izquierda en IBM Plex Mono, luego la perforación punteada y, a la derecha, los datos del paciente.

- **Activa:** borde terracota doble.
- **En riesgo:** talón con fondo ocre claro y borde ocre.
- **Riesgo grave:** borde carmín.

### Cápsulas de datos clínicos

- **Mientras Eloísa verifica:** borde vivo alba y fondo durazno.
- **Verificado:** fondo y borde salvia, con sello circular salvia y check blanco.
- **Alerta clínica:** fondo y borde ocre, con sello ocre.

## Do's and Don'ts

### Do:
- **Do** usar `alba` (#D97757) solo para Eloísa y para lo que está pasando ahora; las acciones van en `terracota` (#B0502C).
- **Do** poner el texto sobre terracota en crema (#FFFBF7).
- **Do** acompañar cada estado con ícono y palabra, además del color.
- **Do** usar IBM Plex Mono con cifras tabulares solo para horas, teléfonos y duraciones.
- **Do** respetar el movimiento reducido: el estado se tiene que entender sin animación.

### Don't:
- **Don't** usar el naranjo de marca para riesgos, alertas o errores.
- **Don't** usar fondos crema o beige; el lienzo es #F7F6F4.
- **Don't** usar texto con degradado ni brillos animados.
- **Don't** dibujar rayos alrededor del sol ni cambiar las proporciones del símbolo.
- **Don't** usar el naranjo `alba` como color de texto sobre blanco.
- **Don't** usar bordes solo de un lado como acento en tarjetas.
