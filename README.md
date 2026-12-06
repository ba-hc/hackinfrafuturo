# Coordinación quirúrgica

Agente de voz que confirma la tabla quirúrgica por teléfono, detecta incidencias a tiempo y ayuda a recuperar un cupo cuando una cirugía se cae. Una persona de coordinación decide siempre: el agente pregunta, registra y deriva; no suspende ni asigna por su cuenta.

> No buscamos solamente rellenar pabellones vacíos; buscamos evitar que queden vacíos en primer lugar.

**Estado:** demo local de hackatón (track Industrias Olvidadas). La especificación y la arquitectura están escritas; **la aplicación está por implementar**. La demo modela un hospital público chileno con datos quirúrgicos sintéticos y números de prueba autorizados.

## Qué muestra la demo

1. **Preparar la jornada.** Crear una tabla quirúrgica en el tablero o importarla por CSV junto con la lista de pacientes preparados.
2. **Avisar y confirmar.** Llamar por teléfono, comprobar dos datos ficticios de identidad y registrar asistencia, ayuno, medicamentos y exámenes.
3. **Reintentar y derivar.** Reintentar si no contesta o está ocupado; enviar alertas a una bandeja para revisión humana.
4. **Detectar el cupo en riesgo.** Postergación, suspensión decidida por coordinación o falta de confirmación al corte.
5. **Buscar y sondear.** Filtrar candidatos compatibles, mostrar descartes y consultar disponibilidad por teléfono.
6. **Aprobar y citar.** Coordinación aprueba el reemplazo y sus suplentes; el agente cita y avanza al suplente si vence el plazo.
7. **Cerrar la jornada.** Tabla diaria actualizada e historial de intentos, alertas, decisiones y cupos reasignados.

Detalle completo y criterios de aceptación en [docs/product.md](docs/product.md).

## Estructura

Monorepo simple, sin herramientas de monorepo, Docker ni infraestructura cloud:

| Carpeta | Contenido | Responsable |
|---|---|---|
| `frontend/` | Tablero en el navegador. Consume la API del backend. | Benja |
| `backend/` | API en `127.0.0.1`, SQLite, reglas, reintentos e integraciones. | Jorge |
| `docs/` | Producto, arquitectura y discovery. | Compartida |

`frontend/` y `backend/` aún no existen; cada responsable elige el framework de su aplicación.

## Arquitectura en breve

| Pieza | Rol |
|---|---|
| Frontend | Tablas, preparados, llamadas, alertas, aprobaciones e historial. Sin login. |
| Backend | Valida CSV, aplica reglas de elegibilidad y asignación, programa reintentos y consulta a los proveedores. |
| SQLite | Un archivo local con todo el estado de la demo. |
| ElevenLabs + Twilio | Agente de voz y llamadas salientes. |
| DeepSeek V4.1 Flash 1017 vía Mistral | Conversación y resultado estructurado de cada transcripción. |

Sin servidor público, túnel, base administrada ni colas externas. Diagrama: [docs/diagrams/system-architecture.svg](docs/diagrams/system-architecture.svg). Detalle en [docs/architecture.md](docs/architecture.md).

### Variables de entorno del backend

| Variable | Uso |
|---|---|
| `ELEVENLABS_API_KEY` | Iniciar y consultar llamadas del agente. |
| `ELEVENLABS_AGENT_ID`, `ELEVENLABS_PHONE_NUMBER_ID` | Agente y número emisor asociado. |
| `MISTRAL_API_KEY` | Clasificar la transcripción. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Consultar el estado de una llamada por su SID. |

Las claves viven solo en el entorno del backend: nunca en el frontend, en los CSV ni en el repositorio.

## Documentación

| Documento | Contenido |
|---|---|
| [docs/product.md](docs/product.md) | Especificación funcional de la demo y criterios de aceptación. **Fuente de verdad del alcance.** |
| [docs/architecture.md](docs/architecture.md) | Estructura, ownership, flujo de voz, datos, reintentos y prueba de punta a punta. |
| [docs/lean-canvas.md](docs/lean-canvas.md) | Tesis de negocio y segmento comercial. |
| [docs/discovery/domain.md](docs/discovery/domain.md) | Workflow quirúrgico actual, restricciones e hipótesis (H-xxx). |
| [docs/discovery/benchmark.md](docs/discovery/benchmark.md) | Competencia y posicionamiento. |
| [docs/problem-research.md](docs/problem-research.md) | Investigación inicial y escenarios de impacto. |
| [docs/discovery/evidencias.csv](docs/discovery/evidencias.csv), [experimentos.csv](docs/discovery/experimentos.csv) | Registro de evidencia (EV-xxx) y experimentos (EXP-xxx). |
| [docs/diagrams/](docs/diagrams/) | Arquitectura local y flujo de coordinación de la demo. |

## Equipo

| Persona | Responsabilidad |
|---|---|
| Jorge | Backend e integraciones: API, SQLite, reglas, reintentos, Twilio, ElevenLabs y Mistral desde el backend. |
| Benja | Frontend y experiencia conversacional: UI/UX del tablero y configuración del agente en ElevenLabs (voz, personalidad y guiones). |

Reparto completo en [docs/architecture.md §1](docs/architecture.md#1-monorepo-aplicaciones-y-ownership). Reglas de trabajo para personas y agentes de código en [AGENTS.md](AGENTS.md).
