# Alba Salud en el navegador

La portada presenta el problema de los cupos quirúrgicos perdidos. Cada paso del ejemplo de Carolina y Marta es ficticio. El simulador y la conexión con la API solo se cargan al abrir una ruta del tablero.

## Ejecutar localmente

Usa Node 22.12 o posterior y ejecuta estos comandos desde `frontend/`.

```bash
npm ci
npm run dev
```

La [portada](http://127.0.0.1:5173/) da acceso a las cuatro vistas, sin login.

| Vista | Ruta | Funciones |
|---|---|---|
| Portada | `/` | Caso interactivo en `#ejemplo`, preguntas frecuentes y entrada al tablero. |
| Tablero | `#/tablero` | Agenda por fecha, búsquedas, filtros, nueva cirugía, CSV, llamadas, transcripción, alertas y aprobación de reemplazos. |
| Tabla | `#/tabla` | Edición por celda, pegado de filas, revisión, rondas y consola de Eloísa. |
| Preparados | `#/preparados` | Pacientes candidatos, filtro por especialidad, vigencia e importación. |
| Jornada | `#/jornada` | Resultados, tareas pendientes, cierre, historial y exportación CSV. |

Elige un día de la semana en el tablero. Los puntos indican los días con cirugías. En móvil, toca un paciente para abrir su ficha. En Tabla, alterna entre **Planilla** y **Eloísa**. **Herramientas** reúne las opciones de edición en pantallas estrechas. En escritorio, **Ampliar tabla** oculta la ficha. Preparados permite filtrar por reserva, asignación y vencimiento. En Jornada, **Solo pendientes** muestra las cirugías sin resultado.

**Preparar demo** carga el caso de prueba. **Llamar ahora** inicia la llamada. El menú del estado de conexión permite reconectar o reiniciar la demo con confirmación. **Configuración** reúne los participantes, la velocidad de voz cuando el proveedor está disponible y las reglas de llamadas.

## Comprobaciones

```bash
npm run build
npx playwright install chromium --only-shell
npm run test:e2e
```

El build comprueba los tipos y genera `dist/`. Las pruebas abren la versión compilada en un puerto local y bloquean toda solicitud a la API. Cubren la portada, la navegación, la validación de una cirugía y la transcripción simulada, la semana y los filtros de cierre en 1440 × 900 y 390 × 844.

## Datos y llamadas: backend o simulador

Al iniciar, el tablero consulta `GET /api/v1/health` con un plazo corto y elige uno de dos modos:

- **Con backend.** Muestra lo que responde la API y lo refresca cada 3 segundos, o cada 1,2 segundos durante una llamada. Cada cambio se envía con `Idempotency-Key` y la versión esperada del registro. Las llamadas las hace el backend con Twilio y ElevenLabs, y la extracción la hace el modelo en el backend; el navegador solo consulta y decide.
- **Sin backend.** Funciona con un simulador en el navegador y guarda el estado en `localStorage`. El resultado de cada llamada simulada depende del último dígito del teléfono de prueba; la tabla completa está en **Configuración**.

Los datos de la demo local se guardan aparte mientras el backend está conectado y vuelven intactos si se desconecta.

Los nombres y las fechas son sintéticos, y los teléfonos son números de prueba autorizados por el equipo: nunca datos de pacientes. Ninguna clave ni secreto vive en el frontend.

## Integración con el backend

| Archivo | Rol |
|---|---|
| `src/data/api.ts` | Cliente HTTP tipado según `backend/openapi.yaml`. |
| `src/data/apiMapper.ts` | Traduce entre el contrato del backend y el modelo del tablero. |
| `src/data/backendBridge.ts` | Detecta el backend, alterna entre modo API y simulador, y refresca el estado. |

## Diseño

La [guía](DESIGN.md) conserva el logo, los colores y las fuentes locales de Alba Salud. `src/styles/tokens.css` define los colores y la tipografía. `landing.css`, `desk.css` y `studio.css` contienen los estilos de la portada y las vistas de trabajo. `VoiceLine.tsx` dibuja el indicador de actividad SVG, sin WebGL.

El material de marca proviene de la rama `identidad-alba-salud-completa` del proyecto. El [panorama](public/santiago.webp) se generó con GPT Image y se convirtió a WebP. Su [descripción original](public/santiago.webp.json) está junto al archivo. Las capturas vigentes son [portada](referencias/portada-2d.png) y [agenda](referencias/agenda-2d.png).

## Movimiento e interacción

La portada toma como referencia las secciones narrativas de [Scrolltide](https://www.scrolltide.co/sections). La implementación propia utiliza GSAP, ScrollTrigger y `@gsap/react`. El módulo `src/motion.ts` gestiona el ciclo de vida de las animaciones y respeta la preferencia de movimiento reducido. Los botones responden al presionarlos y las transiciones de navegación son breves.

Durante el diseño se usaron [Emil Kowalski Skills](https://github.com/emilkowalski/skills) y [GSAP Skills](https://github.com/greensock/gsap-skills). Se pueden instalar desde la raíz para trabajar con Codex.

```bash
npx skills@latest add emilkowalski/skills --agent codex
npx skills@latest add greensock/gsap-skills --agent codex
```
