# Fase 3 — Voz, Telefonía Real y Extractor LLM (`EXP-004`)

> **Objetivo:** Hacer llamadas telefónicas reales desde la app usando **ElevenLabs Agents + Twilio**, recibir eventos en vivo en el panel y extraer resultados estructurados con **DeepSeek V4.1 Flash + Zod** en `< 1,5 s`.

---

## 1. Configuración exacta del agente en ElevenLabs Agents

En el panel de **ElevenLabs → Conversational AI → Agents**, crea el agente `Pabellón Lleno - Coordinación` y guarda su ID en `ELEVENLABS_AGENT_ID`:

- [ ] **Idioma y voz:**
  - Language: **Spanish (`es`)** (instruir modismos neutros/chilenos claros, sin jerga compleja).
  - Seleccionar una voz cálida y clara en español latinoamericano.
  - **First Message (obligatorio por `RF-12`):**
    > *"Hola, le llamo del equipo de coordinación de pabellón del {{hospital}}. Esta llamada es asistida por un sistema automático y está siendo grabada para resguardar su atención. Para continuar, ¿me podría indicar su fecha de nacimiento?"*

- [ ] **System Prompt del agente (copiar y pegar):**
  ```text
  Eres el asistente de coordinación prequirúrgica de {{hospital}}.
  Tu único objetivo es confirmar asistencia, verificar que el paciente comprendió sus indicaciones autorizadas (fecha, hora, lugar, ayuno y medicamentos a suspender) y detectar alertas clínicas o postergaciones.

  REGLAS ESTRICTAS DE SEGURIDAD:
  1. NUNCA reveles el diagnóstico, ficha clínica ni detalles de la cirugía antes de verificar identidad con la herramienta `verificar_identidad`.
  2. Si contesta un tercero no autorizado, NO entregues información de salud; solicita un horario para ubicar al paciente y llama a `proponer_resultado` con resultado="SinContacto".
  3. NUNCA des consejos médicos, NUNCA cambies dosis de medicamentos, NUNCA suspendas una cirugía y NUNCA prometas un cupo o fecha nueva.
  4. Pide al paciente que repita con sus palabras la indicación clave (hora de llegada, ayuno y suspensión de remedios) antes de llamar a `proponer_resultado`.
  5. Si el paciente menciona alergia nueva, fiebre, infección, duda clínica, anticoagulantes no suspendidos, fallecimiento informado o pide hablar con una persona, llama INMEDIATAMENTE a `levantar_alerta_clinica` y despídete indicando que el equipo humano lo contactará.
  ```

- [ ] **Variables dinámicas permitidas (contexto mínimo, `RNF-03`):**
  - `{{llamada_id}}`, `{{hospital}}`, `{{nombre_paciente}}`, `{{fecha_cirugia}}`, `{{hora_llegada}}`, `{{glosa_amigable}}`, `{{indicacion_ayuno}}`, `{{medicamentos_suspension}}`.
  - **PROHIBIDO** enviar `rut`, `numero_ficha`, `diagnostico` clínico crudo o datos de otros pacientes.

- [ ] **Configurar las 3 herramientas core (`[D0]`) como Server Tools (Webhook POST):**
  Todas apuntan a `${PUBLIC_BASE_URL}/api/herramientas/<nombre>` con header `x-tool-token: <ELEVENLABS_TOOL_TOKEN>`:
  1. `verificar_identidad` → `${PUBLIC_BASE_URL}/api/herramientas/verificar_identidad`
  2. `proponer_resultado` → `${PUBLIC_BASE_URL}/api/herramientas/proponer_resultado`
  3. `levantar_alerta_clinica` → `${PUBLIC_BASE_URL}/api/herramientas/levantar_alerta_clinica`

- [ ] **Configurar Webhook de término de conversación:**
  - En ElevenLabs → **Settings → Webhooks**, registrar `${PUBLIC_BASE_URL}/api/voz/eventos` para el evento `post_call_transcription` y guardar el secret en `ELEVENLABS_WEBHOOK_SECRET`.

---

## 2. Conexión Twilio → ElevenLabs desde `POST /api/llamadas/salientes`

Implementa `src/adapters/voice/elevenLabsTwilioAdapter.ts` detrás de la interfaz `VoiceTelephonyAdapter`:

- [ ] **Pre-chequeo de seguridad (`RF-01c` y `RF-08`):**
  1. Releer la `cirugia_programada` actual desde Postgres antes de marcar.
  2. Si `origenTipo === "HOSPITALIZADO"`, abortar inmediatamente con `409 PACIENTE_HOSPITALIZADO_NO_SE_LLAMA`.
  3. Verificar `idempotencyKey` en `evento`; si ya fue procesada, retornar la llamada existente sin marcar dos veces.
