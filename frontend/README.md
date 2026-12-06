# Frontend: tablero de coordinación quirúrgica

Tablero en el navegador para la persona de coordinación. La tabla quirúrgica funciona como una planilla de Excel: se escribe sobre la celda, se avanza con las flechas o `Tab` y se pegan filas copiadas desde Excel.

Vite + React + TypeScript. Sin login y solo local (`127.0.0.1`).

## Ejecutar

Requiere Node 20.19 o 22.12 en adelante.

```bash
npm install
npm run dev        # http://127.0.0.1:5173
npm run typecheck  # revisión de tipos
npm run build      # compila a dist/
```

## Vistas

| Vista | Para qué sirve |
|---|---|
| Tabla quirúrgica | Crear o importar la tabla del día o de la semana, editarla como planilla y lanzar las llamadas de confirmación. |
| Alertas | Bandeja de lo que el agente no puede resolver solo: cita textual, conversación y decisión de coordinación. |
| Cupos y reemplazos | Candidatos elegibles y descartados, sondeo de disponibilidad, aprobación con suplentes y citación con plazo. |
| Pacientes preparados | Lista de candidatos para un cupo liberado, también editable como planilla. |
| Historial | Cada llamada, cambio y decisión con hora y responsable. Se descarga en CSV. |
| Cierre de jornada | Resultado de cada cirugía, pendientes antes de cerrar y lista para reagendar. |

## Datos y llamadas: por ahora simulados

Mientras no exista la API del backend, el estado vive en el navegador (`localStorage`) y las llamadas se simulan siguiendo las reglas de [docs/product.md](../docs/product.md): intento registrado antes de marcar, reintentos, corte, alertas, sondeo, aprobación idempotente y citación con plazo.

El resultado de cada llamada simulada depende del último dígito del teléfono de prueba. La tabla completa está en **Reglas de llamadas** (menú lateral), donde también se pueden restablecer los datos de demostración.

Todos los nombres, fechas y teléfonos son sintéticos. Ninguna clave ni secreto vive en el frontend.

## Integración pendiente

El contrato de la API con el backend está por definir. La capa que habrá que reemplazar está en `src/data/` (`store.ts`, `actions.ts` y `sim.ts`); las vistas solo dependen de esas funciones.

## Estructura

```
src/
  app/          navegación, menú lateral, panel de detalle y reglas
  components/   grilla tipo Excel (Grid.tsx), estados y piezas de interfaz
  data/         tipos, validación, CSV, guion, estado local y simulador
  styles/       tokens (Aqua Splash como base), componentes, grilla y vistas
  views/        una vista por sección del tablero
```
