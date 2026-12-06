# Fase 6 — Extras `[D1]` (Solo si `[D0]` está 100% verde)

> **Regla estricta:** **NO** tocar nada de este documento mientras falte cualquier ítem de las Fases 0–5. Un MVP `[D0]` estable y probado vale infinito más que un `[D1]` a medio terminar que rompe el pitch.

---

## Backlog estrictamente ordenado de `[D1]`

### 1. Botón fallback WebRTC en navegador
- [ ] Agregar botón secundario discreto **"Probar por micrófono (WebRTC)"** en la vista `Agente en vivo` usando `@elevenlabs/react` (`useConversation`) apuntando al mismo `ELEVENLABS_AGENT_ID` y las mismas 3 herramientas.
- [ ] Objetivo: respaldo instantáneo en el mismo panel si la red celular del auditorio bloquea llamadas entrantes.

### 2. Sondeo telefónico previo al candidato (`RF-22`)
- [ ] Permitir disparar llamada de **sondeo condicionado** a `CAND-01` antes de la aprobación humana, usando un guion que **prohíbe prometer cupo o indicar ayuno** (`HU-06`) y solo registra `disponibilidadCondicionada = "disponible"`.

### 3. Importador CSV libre (`RF-01`)
- [ ] Agregar modal en `Armar tabla` para subir un `.csv` exportado de planilla hospitalaria, mapear columnas con validación Zod y ejecutar automáticamente el *Pre-flight Linter*.

### 4. Las 4 herramientas extra del agente (`[D1]`)
Ampliar `POST /api/herramientas/[nombre]` y la configuración de ElevenLabs Agents con las 4 herramientas restantes de [architecture.md](../architecture.md#51-herramientas-permitidas):
- [ ] `derivar_urgencia`: registra `RiesgoGrave` y dispara aviso inmediato sin esperar revisión.
- [ ] `registrar_disponibilidad`: guarda fechas alternativas o respuesta de sondeo sin asignar cupo.
- [ ] `reagendar_llamada`: registra horario preferido para reintento cuando contesta un tercero o el paciente pide que lo llamen más tarde.
- [ ] `escalar_a_persona`: deriva el caso a la bandeja humana ante barrera de idioma/audición o solicitud explícita (`RF-18`).

### 5. Informe diario imprimible y reaparición del original (`RF-33`, `RF-27`)
- [ ] Vista `/informe-diario` con resumen imprimible (`window.print()` limpio en CSS) de confirmados, no confirmados, intentos, alertas y reemplazos del día.
- [ ] Botón **"Original confirma tarde"** en `Alertas y reemplazos` que ejecuta la regla de competencia transaccional: si el reemplazo aún no fue aprobado, el original recupera su hora y se libera el sondeo; si ya fue aprobado, queda registrado para reagendar con prioridad.
