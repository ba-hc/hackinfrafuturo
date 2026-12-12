# Alba Salud · Coordinación quirúrgica

Agente de voz que confirma la tabla quirúrgica por teléfono, detecta incidencias a tiempo y ayuda a recuperar un cupo cuando una cirugía se cae. Una persona de coordinación decide siempre: el agente pregunta, registra y deriva; no suspende ni asigna por su cuenta.

> No buscamos solamente rellenar pabellones vacíos; buscamos evitar que queden vacíos en primer lugar.

**Estado:** demo local de hackatón (track Industrias Olvidadas), con backend y frontend implementados. La demo modela un hospital público chileno con datos quirúrgicos sintéticos y números de prueba autorizados.

## Alba Salud en imágenes

![Portada de Alba Salud con acceso a la demo](docs/capturas/alba-1440.png)

En el tablero, elige una cirugía para ver la etapa de la llamada, las respuestas y el registro de actividad.

![Tablero de coordinación con la agenda de pabellones y el estado de Eloísa](docs/capturas/tablero-1440.png)

<details>
<summary>Ver un ejemplo de alerta y las pantallas móviles</summary>

![Una consulta sobre medicamentos queda pendiente de revisión por el equipo](docs/capturas/ejemplo.png)

<p>
  <img src="docs/capturas/alba-390.png" alt="Portada móvil de Alba Salud" width="310">
  <img src="docs/capturas/tablero-390.png" alt="Ficha de cirugía y controles de llamada en móvil" width="310">
</p>

</details>

Las capturas usan pacientes ficticios. La fotografía de portada se generó con IA.

## Qué muestra la demo

1. **Preparar la jornada.** Crear una tabla quirúrgica en el tablero o importarla por CSV junto con la lista de pacientes preparados.
2. **Avisar y confirmar.** Llamar por teléfono, comprobar dos datos ficticios de identidad y registrar asistencia, ayuno, medicamentos y exámenes.
3. **Reintentar y derivar.** Reintentar si no contesta o está ocupado; enviar alertas a una bandeja para revisión humana.
4. **Detectar el cupo en riesgo.** Postergación, suspensión decidida por coordinación o falta de confirmación al corte.
5. **Buscar y sondear.** Filtrar candidatos compatibles, mostrar descartes y consultar disponibilidad por teléfono.
6. **Aprobar y citar.** Coordinación aprueba el reemplazo y sus suplentes; el agente cita y avanza al suplente si vence el plazo.
7. **Cerrar la jornada.** Tabla diaria actualizada e historial de intentos, alertas, decisiones y cupos reasignados.

## Estructura

Monorepo simple, sin herramientas de monorepo, Docker ni infraestructura cloud:

| Carpeta | Contenido | Responsable |
|---|---|---|
| `frontend/` | Tablero en el navegador. Consume la API del backend. | Benja |
| `backend/` | API en `127.0.0.1`, SQLite, reglas, reintentos e integraciones. | Jorge |

`frontend/` usa Vite, React y TypeScript. `backend/` usa FastAPI y SQLite, con dependencias gestionadas por `uv`.

## Ejecutar

Requiere Python 3.12 o superior con [uv](https://docs.astral.sh/uv/) y Node 20.19 o 22.12 en adelante.

**Backend** (API en `http://127.0.0.1:8000`):

```bash
cd backend
uv sync
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000
```

**Frontend** (tablero en `http://127.0.0.1:5173`), en otra terminal:

```bash
cd frontend
npm install
npm run dev
```

El frontend busca la API en `http://127.0.0.1:8000`. Se cambia con `VITE_API_URL`, que solo acepta `localhost` o `127.0.0.1`. Las llamadas reales necesitan las [variables de entorno del backend](#variables-de-entorno-del-backend) en `backend/.env`, que no se versiona.

**Pruebas, lint y contrato del backend:**

```bash
cd backend
uv run pytest -v && uv run ruff check app tests && uv run openapi-spec-validator openapi.yaml
```

## Arquitectura en breve

| Pieza | Rol |
|---|---|
| Frontend | Tablas, preparados, llamadas, alertas, aprobaciones e historial. Sin login. |
| Backend | Valida CSV, aplica reglas de elegibilidad y asignación, programa reintentos y consulta a los proveedores. |
| SQLite | Un archivo local con todo el estado de la demo. |
| ElevenLabs + Twilio | Agente de voz y llamadas salientes. |
| DeepSeek V4.1 Flash 1017 vía Mistral | Conversación y resultado estructurado de cada transcripción. |

Sin servidor público, túnel, base administrada ni colas externas.

### Variables de entorno del backend

| Variable | Uso |
|---|---|
| `ELEVENLABS_API_KEY` | Iniciar y consultar llamadas del agente. |
| `ELEVENLABS_AGENT_ID`, `ELEVENLABS_PHONE_NUMBER_ID` | Agente y número emisor asociado. |
| `MISTRAL_API_KEY` | Clasificar la transcripción. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Consultar el estado de una llamada por su SID. |

Las claves viven solo en el entorno del backend: nunca en el frontend, en los CSV ni en el repositorio.

## Equipo

| Persona | Responsabilidad |
|---|---|
| Jorge | Backend e integraciones: API, SQLite, reglas, reintentos, Twilio, ElevenLabs y Mistral desde el backend. |
| Benja | Frontend y experiencia conversacional: UI/UX del tablero y configuración del agente en ElevenLabs (voz, personalidad y guiones). |
