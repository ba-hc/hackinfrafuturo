---
name: eloisa · Modo claro
version: 3.0.0
theme: light
mode: operate
colors:
  bg-canvas: "#F7FAFA"
  bg-surface: "#FFFFFF"
  bg-glass: "rgba(255, 255, 255, 0.78)"
  bg-glass-strong: "rgba(255, 255, 255, 0.84)"
  bg-glass-bar: "rgba(255, 255, 255, 0.82)"
  bg-elevated: "#E6F6F7"
  brand-tint: "#E6F6F7"
  bg-sunk: "#EEF4F4"
  bg-live: "#F2FAFB"
  border-subtle: "#E3ECEC"
  border-strong: "#C5D5D7"
  border-active: "#116469"
  border-live: "#85CED1"
  text-primary: "#0F1B1C"
  text-secondary: "#4E6467"
  text-muted: "#566B6E"
  text-faint: "#7D8F91"
  aqua: "#85CED1"
  aqua-soft: "#D8F1F2"
  action: "#116469"
  action-hover: "#0D5256"
  on-action: "#F7FAFA"
  focus: "#116469"
  status-confirmed: "#116469"
  status-calling: "#116469"
  status-calling-pulse: "#85CED1"
  status-pending: "#475569"
  status-risk: "#92400E"
  status-risk-accent: "#B45309"
  status-risk-ink: "#D97706"
  status-risk-bg: "#FEF3C7"
  status-dropped: "#C93B3B"
  status-polling: "#3B5CCC"
canvas:
  background: "#F7FAFA"
  haze: "radial-gradient(900px 420px at 85% -10%, rgba(133, 206, 209, 0.14), transparent 70%)"
typography:
  families:
    sans: "Outfit (variable 100-900), /brand/fonts/outfit-latin-variable.woff2"
    mono: "IBM Plex Mono (400, 500), /brand/fonts/ibm-plex-mono-latin-*.woff2"
  title:
    fontFamily: Outfit
    fontSize: 24px
    fontWeight: "600"
    letterSpacing: -0.025em
  heading:
    fontFamily: Outfit
    fontSize: 17px
    fontWeight: "600"
    letterSpacing: -0.015em
  body:
    fontFamily: Outfit
    fontSize: 15px
    fontWeight: "400"
    lineHeight: 1.45
  small:
    fontFamily: Outfit
    fontSize: 13px
    fontWeight: "500"
  data:
    fontFamily: IBM Plex Mono
    fontSize: 12px
    fontWeight: "400"
    note: solo telemetría tabular compacta
  kpi:
    fontFamily: IBM Plex Mono
    fontSize: 28px
    fontWeight: "500"
    letterSpacing: -0.02em
rounded:
  small: 4px
  control: 6px
  medium: 8px
  large: 12px
  pill: 999px
spacing:
  unit: 4px
  scale: [4, 8, 12, 16, 24, 32, 48, 64]
  row-height: 44px
  head-height: 40px
layout:
  header-height: 56px
  autopilot: "minmax(0, 3fr) minmax(0, 2fr) (60/40, > 960px)"
  autopilot-mobile: "escenario arriba, pabellones abajo, una sola columna con scroll (<= 960px)"
  island-reserve: "96px abajo en escritorio, 152px al final en móvil"
  tabla-completa: "minmax(0, 1fr) 440px (380px <= 1160px; una columna <= 860px)"
elevation:
  borders: "1px solid #E3ECEC"
  glass: "rgba(255, 255, 255, 0.84) + backdrop-filter: blur(14px)"
  float-shadow: "0 16px 40px -24px rgba(14, 26, 28, 0.28)"
motion:
  ease: cubic-bezier(0.22, 1, 0.36, 1)
  fast: 140ms
  base: 180ms
  panel: 240ms
  presence-pulse: 2400ms
