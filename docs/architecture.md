# Pabellón Lleno — Arquitectura de la demo local

La [especificación funcional](product.md) define el recorrido y cómo dar la demo por lista. El alcance funcional de `product.md` está cerrado para la hackatón y no se amplía en este documento. La demo modela un hospital público chileno con datos sintéticos. Aplicación y arquitectura por implementar.

## Diagramas de referencia

- [Arquitectura local](diagrams/system-architecture.svg).
- [Flujo de coordinación de la demo](diagrams/surgical-coordination-workflow.svg).

El diagrama de arquitectura conserva la vista local de integración de la demo; no describe la estructura de carpetas ni el contrato de API. Esa estructura y el ownership se detallan en §1.

## 1. Monorepo, aplicaciones y ownership

El repositorio es un monorepo simple con tres carpetas:

| Carpeta | Contenido | Responsable |
|---|---|---|
| `frontend/` | Aplicación frontend. | Benja |
| `backend/` | API, persistencia, integraciones y orquestación determinista. | Jorge |
| `docs/` | Documentación existente. | Compartida |

El ownership de `frontend/` y `backend/` es exclusivo; `docs/` es compartida y sus cambios se coordinan. No se incorporan Nx, Turborepo, paquetes compartidos, Docker, infraestructura cloud ni otras herramientas de monorepo. Cada responsable elige el framework, las dependencias y el sistema de orquestación de agentes de desarrollo de su aplicación; la elección no se registra aquí. Los prechequeos de proveedores y dependencias son parte de la implementación, no una etapa de planificación.

| Pieza | Responsabilidad |
|---|---|
| Frontend (`frontend/`) | Crear, importar y editar tablas, revisar la lista de preparados, iniciar llamadas y ver resultados, alertas, aprobaciones e historial. |
| Backend (`backend/`) | Escuchar en `127.0.0.1`, exponer la API, validar CSV, aplicar reglas de elegibilidad y asignación, programar intentos y consultar resultados de telefonía. |
| SQLite | Guardar tablas, cupos, pacientes sintéticos, candidatos, intentos, sondeos, alertas y eventos de decisión en un archivo local. |
| ElevenLabs | Ejecutar el agente de voz y devolver estado y transcripción. Un número Twilio asociado al agente permite hacer llamadas salientes. |
| Mistral | Servir DeepSeek V4.1 Flash 1017 para la conversación y devolver el resultado estructurado de la transcripción al backend. |

El frontend y el backend son aplicaciones independientes. Jorge define el contrato de API y lo comunica a Benja; el contrato se acuerda antes de implementar funcionalidades dependientes. Los cambios que afecten el contrato, el alcance funcional o archivos compartidos se coordinan entre ambos. Benja incorporará `AGENTS.md` al repositorio más adelante.

| Responsable | Alcance |
|---|---|
| Jorge — Backend & Integrations | Backend completo; API y persistencia SQLite; modelo de datos y máquinas de estados; orquestación determinista y reglas de negocio; Twilio; integración programática con ElevenLabs; conexión, evaluación y pruebas del modelo con Mistral; validación de resultados estructurados; pruebas del backend. |
| Benja — Frontend & Conversational Experience | Frontend completo; UI/UX; sistema visual, componentes y vistas; configuración del agente en ElevenLabs; voz, personalidad, guiones y experiencia conversacional; configuración del modelo conversacional acordado; integración del frontend con la API. |
| Ambos — Responsabilidad compartida | Contrato de API; comportamiento funcional del agente; selección definitiva del modelo; criterios de aceptación; pruebas end-to-end. |

Jorge deja operativas las conexiones entre backend, Twilio, ElevenLabs y Mistral. Benja configura la experiencia del agente en ElevenLabs. Los parámetros compartidos se acuerdan entre ambos.

El navegador abre el frontend servido en el equipo; el frontend consume la API del backend. El backend hace solicitudes salientes a los proveedores por HTTPS. La demo funciona con acceso a internet para esas integraciones y sin servidor público, túnel, base administrada, colas externas ni cuentas de aplicación.

## 2. Flujo de voz y modelo

