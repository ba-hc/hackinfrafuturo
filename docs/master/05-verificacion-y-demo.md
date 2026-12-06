# Fase 5 — Verificación (`EXP-005`) y Guion de Demo en Vivo (3 minutos)

> **Objetivo:** Probar concurrencia real contra Postgres (`EXP-005`), asegurar que el sistema no falle en el escenario y ensayar el guion cronometrado de 3 minutos en 4 actos.

---

## 1. Ejecución de `EXP-005` (3 tests de concurrencia reales contra Postgres)

Crea un archivo de integración `src/application/__tests__/concurrency.exp005.test.ts` que ejecute transacciones reales contra la base Postgres de pruebas (NO mocks en memoria):

- [ ] **Test 1 — Doble clic en aprobación de reemplazo:**
  - Disparar `Promise.all([decidirPropuesta(propA, key1), decidirPropuesta(propA, key2)])` sobre el mismo `cupoId` con dos `idempotencyKey` distintas.
  - **Resultado esperado:** exactamente **1** gana y crea `compromiso` (`activo = true`, `cupo.estado = "Citado"`); la segunda recibe `409 CUPO_YA_ASIGNADO` sin duplicar fila en `compromiso`.
- [ ] **Test 2 — Reintento idempotente con la misma clave:**
  - Ejecutar `decidirPropuesta(propA, sameKey)` dos veces seguidas o en paralelo con el mismo `idempotencyKey`.
  - **Resultado esperado:** la primera inserta el `evento` y asigna el cupo; la segunda detecta `evento.idempotency_key` existente y retorna `200 { idempotente: true }` sin duplicar eventos ni compromisos.
- [ ] **Test 3 — Dos candidatos compitiendo por 1 mismo cupo (o 1 candidato para 2 cupos simultáneos):**
  - Disparar `Promise.all([decidirPropuesta(cand1EnCupoX), decidirPropuesta(cand2EnCupoX)])` en transacciones concurrentes.
  - **Resultado esperado:** el índice parcial único `uq_compromiso_cupo_activo` (`WHERE activo = true`) garantiza que solo 1 candidato queda asignado; el perdedor hace rollback limpio.
- [ ] **Corrida end-to-end:** verificar `5` corridas seguidas del flujo completo (`Pre-flight` → `Llamada` → `Alerta/Posterga` → `Aprobación 1 clic` → `Bitácora`) con `0` errores.

```bash
npm run typecheck
npm test
```

---

## 2. Checklist previo al pitch (15 minutos antes de subir al escenario)

- [ ] **Variables de entorno en producción/staging:** confirmar que Vercel (o el servidor público) tiene todas las variables de `.env.example` cargadas, con `PUBLIC_BASE_URL` apuntando al dominio HTTPS definitivo (sin túneles efímeros caídos si estás en producción).
- [ ] **Saldo Twilio y permisos:** verificar saldo positivo (`> USD $5`) y cuenta **Upgraded** (sin locución trial), con **Chile (+56)** habilitado en *Voice Geo Permissions*.
- [ ] **Teléfono del presentador en vivo:**
  - Poner el teléfono real en modo **timbre alto** (o conectado a micrófono/parlante para que el jurado escuche al agente hablar en español).
  - Desactivar bloqueadores de spam/números desconocidos (`Silenciar desconocidos` apagado en iOS/Android) para que entre la llamada de Twilio sin ir a buzón.
- [ ] **Seed limpio antes de subir al escenario:**
  - Ejecutar script de reset + `npm run db:seed` para que la tabla arranque exactamente con las `21` cirugías, las alertas esperadas de `Q03-02`, `Q03-03` y `Q05`, y el cupo listo para la llamada en vivo.
- [ ] **Plan B ante falla de red celular en el salón:**
  - Si la señal celular del auditorio falla o Twilio demora más de `15 s` en timbrar, tener abierta la consola de pruebas de ElevenLabs Agents (o el botón WebRTC si se implementó `[D1]`) para ejecutar la misma conversación en vivo sin perder el flujo ni falsear la extracción DeepSeek + Zod.

---

## 3. Guion cronometrado de 3 minutos en 4 actos

Fuente: [product.md](../product.md#7-guion-de-demo-d-4-actos).

| Tiempo | Acto | Qué mostrar en pantalla | Mensaje clave al jurado |
|---|---|---|---|
| **0:00 – 0:45** | **Acto 1: Constructor y Pre-flight Linter (`E3` + `E3.5`)** | Abrir `Armar tabla` con las `21` cirugías (`6` quirófanos). Mostrar el bloqueo de `Publicar tabla` por lateralidad cruzada (`Q03-02`), paciente menor de `18` años (`16` años) sin representante (`Q03-03`) y `3` hospitalizados sin `SALA-CAMA` (`Q05`). Corregir en vivo y publicar. | *"Antes de llamar a un solo paciente, el núcleo determinista evita suspensiones evitables en pabellón."* |
| **0:45 – 1:15** | **Acto 2: Ruteo por origen (`RF-01c`)** | Abrir `Agente en vivo`. Mostrar cómo la plataforma separó `13/21` `HOSPITALIZADO` al checklist intrahospitalario (**sin botón de llamar**, incluyendo `Fuera de tabla` en `Q06-01` que abre `Cupo en riesgo` directo sin llamada telefónica) y dejó `8/21` `L.E.Q.` domicilio en la cola telefónica. | *"Nunca molestamos por teléfono a un paciente ya hospitalizado; el agente solo llama a domicilio."* |
| **1:15 – 2:15** | **Acto 3: Llamada telefónica real y DeepSeek (`E4`–`E5`)** | Presionar **`Llamar ahora`** hacia el teléfono del presentador. Contestar en altavoz, verificar fecha de nacimiento y decir que **no puede asistir** (postergación). Mostrar en `Agente en vivo` los pasos en tiempo real y la extracción **DeepSeek V4.1 Flash + Zod** (`< 1,5 s`) abriendo el cupo en riesgo. | *"El modelo conversa y extrae; el código determinista valida que no haya confirmaciones falsas."* |
| **2:15 – 3:00** | **Acto 4: Reemplazo 1 clic y bitácora (`E6`–`E8`)** | Ir a `Alertas y reemplazos`. Mostrar `CAND-01` compatible (caja + duración FONASA) vs `CAND-03`/`CAND-04` descartados con motivo transparente. Presionar **`Aprobar y citar en 1 clic`**, mostrar la tabla actualizada y abrir la **línea de tiempo append-only** (activar brevemente `"Vista técnica"`). | *"Un solo clic asigna transaccionalmente el reemplazo y deja trazabilidad auditable completa."* |

> **Siguiente paso:** Solo si todo lo anterior está **100% verde** y te sobra tiempo, revisa [06-extras-si-queda-tiempo.md](06-extras-si-queda-tiempo.md).