components:
  minimal-header:
    height: 56px
    backgroundColor: "{colors.bg-glass-bar}"
    borderBottom: "1px solid {colors.border-subtle}"
    contents: "logo, selector de fecha, Probar con jurado, menú Herramientas"
  eloisa-stage:
    backgroundColor: "{colors.bg-surface}"
    contents: "hora y pabellón, paciente, orbe, cápsulas del guion, cinta autónoma"
  pabellones-strip:
    backgroundColor: "{colors.bg-canvas}"
    contents: "boarding passes del día en orden de hora, Nueva cirugía, Importar CSV"
  decision-island:
    border: "1px solid {colors.border-active}"
    backgroundColor: "{colors.bg-glass-strong}"
    rounded: 28px
    position: "fija, abajo al centro, máx. 760px"
  jury-call-popover:
    backgroundColor: "{colors.bg-glass-strong}"
    rounded: "{rounded.large}"
    mobile: "hoja inferior bajo 560px"
  risk-chip:
    textColor: "{colors.status-risk}"
    accent: "{colors.status-risk-accent}"
    backgroundColor: "{colors.status-risk-bg}"
  button-primary:
    backgroundColor: "{colors.action}"
    textColor: "{colors.on-action}"
    hover: "{colors.action-hover}"
    height: 40px
    rounded: "{rounded.medium}"
  button-secondary:
    backgroundColor: "{colors.bg-surface}"
    border: "1px solid {colors.border-strong}"
    textColor: "{colors.text-primary}"
  grid:
    backgroundColor: "{colors.bg-surface}"
    rowHeight: 44px
    rowHover: "{colors.bg-canvas}"
    selection: "{colors.brand-tint} + 1px {colors.border-active}"
  decision-box:
    border: "1px solid {colors.border-active}"
    backgroundColor: "{colors.bg-surface}"
  eloisa-evidence:
    backgroundColor: "{colors.brand-tint}"
  kpi-strip:
    backgroundColor: "{colors.bg-glass}"
    border: "1px solid {colors.border-subtle}"
  metric-bar:
    backgroundColor: "{colors.bg-glass}"
    border: "1px solid {colors.border-subtle}"
    pillHeight: 32px
    active: "{colors.brand-tint} + texto {colors.action}"
  pipeline:
    steps: 5
    node: 22px
    states: [idle, active, done, warn, bad]
  capture-item:
    backgroundColor: "{colors.bg-canvas}"
    ok: "{colors.brand-tint}"
    warn: "{colors.status-risk-bg}"
    rounded: "{rounded.medium}"
---

# eloisa · Sistema visual en modo claro

Este documento describe cómo se ve y se comporta el tablero de coordinación quirúrgica. Los valores viven en `src/styles/tokens.css`; aquí se explica cuándo usarlos. El frontmatter YAML es la referencia que pueden leer las herramientas; el texto es para las personas.

## Historia y posicionamiento

El nombre homenajea a **Eloísa Díaz Insunza (1866-1950)**, primera médica de Chile y de Sudamérica. Su trabajo en salud pública anticipaba los problemas antes de que llegaran al pabellón, y esa idea guía el producto:

> No buscamos solamente rellenar pabellones vacíos; buscamos evitar que queden vacíos en primer lugar.

Cómo se escribe el nombre:

| Contexto | Forma |
| --- | --- |
| Logotipo, wordmark, archivos, código | `eloisa` (minúsculas, sin tilde) |
| Prosa, interfaz y voz del agente | Eloísa |

El wordmark se inserta siempre como SVG (`/brand/logo/eloisa-presencia-carbon.svg` sobre fondos claros, con el componente `EloisaLogo`). No se reconstruye escribiéndolo con Outfit. Ancho mínimo en pantalla: 96 px; por debajo de eso se usa la inicial `e` de `/brand/icon/`.

La interfaz separa siempre **lo que hizo Eloísa** (llamar, escuchar, registrar) de **lo que decide coordinación** (aprobar, asignar, suspender). Esa separación también se ve: la evidencia del agente usa una superficie tintada y la decisión humana un borde teal.

## Modo y principios (Impeccable · Operate)

El tablero es una herramienta de trabajo: quien coordina tiene que encontrar todo sin pensar en la interfaz. Reglas:

- **Mostrar en vez de explicar.** Nada de párrafos que describen la pantalla. El estado se ve en el escenario, en las cápsulas del guion y en los boarding passes. Si un texto repite lo que ya muestra un control, se borra.
- **Piloto automático visible.** La vista principal tiene dos planos: Eloísa trabajando (60 %) y los pabellones del día (40 %). La única decisión humana pendiente flota abajo en la isla. La tabla editable, los preparados y la jornada son herramientas del menú, no pantallas que compiten con la llamada en vivo.
- **Silencio por defecto.** Color solo donde hay estado. El aqua aparece solo cuando algo pasa (llamada activa, cápsula en extracción). Sin títulos de página grandes ni KPIs en el tablero.
- **Controles conocidos.** Menú para herramientas, popover para la prueba con jurado, segmentado y píldoras dentro de la tabla completa. Nada inventado.

## Colores

