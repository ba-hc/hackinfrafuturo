# AGENTS.md

Guía para agentes de código y para el equipo. Contexto general en [README.md](README.md).

## Fuentes de verdad

- **Qué construir:** [docs/product.md](docs/product.md). El alcance está cerrado para la hackatón; si algo no está ahí, no se construye.
- **Cómo construirlo y quién:** [docs/architecture.md](docs/architecture.md), en especial [§1](docs/architecture.md#1-monorepo-aplicaciones-y-ownership).
- **Contexto, no requisitos:** `docs/discovery/`, `docs/problem-research.md`, `docs/lean-canvas.md`. Sus hipótesis (H-xxx) no están validadas.
- Ante contradicción entre documentos, manda `product.md` y se avisa al equipo.

## Estado y estructura

El backend (`backend/`) ya está implementado; `frontend/` está pendiente de creación. La estructura acordada es:

| Carpeta | Responsable | Ownership |
|---|---|---|
| `frontend/` | Benja | Exclusivo |
| `backend/` | Jorge | Exclusivo |
| `docs/` | Ambos | Compartido; los cambios se coordinan |

Cada responsable elige framework y dependencias de su aplicación. No agregar Nx, Turborepo, paquetes compartidos, Docker ni infraestructura cloud.

### Comandos

- **Backend (`backend/`):**
  - Instalar dependencias: `cd backend && uv sync`
  - Ejecutar API local (`127.0.0.1:8000`): `cd backend && uv run uvicorn app.main:app --host 127.0.0.1 --port 8000`
  - Pruebas, lint y contrato: `cd backend && uv run pytest -v && uv run ruff check app tests && uv run openapi-spec-validator openapi.yaml`
- **Frontend (`frontend/`):** **por definir** (los agrega quien cree la aplicación).

## Responsables

| Responsable | Alcance |
|---|---|
| **Jorge** — Backend e integraciones | `backend/`, API, persistencia SQLite, modelo de datos y máquinas de estados, reglas de negocio y orquestación determinista, validación e importación de CSV, temporizador de reintentos, Twilio, integración programática con ElevenLabs, conexión y evaluación del modelo vía Mistral, validación de resultados estructurados, pruebas del backend. |
| **Benja** — Frontend y experiencia conversacional | `frontend/`, UI/UX, sistema visual, componentes y vistas del tablero, estados de carga, vacío y error, integración con la API, configuración del agente en ElevenLabs (voz, personalidad y guiones) y del modelo conversacional acordado. |
| **Ambos** | Contrato de API, comportamiento funcional del agente, selección definitiva del modelo, plantillas CSV, nombres de estados y resultados ([product.md §3.1](docs/product.md#31-resultados-de-contacto)), criterios de aceptación y pruebas end-to-end. |

- Un agente edita solo la carpeta de quien lo invoca. Para tocar la otra, primero se pregunta.
- Jorge define el contrato de API y lo comunica a Benja. Se acuerda antes de implementar funciones que dependan de él; cualquier cambio posterior se avisa.

## Reglas que no se rompen

- **Datos sintéticos y números de prueba autorizados.** Nunca datos ni teléfonos reales de pacientes.
- **Secretos solo en el entorno del backend.** Nunca en el frontend, en los CSV, en logs visibles ni en commits. No commitear `.env`.
- **Solo local.** El backend escucha en `127.0.0.1`. Sin login, servidor público, túnel, base administrada ni colas externas.
- **La persona decide.** El agente no suspende, no asigna ni aprueba. Una llamada ambigua o incompleta nunca confirma por sí sola.
- **Asignación única.** Un cupo, una persona; un candidato, un compromiso activo. La aprobación es idempotente y se valida en una sola transacción.
- **Intento antes que llamada.** Registrar el intento en SQLite antes de llamar al proveedor; si el envío es incierto, dejarlo visible para revisión antes de volver a marcar.
- **Sin promesas clínicas.** El agente solo repite indicaciones del guion y deriva dudas clínicas a revisión humana.

## Convenciones

- Idioma: español en documentación, textos de UI y mensajes de commit.
- Commits: `tipo: descripción en minúscula` (`docs:`, `feat:`, `fix:`…), como en el historial.
- Documentación: enlazar en lugar de duplicar. No presentar hipótesis como hallazgos; conservar los IDs EV-, H- y EXP-.
- No editar `.obsidian/` salvo que se pida.

## Hecho

Una tarea está terminada cuando cumple su parte de los [criterios de aceptación](docs/product.md#4-criterios-de-aceptación-de-la-demo) y no rompe las reglas de arriba.