- [ ] **Disparo saliente real (ElevenLabs Outbound Call API sobre Twilio):**
  - Llamar a `POST https://api.elevenlabs.io/v1/convai/twilio/outbound-call` con headers `xi-api-key: ${ELEVENLABS_API_KEY}` y body:
    ```json
    {
      "agent_id": "<ELEVENLABS_AGENT_ID>",
      "agent_phone_number_id": "<ELEVENLABS_PHONE_NUMBER_ID>",
      "to_number": "<telefonoDestinoOverride || contacto.telefono>",
      "conversation_initiation_client_data": {
        "dynamic_variables": {
          "llamada_id": "<llamada.id>",
          "hospital": "Hospital Traumatológico",
          "nombre_paciente": "<primerNombre>",
          "fecha_cirugia": "2026-12-03",
          "hora_llegada": "<cirugia.hora>",
          "glosa_amigable": "<cirugia.glosaPacienteAmigable>",
          "indicacion_ayuno": "8 horas de ayuno sólido y líquido",
          "medicamentos_suspension": "<lista>"
        }
      }
    }
    ```
- [ ] Guardar `externalCallId` (`conversation_id` / `callSid`) en la tabla `llamada`, emitir evento `agente_llamando` al stream en vivo y responder `201`.

---

## 3. Webhook `/api/voz/eventos` + Extractor DeepSeek V4.1 Flash + Zod

Implementa `src/adapters/llm/deepseekExtractorAdapter.ts` y `src/app/api/voz/eventos/route.ts`:

- [ ] **Verificar firma del webhook:** validar header `elevenlabs-signature` (HMAC-SHA256 con `ELEVENLABS_WEBHOOK_SECRET`) antes de procesar el body.
- [ ] **Emitir eventos en tiempo real al Monitor en Vivo:**
  - Durante la llamada (cuando se ejecutan `/api/herramientas/*`): emitir `herramienta_ejecutada` y `alerta_creada`.
  - Al recibir `/api/voz/eventos`: emitir `transcripcion_parcial` (o completa) y `resultado_verificado`.
- [ ] **Extraer JSON estructurado con DeepSeek V4.1 Flash (`LlmExtractorAdapter`):**
  - Usar SDK `openai` apuntando a `baseURL: process.env.DEEPSEEK_BASE_URL`, `model: process.env.DEEPSEEK_MODEL`, `temperature: 0`, `response_format: { type: "json_object" }`.
  - Medir `latenciaExtraccionMs = Date.now() - t0` y guardarla en `llamada.latenciaExtraccionMs`.
  - Validar la respuesta de DeepSeek con **Zod**:
    ```typescript
    const ExtraccionLlamadaSchema = z.object({
      identidadConfirmada: z.enum(["paciente", "representante", "tercero", "no_verificada"]),
      asistencia: z.enum(["confirma", "posterga", "rechaza", "ambiguo", "sin_contacto"]),
      repeticionIndicacionOk: z.boolean(),
      citaTextual: z.string().min(3),
      alergiaOMedicamentoDetectado: z.string().nullable(),
      fechasAlternativas: z.array(z.string()),
    });
    ```
- [ ] **Aplicar `callValidator.ts` (`RNF-01`)** en transacción Postgres:
  - Si valida confirmación → `cirugia.estado = "ConfirmadaPorAgente"`.
  - Si `Posterga` o `SinContacto` → `cirugia.estado = "Postergada"` / `"NoConfirmada"` y `cupo.estado = "EnRiesgo"` (habilitando candidatos compatibles en la Vista 4).
  - Si `Alerta` o `RiesgoGrave` → `cirugia.estado = "AlertaAbierta"` y crear `alerta`.
  - Registrar todo en `evento` (append-only).

---

## 4. Ejecución de `EXP-004` (5 llamadas telefónicas reales de prueba)

Antes de pasar a la UI completa, prueba el flujo telefónico real contra tu propio teléfono (`DEMO_PRESENTER_PHONE`) y el de tus compañeros:

- [ ] **Llamada 1 (Confirma completo):** Verificar fecha de nacimiento, repetir ayuno, confirmar asistencia → verificar `resultadoFirme === "Confirma"` y `latenciaExtraccionMs < 1500`.
- [ ] **Llamada 2 (Posterga):** Decir *"No puedo ir ese día, estoy con un compromiso familiar, ¿puedo la próxima semana?"* → verificar `resultadoFirme === "Posterga"` y `cupo.estado === "EnRiesgo"`.
- [ ] **Llamada 3 (Alerta clínica):** Decir *"Me salió alergia a un antibiótico y estoy tomando aspirina todavía"* → verificar `levantar_alerta_clinica` ejecutada durante la llamada y `alerta` abierta para `anestesia`/`enfermeria`.
- [ ] **Llamada 4 (Tercero no autorizado):** Decir *"Soy el vecino, él salió a comprar"* → verificar que el agente **no** revela la cirugía y marca `SinContacto` (`RNF-01`: 0 confirmaciones falsas).
- [ ] **Llamada 5 (Llamada cortada):** Colgar a los 10 segundos antes de repetir indicaciones → verificar que el estado **nunca** queda en `ConfirmadaPorAgente`.
- [ ] **Umbral `EXP-004`:** Al menos `4 de 5` llamadas con extracción completa correcta y latencia `< 1,5 s` (`1500 ms`).

> **Siguiente paso:** Continúa con [04-ui-foolproof-y-panel-en-vivo.md](04-ui-foolproof-y-panel-en-vivo.md) para construir las 4 vistas clínicas y el Monitor del Agente en Vivo.