Modo claro obligatorio: `<html data-theme="light">`. No hay modo oscuro en la demo.

Tokens v3 (`tokens.css`):

| Token | Valor | Uso |
| --- | --- | --- |
| `--eloisa-bg-canvas` | `#F7FAFA` | Lienzo de la app |
| `--eloisa-border-subtle` | `#E3ECEC` | Bordes de 1px y divisores |
| `--eloisa-text-primary` | `#0F1B1C` | Texto principal (17,6:1 sobre blanco) |
| `--eloisa-action` | `#116469` | Acción, links, foco, texto interactivo (6,9:1 sobre blanco) |
| `--eloisa-status-risk` | `#92400E` sobre `#FEF3C7` | Texto de riesgo (6,4:1) |
| acento de riesgo | `#B45309` sobre `#FEF3C7` | Íconos, puntos y texto de 13px en peso 500 o más (4,5:1, justo en AA) |

- **Lienzo** `#F7FAFA`, como papel quirúrgico, con una neblina radial aqua muy suave arriba a la derecha (`--eloisa-canvas-haze`). Ningún otro gradiente decorativo.
- **Superficie** `#FFFFFF` para el escenario de Eloísa, la grilla, los paneles y las bandejas. La tira de pabellones va sobre el tono del lienzo para que el escenario sea el plano protagonista.
- **Vidrio** `rgba(255,255,255,0.78)` con `blur(14px)` para las barras sticky. La barra superior usa `0.82`. Las capas flotantes (isla de decisiones, `dialog`, `menu`, `popover`) suben a `0.84`. El vidrio solo va donde hay contenido que pasa por detrás; no es decoración.
- **Tinte de marca** `#E6F6F7` para la selección, el ítem activo y la evidencia de Eloísa.
- **Bordes** `#E3ECEC` de 1px. Regla de oro: bordes finos, nada de sombras pesadas. La única sombra es `--eloisa-shadow-float`, y solo en capas que flotan sobre el contenido.
- **Acción** `#116469` (teal profundo) para el botón primario, los links, el foco y el texto interactivo. Texto sobre teal: `#F7FAFA` (6,6:1).
- **Riesgo**: el texto va en `#92400E` sobre `#FEF3C7`. `#B45309` es el acento: íconos de la isla, borde y etiqueta corta de un boarding pass en riesgo. No usarlo en texto de cuerpo de 15px regular.
- **Aqua** `#85CED1` es firma de marca. Se usa en el orbe, las ondas de voz, los bordes vivos, el shimmer y como fondo suave. **Nunca como color de texto sobre blanco** (1,79:1, no cumple).

### Estados

Cada estado se muestra con palabra e ícono, nunca solo con color.

| Estado | Texto / borde | Fondo | Clase actual |
| --- | --- | --- | --- |
| Confirmada | `#116469` | `#E6F6F7` | `.chip--ok` |
| Llamando / En llamada | `#116469` + pulso `#85CED1` | blanco con borde teal | `.chip--info` + `.chip__pulse` |
| Pendiente | `#475569` | `#EEF2F5` | `.chip` |
| En riesgo / alerta | `#92400E` (acento `#B45309`) | `#FEF3C7` | `.chip--warn` |
| Suspendida / caída | `#C93B3B` | `#FDF2F2` | `.chip--bad` |
| Sondeando reemplazo | `#3B5CCC` | `#EEF1FB` | `.chip--polling` |

Confirmada y Llamando comparten el teal; se distinguen porque Llamando no tiene relleno, lleva borde y pulso.

## Tipografía

Dos familias locales, cargadas desde `/brand/fonts/` con `@font-face` en `tokens.css` y precargadas en `index.html`. No se usan Geist ni fuentes remotas.

- **Outfit** para toda la interfaz y los títulos.
- **IBM Plex Mono** para telemetría: horas, duraciones, intentos, contadores, valores de KPI, números de fila, referencia de celda y atajos de teclado.

Escala (máximo cuatro pasos bajo el título, porque es un tablero denso):

| Token | Tamaño | Uso |
| --- | --- | --- |
| `--eloisa-text-title` | 24px / 600 | `h1` de página |
| `--eloisa-text-heading` | 17px / 600 | `h2`, títulos de panel y de decisión |
| `--eloisa-text-body` | 15px | cuerpo, celdas, controles, `h3` (se distingue por peso) |
| `--eloisa-text-sm` | 13px | etiquetas, metadatos, encabezados de columna |
| `--eloisa-text-data` | 12px mono | solo metadata tabular compacta (hora en bandeja, número de fila) |
| `--eloisa-text-kpi` | 28px mono | valor de KPI |

