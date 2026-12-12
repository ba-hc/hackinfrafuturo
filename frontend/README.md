# Frontend: tablero de coordinación quirúrgica

Tablero en el navegador para la persona de coordinación. La pantalla principal es un escenario en vivo: muestra a Eloísa llamando, la conversación mientras ocurre, los cupos del día y las decisiones que esperan a coordinación. La tabla quirúrgica editable, los pacientes preparados y la jornada quedan como herramientas del menú.

Vite + React + TypeScript, con Tailwind y un orbe 3D en react-three-fiber. Sin login y solo local (`127.0.0.1`).

## Ejecutar

Requiere Node 20.19 o 22.12 en adelante.

```bash
npm install
npm run dev        # http://127.0.0.1:5173
npm run typecheck  # revisión de tipos
npm run build      # compila a dist/
```

El tablero busca el backend en `http://127.0.0.1:8000`. Se cambia con `VITE_API_URL`, que solo acepta `localhost` o `127.0.0.1`.

## Vistas

| Vista | Ruta | Para qué sirve |
|---|---|---|
| En vivo | `#/tablero` | Escenario de Eloísa: llamada en curso, conversación línea a línea, datos extraídos, cupos del día por pabellón y decisiones pendientes (reemplazos listos para aprobar y alertas abiertas). |
| Tabla editable y CSV | `#/tabla` | Crear o importar la tabla quirúrgica y editarla como planilla de Excel: se escribe sobre la celda, se avanza con las flechas o `Tab` y se pegan filas copiadas. |
| Pacientes preparados | `#/preparados` | Lista de candidatos para un cupo liberado, también editable como planilla. |
| Jornada e historial | `#/jornada` | Cierre de la jornada e historial de llamadas, cambios y decisiones en una sola vista. |

Desde el encabezado también se abre:

- **Iniciar demo.** Prepara y lanza la llamada de demostración. Es real si el backend está conectado y simulada si no.
- **Configuración.** Editor del cupo y del candidato de la demo, paleta e intensidad del orbe 3D, velocidad de la voz de Eloísa y reglas de llamadas (tiempo entre intentos, máximo de intentos, hora de corte y plazo de citación).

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

## Estructura

```
src/
  app/          navegación por hash, panel de Eloísa y diálogo de configuración
  components/   escenario de Eloísa, pabellones, decisiones, llamada de demo, encabezado y grilla tipo Excel
  data/         tipos, validación, CSV, guion, estado, simulador y conexión con el backend
  styles/       tokens, Tailwind, componentes, grilla y vistas
  views/        escenario en vivo, tabla, preparados y jornada
```

### Portada de Alba Salud

La raíz abre la presentación de Eloísa. En `/#ejemplo` se pueden alternar tres conversaciones ficticias sin iniciar el simulador. El acceso directo al tablero es `/#/tablero`. La portada combina Newsreader para titulares y Outfit para la navegación. El tablero conserva la escala operativa de DESIGN.md.