1. En ElevenLabs, configurar el guion de prueba, habilitar la integración nativa con un número Twilio y seleccionar **Custom LLM** en modo Chat Completions. Apuntar al endpoint compatible de Mistral `https://api.mistral.ai/openai/v1/chat/completions` con el modelo `deepseek-v4-1-flash-1017`. Guardar la clave de Mistral como secreto del agente. Validar con una llamada corta que ElevenLabs recibe y reproduce la respuesta del modelo. [Custom LLM en ElevenLabs](https://elevenlabs.io/docs/eleven-agents/customization/llm/custom-llm) · [Chat Completions en Mistral](https://docs.mistral.ai/inference/conversations/chat-completion#openai-compatibility) · [Modelo en Mistral](https://docs.mistral.ai/models/deepseek-v4-flash-1017).
2. El backend inicia cada contacto con `POST /v1/convai/twilio/outbound-call` y la clave de ElevenLabs. Pasa el agente, número emisor y destino de prueba, junto con el tipo de contacto y el contexto sintético del guion. Guarda los identificadores devueltos por el proveedor. [Llamada saliente de ElevenLabs](https://elevenlabs.io/docs/api-reference/integrations/twilio/outbound-call).
3. El backend consulta el estado y la transcripción con `GET /v1/convai/conversations/{conversation_id}`. Si falta una conversación utilizable y hay un `callSid`, consulta el estado telefónico en Twilio para distinguir ocupado, sin respuesta y fallo. Una llamada conectada, por ejemplo contestada por un buzón, requiere además una conversación válida para confirmar un caso. [Detalle de conversación](https://elevenlabs.io/docs/api-reference/conversations/get) · [Estado de llamada en Twilio](https://www.twilio.com/docs/voice/api/call-resource).
4. Al terminar la conversación, el backend pide a DeepSeek vía Mistral un resultado con el tipo de contacto, identidad comprobada, resultado, campos del guion, disponibilidad cuando aplique y cita textual para las alertas. El código comprueba el estado, el esquema y la vigencia de la asignación antes de guardar. Resultados inválidos quedan pendientes de revisión o admiten reintento según la ventana. La aprobación se registra desde el tablero.

Configuración local del backend:

| Variable | Uso |
|---|---|
| `ELEVENLABS_API_KEY` | Iniciar y consultar llamadas del agente. |
| `ELEVENLABS_AGENT_ID`, `ELEVENLABS_PHONE_NUMBER_ID` | Identificar el agente y el número emisor ya asociado. |
| `MISTRAL_API_KEY` | Clasificar la transcripción desde el backend. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Consultar la llamada por su SID cuando no hay una conversación utilizable. |

Las claves locales se leen del entorno del backend y quedan fuera del frontend y de los archivos CSV. En llamadas reales de demo, usar únicamente destinos de prueba autorizados. La prueba inicial debe comprobar acceso al modelo con la clave disponible, compatibilidad del streaming y funcionamiento del número integrado.

## 3. Datos y validación

- **Tabla y cupo.** La tabla reúne los cupos de una jornada. Cada cupo tiene horario, duración, pabellón y especialidad. La cirugía de un paciente y el cupo tienen estados separados, de modo que registrar una postergación conserva la trazabilidad del original.
- **Archivos y formulario.** Usar el mismo esquema y validación para la tabla CSV y la edición manual. La lista de preparados tiene su plantilla CSV. Validar campos requeridos, referencias, teléfonos de prueba, horarios y duplicados antes de guardar. Distinguir el identificador de fila de una validación operativa contra solapamientos del mismo pabellón.
- **Intentos.** Guardar caso, propósito (aviso, confirmación, sondeo, citación o aviso de cambio), destino, número de intento, momento previsto, resultado y referencias externas. El tablero muestra próximos intentos y evidencia de los completados.
- **Sondeos y decisiones.** Guardar elegibilidad y motivo de descarte, respuesta condicionada, aprobación, suplentes, resultado de la citación y eventos con fecha. El historial enlaza el paciente y el cupo.

La verificación de restricciones y disponibilidad se limita a los datos sintéticos del escenario; no se implementan sistemas especializados de gestión de recursos.

## 4. Reintentos y cambios de estado

- Un temporizador del backend recoge los intentos pendientes en SQLite mientras la demo está en ejecución. Cada jornada usa una ventana, un intervalo y un máximo de intentos configurables para poder ejecutar la demostración en minutos. Antes de marcar, comprobar que siguen vigentes el horario, el destinatario y el propósito.
- Registrar el intento antes de enviar la solicitud. Mientras haya una llamada activa del mismo paciente, el temporizador y el botón manual reutilizan el intento registrado. Si no se sabe si el proveedor aceptó el envío, dejar el intento visible para revisión antes de volver a marcar. Ocupado, falta de respuesta y corte de conversación siguen la política de reintentos. Al vencer el corte, cancelar los intentos pendientes y actualizar el estado del caso.
- La aprobación comprueba en una sola transacción que el cupo siga en riesgo y el candidato siga elegible, disponible y sin otro compromiso activo. Una aprobación repetida devuelve el resultado guardado. Aceptaciones tardías de una oferta cerrada y respuestas de una asignación anterior quedan en el historial sin cambiar el cupo actual.
- Los fallos del proveedor aparecen en el tablero con el motivo disponible. Las tablas, el historial y la revisión manual siguen accesibles localmente. El procesamiento de llamadas ya solicitadas se reanuda con los identificadores guardados cuando se reinicia el backend.

## 5. Prueba de punta a punta

Con frontend y backend en local, crear una tabla a mano, importar otra junto con los candidatos y ejecutar confirmación, reintento, alerta, sondeo, aprobación, citación y actualización de tabla. Recargar el frontend para comprobar la persistencia y repetir la aprobación para comprobar la asignación única. Los criterios y umbrales están en la [especificación de la demo](product.md#4-criterios-de-aceptación-de-la-demo).