Reglas:

- Ningún control principal por debajo de 13px.
- Los encabezados de columna y las etiquetas van en **sentence case**, Outfit 13px peso 500, color secundario. No se usan etiquetas en mayúsculas con tracking.
- Los números alineados usan `font-variant-numeric: tabular-nums`.

## Layout y espaciado

- Base de 4px: `4, 8, 12, 16, 24, 32, 48, 64`.
- `.app` es una columna: `MinimalHeader` (56px) arriba y `.main` (`flex: 1; min-height: 0`) abajo. **No hay barra lateral.** La página nunca hace scroll: cada plano desplaza su propio contenido.
- En el tablero, `.main` contiene `AutopilotView` (ver [Arquitectura v3](#arquitectura-v3)).
- Tabla completa, Preparados y Jornada llevan arriba una barra discreta con `← Volver al escenario en vivo`. La tabla completa conserva el `.workspace` de v2; Preparados y Jornada usan `.page` (padding de 24px/32px, sin cajas anidadas).
- La grilla mide filas de 44px y encabezado de 40px. Estos valores están fijos en `Grid.tsx` (`ROW_H`, `HEAD_H`) y en `--row-h` / `--head-h`; si cambia uno, cambia el otro.
- Se agrupa con espacio en blanco, divisores de 1px o tinte de superficie. **Nunca tarjetas dentro de tarjetas.**

## Forma

Radios: 4px para teclas y marcas pequeñas, 6px dentro de los controles segmentados, 8px en botones y campos, 12px en paneles, grilla, bandejas y capas flotantes. Píldora solo en chips de estado, filtros e insignias numéricas.

## Arquitectura v3

Piloto automático visible: Eloísa trabaja en primer plano y coordinación solo interviene donde hay una decisión.

| Pieza | Archivo | Qué hace |
| --- | --- | --- |
| `MinimalHeader` | `components/header/MinimalHeader.tsx` | Única barra superior (56px, vidrio `0.82`). Logo, selector de fecha, **Probar con jurado** y menú **Herramientas** (Tabla editable y CSV, Pacientes preparados, Jornada e historial, Reglas de llamadas). Sin KPIs ni pestañas |
| `AutopilotView` | `views/AutopilotView.tsx` | Vista `tablero`. Sobre 960px, grilla `minmax(0,3fr) minmax(0,2fr)` (60/40) que ocupa todo el alto bajo la barra. Hasta 960px, una columna: escenario arriba, pabellones abajo, un solo scroll y sin scroll horizontal |
| `EloisaStage` | `components/stage/EloisaStage.tsx` | Plano izquierdo, blanco: hora, pabellón y paciente; orbe y acción en curso; cápsulas del guion; cinta de acciones autónomas; **Llamar ahora** e **Iniciar ronda autónoma** |
| `PabellonesStrip` | `components/pabellones/PabellonesStrip.tsx` | Plano derecho, tono lienzo: un boarding pass por cupo en orden de hora. Pie con **Nueva cirugía** (diálogo rápido) e **Importar CSV** |
| `DecisionIsland` | `components/island/DecisionIsland.tsx` | Barra flotante abajo al centro (máx. 760px, borde teal) con la decisión humana más importante: aprobar y citar, mantener, suspender, revisar. Sin decisiones, no existe |
| `JuryCallPopover` | `components/jury/JuryCallPopover.tsx` | Popover del botón **Probar con jurado** (hoja inferior bajo 560px). Deja a la persona del jurado en el cupo de las 09:30 y la llama |

Reglas del escenario:

- **Foco.** El escenario muestra la fila activa; si es de otro día, la primera del día visible. La tarjeta resaltada en la tira es siempre la misma fila.
- **Auto-foco.** Cuando empieza una llamada que pidió la persona (jurado, **Llamar ahora**, ronda, **Aprobar y citar**), el escenario pasa a ella, y cambia la fecha si hace falta. Una llamada automática (siguiente de la ronda, reintento, sondeo) solo entra si el escenario está libre y es del día visible. Ocupado significa: llamada en vivo, resultado de hace menos de 4 s, una alerta o reemplazo esperando decisión, o una tarjeta elegida a mano hace menos de 6 s. Al terminar la llamada en escena, tras 4 s pasa a la llamada en vivo más antigua del día, salvo que la persona haya tocado algo o quede una decisión pendiente.
- **Lugar de la isla.** Los dos planos reservan 96px abajo en escritorio, y la vista móvil 152px al final, para que la isla nunca tape el último boarding pass, el pie de la tira ni la última línea de la cinta.
- **Desde otra vista.** Llamar al jurado desde cualquier herramienta vuelve al escenario con su cupo en foco.

### Capas CSS

`tailwind.css` declara `@layer theme, base, components, utilities` y lo importa `tokens.css` (no se vuelve a importar en `main.tsx`). Los resets de elementos de `base.css` (`*`, `html`, `body`, `#root`, `h1`–`p`, `button`, `input`, `select`, `textarea`, `a`) viven en `@layer base`, así que una utilidad de Tailwind siempre gana a un reset y ya no hace falta el `!` para tamaño o color de texto en botones. Las clases legacy (`.btn`, `.chip`, `.stage`…) no tienen capa y siguen ganando a todo lo que está en capas. Para pisar una clase legacy desde Tailwind hace falta `!` (ejemplo: `AutopilotView` usa `max-[961px]:[&>.stage]:h-auto!`).

## Catálogo de clases

### Tabla completa (v2, herramienta secundaria)

Estructura (`components.css` y `views.css`):

| Clase | Qué es | Notas |
| --- | --- | --- |
| `.topbar*`, `.seg__badge` | Barra superior de v2 (`app/TopBar.tsx`) | **Retirada en v3**: la reemplaza `MinimalHeader`. Las clases siguen en el CSS hasta limpiarlo |
| `.workspace` | Grid `minmax(0,1fr) 440px` (380px bajo 1160px) | Poner `data-movil={movilVista}` (`tabla` o `panel`) |
| `.workspace__switch` | Selector `Tabla | Eloísa`, visible solo bajo 860px | Debe ser el **primer hijo** de `.workspace`. Dentro va un `.seg` |
| `.workspace__table` | Columna de la tabla: padding `14px 20px 16px`, gap 10px | Contiene `.workspace__bar` y `.sheet-wrap` |
| `.workspace__bar` | Fila de herramientas: fecha, `.metric-bar`, acciones | Se envuelve si falta ancho |
| `.workspace__panel` / `.eloisa-panel` | Consola de Eloísa: columna blanca con borde izquierdo | Contiene `.panel-tabs` + `.panel-scroll` |

Consola de Eloísa (`components.css`):

| Clase | Qué es | Notas |
| --- | --- | --- |
| `.metric-bar` | Barra de métricas en línea, vidrio, 2px de padding, scroll horizontal oculto | Reemplaza al `.kpi-strip` en el tablero |
| `.metric-pill` | Botón de 32px, 13px. `aria-pressed="true"` o `data-active="true"` lo activa | Tinte `#E6F6F7`, texto y borde teal suave |
| `.metric-pill__n` | Número en IBM Plex Mono tabular | |
| `.metric-pill__dot` + `--ok` / `--info` / `--warn` / `--bad` | Punto de 8px de estado (en el `.metric-pill`) | Siempre con la palabra al lado |
| `.metric-bar__sep` | Divisor vertical de 1px entre grupos | |
| `.panel-tabs` | Cabecera sticky de 48px | `role="tablist"` |
| `.panel-tabs__tab` | Pestaña; `aria-selected="true"` pinta subrayado teal de 2px | Puede llevar un `.badge` |
| `.panel-scroll` | Cuerpo desplazable: padding `16px 20px 20px`, gap 16px | `role="tabpanel"` |
| `.panel-subject`, `__name`, `__meta` | Encabezado del paciente activo, sin caja | Nombre 17px/600, meta 13px atenuado |
| `.pipeline` | `<ol>` de 5 pasos en grilla | |
| `.pipeline__step[data-state]` | `idle`, `active` (pulso aqua), `done`, `warn`, `bad` | El conector de 1px toma el color de `done` |
| `.pipeline__node` | Círculo de 22px con ícono de 12px | |
| `.pipeline__label` | 12px, una línea con elipsis | |
| `.voice-bars[data-active]` | 5 `<i>` de 3px que se mueven en `scaleY` solo con `data-active="true"` | Quietas con movimiento reducido. Poner `aria-hidden` y texto visible al lado |
| `.capture-grid` | Grilla 2 columnas, gap 8px (1 columna bajo 420px) | |
| `.capture-item[data-state]` | Campo capturado: `ok` (tinte teal), `warn` (ámbar), `pending` (valor atenuado) | Radio 8px, padding `8px 10px` |
| `.capture-item__label` | 12px atenuado + ícono de 14px | |
| `.capture-item__value` | 13px / 500 | |
| `.capture-item--wide` | Ocupa las 2 columnas | Para textos largos |
| `.decision-box` | Ahora con padding `14px 16px`. Dentro no hay bordes dobles | |
| `.eloisa-evidence` | Ahora con padding `14px 16px`; burbujas de Eloísa blancas con borde | |

Ejemplo del tablero:

```html
<div class="workspace" data-movil="tabla">
  <div class="workspace__switch">
    <div class="seg" role="group" aria-label="Ver">
      <button aria-pressed="true">Tabla</button>
      <button aria-pressed="false">Eloísa</button>
    </div>
  </div>
  <section class="workspace__table" aria-label="Tabla quirúrgica">
    <div class="workspace__bar">
      <!-- .datenav -->
      <div class="metric-bar" role="group" aria-label="Filtrar por estado">
        <button class="metric-pill" aria-pressed="true">Todas <span class="metric-pill__n">38</span></button>
        <button class="metric-pill metric-pill--warn" aria-pressed="false">
          <span class="metric-pill__dot"></span>Alertas <span class="metric-pill__n">3</span>
        </button>
      </div>
    </div>
    <!-- <Grid onActiveRowChange={(f) => seleccionarFila(f?.id ?? null)} /> -->
  </section>
  <aside class="eloisa-panel" aria-label="Consola de Eloísa">
    <div class="panel-tabs" role="tablist">
      <button class="panel-tabs__tab" role="tab" aria-selected="true">En vivo</button>
      <button class="panel-tabs__tab" role="tab" aria-selected="false">Decisiones <span class="badge badge--aqua">2</span></button>
      <button class="panel-tabs__tab" role="tab" aria-selected="false">Reemplazos</button>
    </div>
    <div class="panel-scroll" role="tabpanel">
      <ol class="pipeline" aria-label="Avance de la llamada">
        <li class="pipeline__step" data-state="done"><span class="pipeline__node">…</span><span class="pipeline__label">Marcar</span></li>
        <li class="pipeline__step" data-state="active">…</li>
      </ol>
      <div class="capture-grid">
        <div class="capture-item" data-state="ok">
          <span class="capture-item__label">…Asistencia</span>
          <span class="capture-item__value">Confirma</span>
        </div>
      </div>
      <section class="decision-box">…</section>
    </div>
  </aside>
</div>
```

### Primitivas v1

Todas viven en `src/styles/components.css`.

| Clase | Qué es | Uso |
| --- | --- | --- |
| `.glass-surface` | Fondo de vidrio + borde de 1px | Cualquier superficie flotante o sticky que necesite vidrio |
| `.glass-bar` | Barra sticky de vidrio, 56px mín., borde inferior | Barra superior de una vista, barra de filtros |
| `.kpi-strip` | Contenedor de KPIs en una sola superficie de vidrio | Fila de indicadores del día sobre la grilla |
| `.kpi` | Celda de KPI; puede ser `<div>` o `<button>` | Un indicador. Si es botón, filtra la grilla |
| `.kpi[data-active="true"]` | KPI seleccionado: tinte + línea teal inferior de 2px | El filtro activo |
| `.kpi__label` | Etiqueta, Outfit 13px | "Por confirmar", "En riesgo" |
| `.kpi__value` | Valor, IBM Plex Mono 28px | `12`, `3/18` |
| `.kpi__sub` | Detalle opcional, 13px atenuado | "2 sin respuesta" |
| `.eloisa-presence-dot` | Punto de 8px, gris en reposo | Junto al texto de estado del agente |
| `.eloisa-presence-dot[data-active="true"]` | Pulso aqua de 2400ms | **Solo durante una llamada activa**, siempre con texto visible ("Eloísa en llamada"). No se aplica al logo |
| `.decision-box` | Borde `1px solid #116469`, fondo blanco | Bloque "Decisión de coordinación" |
| `.decision-box__head` | Fila de título y metadatos | |
| `.decision-box__title` | Título 17px / 600 | "Decisión de coordinación" |
| `.decision-box__actions` | Fila de botones | Un `.btn--primary` como máximo |
| `.eloisa-evidence` | Superficie `#E6F6F7` sin borde | Lo que Eloísa hizo y escuchó: transcripción, resultado, línea de tiempo |
| `.timeline--mono` | Modificador de `.timeline`: columna de hora de 56px, texto en IBM Plex Mono 13px, sin conector vertical | Registro compacto de intentos dentro de `.eloisa-evidence` |

Ejemplo:

```html
<div class="kpi-strip" role="group" aria-label="Resumen del día">
  <button class="kpi" data-active="true" aria-pressed="true">
    <span class="kpi__label">Por confirmar</span>
    <span class="kpi__value">12</span>
    <span class="kpi__sub">de 38 cirugías</span>
  </button>
  <div class="kpi">
    <span class="kpi__label"><span class="eloisa-presence-dot" data-active="true"></span>Eloísa en llamada</span>
    <span class="kpi__value">00:42</span>
  </div>
</div>

<section class="eloisa-evidence" aria-label="Lo que hizo Eloísa">
  <h3>Llamada a la paciente</h3>
  <ol class="timeline timeline--mono">…</ol>
</section>

<section class="decision-box" aria-label="Decisión de coordinación">
  <div class="decision-box__head">
    <h2 class="decision-box__title">Decisión de coordinación</h2>
  </div>
  <div class="decision-box__actions">
    <button class="btn btn--primary">Aprobar reemplazo</button>
    <button class="btn">Dejar en revisión</button>
  </div>
</section>
```

### Clases existentes (se conservan)

Todas las clases que usan hoy los `.tsx` siguen funcionando, ya con la piel nueva:

- **Estructura:** `.app`, `.main`, `.page`, `.page--fill`, `.page-head*`, `.toolbar*`. (Retiradas en v2: `.sidebar*`, `.brand*`, `.nav*`, `.demo-note`.)
- **Controles:** `.btn` (`--primary`, `--danger`, `--quiet`, `--sm`, `--icon`, `--block`), `.btn-group`, `.seg` (`--sm`), `.datenav*`, `.filter*`, `.field*`, `.input`, `.textarea`, `.select`, `.search`, `.check`, `.switch`, `.link-btn`.
- **Estado:** `.chip` (`--ok`, `--info`, `--warn`, `--bad`, `--severe`, `--polling`, `--outline`), `.chip__pulse`, `.badge` (`--alert`, `--aqua`), `.status-pill`, `.ev-tag--*`, `.banner` (`--warn`, `--bad`), `.toast*`.
- **Capas:** `.scrim`, `.drawer*`, `.dialog*`, `.menu*`, `.popover`.
- **Contenido:** `.panel*`, `.empty*`, `.dl`, `.section-title`, `.avatar`, `.quote`, `.transcript`, `.bubble*`, `.typing`, `.timeline*`, `.stat*`.
- **Grilla (`Grid.tsx`):** `.sheet-wrap`, `.fbar*`, `.sheet`, `.sheet__inner`, `.srow` (`--head`, `--data`, `--ghost`, `--group`, `--muted`, `--dim`), `.scell` (`--rh`, `--head`, `--right`, `--center`, `--mono`, `--ro`, `--placeholder`, `--error`, `--aviso`), `.scell__text`, `.scell__lock`, `.resizer`, `.rh__flag*`, `.sel-range`, `.sel-active`, `.sel-copy`, `.sel-fill`, `.fill-handle`, `.cell-editor*`, `.statusbar*`, `.ghost-hint`, `.cell-vencida`.
- **Vistas:** `.cell-name`, `.cell-open`, `.cell-call*`, `.cell-status*`, `.grid-empty`, `.live*`, `.inline-ok`, `.inline-bad`, `.disclosure*`, `.script`, `.events*`, `.form-grid`, `.toggle-row`, `.toggle-inline`, `.mini-table*`, `.dropzone*`, `.import-*`, `.preview*`, `.inbox*`, `.list-title`, `.detail__*`, `.case*`, `.stepper*`, `.original`, `.citacion*`, `.cadena`, `.cands`, `.cand*`, `.approve*`, `.sup-list*`, `.stats`, `.cierre*`, `.outcome*`, `.checklist`, `.reagendar`.

Equivalencias: `.decision` y `.approve` ya tienen la piel de `.decision-box`; `.citacion` y `.live` la de `.eloisa-evidence`. Al migrar una vista, conviene pasar a las clases nuevas.

**Clases que se van a retirar:** `.eyebrow` ya no se ve como un kicker (ahora es una etiqueta en sentence case), pero no debe ir sobre títulos. En código nuevo, empezar la sección directamente con el `h2`.

### Variables heredadas

Los `.tsx` todavía leen variables antiguas en estilos inline (`--aqua-500`, `--aqua-700`, `--ok-dot`, `--warn-dot`, `--bad-dot`, `--bad-ink`, `--ink-2`, `--faint`, `--s-*`, `--t-small`, `--t-label`). En `tokens.css` son alias de los tokens `--eloisa-*`. El código nuevo usa `--eloisa-*` directamente.

## Componentes

### Botones

- **Primario:** fondo `#116469`, texto `#F7FAFA`, hover `#0D5256`. Uno por sección.
- **Secundario:** fondo blanco, borde de 1px `#C5D5D7`.
- **Quiet:** sin borde, para acciones de barra.
- Al presionar baja 1px. No se eleva en hover.
- Para elegir entre modos o filtros se usa `.seg` o `.filter`, no una fila de botones sueltos.

### Grilla

Fondo blanco. Encabezado con borde inferior de 1px `#E3ECEC`. Filas de 44px con divisores horizontales, sin líneas verticales en los datos (las columnas se ven por el divisor del redimensionador en el encabezado). Hover en `#F7FAFA`. La celda activa y el rango seleccionado usan `#E6F6F7` con borde `#116469`. Las marcas de validación siguen la metáfora de Excel: un triángulo en la esquina, rojo para error y ámbar para aviso.

### Capas flotantes

`drawer`, `dialog`, `menu`, `popover` y la lista de opciones del editor de celda usan vidrio claro (`0.84` + `blur(14px)`), un borde de 1px y la sombra de flotación. El scrim es `rgba(14,26,28,0.18)`, apenas un velo.

## Modern Web Guidance

### View Transitions

`.main` declara `view-transition-name: main-content`. `base.css` define la animación de `::view-transition-old/new(main-content)`: 180ms de `opacity` y `translateY` (de 6px a 0 al entrar, de 0 a -4px al salir) con `cubic-bezier(0.22, 1, 0.36, 1)`. La barra superior tiene su propio nombre (`topbar`) sin animación, para que quede quieta.

`app/nav.tsx` ya envuelve el cambio de vista en `document.startViewTransition` + `flushSync`, y lo omite con `prefers-reduced-motion: reduce`. Las vistas solo llaman `ir('tablero' | 'tabla_completa' | 'preparados' | 'jornada', opts)`. Cambiar de fila activa no usa View Transitions.

Rutas: `#/tablero` (escenario en vivo, también la ruta por defecto), `#/tabla` (tabla completa), `#/preparados`, `#/jornada`. Las antiguas siguen funcionando: `#/alertas` y `#/reemplazos` → tablero, `#/cierre` y `#/historial` → jornada.

### Scroll-Driven Animations

Dentro de `@supports (animation-timeline: scroll())`, los encabezados sticky (`.srow--head` de la grilla y `.inbox__tabs`) muestran una sombra fina solo cuando el contenedor tiene scroll (`animation-range: 0 24px`). Donde no hay soporte, queda el borde de 1px.

### Transiciones

- Siempre con propiedades explícitas (`background-color`, `border-color`, `color`, `opacity`, `transform`). **Nunca `transition: all`.**
- Duraciones: 140ms en hover, 180ms en paneles y diálogos, 240ms en el drawer.
- Sin loops de adorno. Los únicos loops permitidos, y solo mientras hay una llamada activa: el pulso de presencia, el pulso del paso activo de `.pipeline` y las `.voice-bars`. (Más el borde de hormigas de la selección copiada, que replica a Excel.)

### Movimiento reducido

`@media (prefers-reduced-motion: reduce)` reduce animaciones y transiciones a 1ms, desactiva el pulso de presencia, el pulso del paso activo, las barras de voz (quedan quietas a media altura), la sombra ligada al scroll y las View Transitions.

## Qué evitar

- Etiquetas o kickers sobre los títulos, chips decorativos, numeración decorativa, indicadores "LIVE" falsos.
- Párrafos que explican la pantalla (`page-head__meta` largos). Si hace falta contexto, va en un `title` o en el estado vacío.
- Barras laterales, drawers para el detalle de una fila (el detalle vive en el escenario de Eloísa) y una pantalla por cada bandeja.
- KPIs o tablas densas en el tablero en vivo: viven en Herramientas › Tabla editable y CSV.
- Tarjetas dentro de tarjetas, sombras grandes, gradientes que no sean la neblina del lienzo.
- Aqua como texto sobre blanco.
- Guiones largos en los textos de la interfaz.
- Un tercer tipo de letra o mayúsculas con tracking en etiquetas.
