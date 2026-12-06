# Pabellón Lleno — Carpeta Maestro de Ejecución (`[D0]` y `[D1]`)

Guía operativa paso a paso para llevar **Pabellón Lleno** desde cero hasta el MVP `[D0]` desplegado, verificado y listo para el pitch de 3 minutos (y extras `[D1]` si sobra tiempo).

## Documentación de referencia del proyecto

- Producto, requisitos y guion: [product.md](../product.md)
- Arquitectura, máquinas de estado y seguridad: [architecture.md](../architecture.md)
- Sistema de diseño clínico (`#85CED1` / `#FAF8F3`): [ui-system.md](../design/ui-system.md)
- Flujo MVP visual (`[D0]`): [mvp-workflow.svg](../diagrams/mvp-workflow.svg)
- Arquitectura del sistema: [system-architecture.svg](../diagrams/system-architecture.svg)
- Flujo completo de coordinación quirúrgica (`E0–E11`): [surgical-coordination-workflow.svg](../diagrams/surgical-coordination-workflow.svg)
- Dataset sintético (`21` cirugías, `6` quirófanos, `12` códigos FONASA): [tabla_quirurgica_demo.json](../data/tabla_quirurgica_demo.json)

---

## Mapa visual de ejecución (Fase 0 → Fase 6)

```mermaid
flowchart LR
    F0["Fase 0: Pre-chequeos y Setup<br/>(Twilio + ElevenLabs + DeepSeek + HTTPS)"] --> F1["Fase 1: Datos y Contratos<br/>(Postgres + Drizzle + Zod + Seed)"]
    F1 --> F2["Fase 2: Núcleo Determinista<br/>(domain/ puro + Vitest 21 casos)"]
    F2 --> F3["Fase 3: Voz, Teléfono y LLM<br/>(Twilio + ElevenLabs + DeepSeek + EXP-004)"]
    F3 --> F4["Fase 4: UI Clínica y Panel en Vivo<br/>(4 vistas #85CED1/#FAF8F3 + SSE/Polling)"]
    F4 --> F5["Fase 5: Verificación y Demo<br/>(EXP-005 concurrencia + Guion 3 min)"]
    F5 --> F6["Fase 6: Extras D1<br/>(Solo si D0 está 100% verde)"]
```

---

## Arquitectura cerrada (4 capas SWE limpias)

| Capa | Carpeta | Responsabilidad | Regla clave |
|---|---|---|---|
| **1. Dominio** | `src/domain/` | Pre-flight Linter, ruteo `HOSPITALIZADO` vs `L.E.Q.`, compatibilidad de reemplazos, máquinas de estado, validador `RNF-01`. | Funciones puras, **cero I/O**, sin llamadas a BD ni red. |
| **2. Adaptadores** | `src/adapters/` | `VoiceTelephonyAdapter` (ElevenLabs + Twilio), `LlmExtractorAdapter` (DeepSeek V4.1 Flash), repositorios Drizzle/Postgres. | Intercambiables detrás de interfaces (`RNF-22`). |
| **3. Aplicación** | `src/application/` | Casos de uso transaccionales e idempotentes (auditoría, disparo de llamada, decisión en 1 clic, bitácora append-only). | Transacciones SQL + `idempotency_key` (`EXP-005`). |
| **4. Presentación y API** | `src/app/` | 4 vistas Next.js App Router (Tailwind `#85CED1` / `#FAF8F3`) + Route Handlers delgados validados con **Zod**. | Cero lógica de negocio en componentes o handlers. |

---

## Alcance `[D0]` Indispensable vs `[D1]` Extra si sobra tiempo

| Módulo | `[D0]` Indispensable para el MVP | `[D1]` Extra solo si `[D0]` está 100% verde | Guía |
|---|---|---|---|
| **Pre-chequeos y Setup** | Twilio real (no bloqueado a `+56`), ElevenLabs Agents, DeepSeek V4.1 Flash, URL HTTPS pública, Next.js + TS `strict` + Drizzle + Zod + Vitest. | — | [00-setup-y-prechequeos.md](00-setup-y-prechequeos.md) |
| **Datos y Contratos** | Esquema Drizzle/Postgres con índices parciales únicos (`WHERE activo = true`), `idempotency_key`, 5 contratos Zod + stream en vivo, seed de `21` cirugías. | Importador CSV libre adicional. | [01-datos-y-contratos.md](01-datos-y-contratos.md) |
| **Núcleo Determinista** | `preflightLinter.ts` (`edad < 18`, lateralidad, alergias, aislamiento `08:00`, `SALA-CAMA`, fluoroscopía, consignación, cambio anestesista), `originRouter.ts`, `replacementRules.ts`, `stateMachines.ts`, `callValidator.ts` (`RNF-01`), tests Vitest. | — | [02-nucleo-determinista.md](02-nucleo-determinista.md) |
| **Voz, Teléfono y LLM** | Agente ElevenLabs español Chile, llamada saliente real vía Twilio, 3 herramientas core (`verificar_identidad`, `proponer_resultado`, `levantar_alerta_clinica`), webhook + DeepSeek V4.1 Flash + Zod, `EXP-004` (`< 1,5 s`). | Botón fallback WebRTC en navegador, sondeo previo al candidato, 4 herramientas extra (`derivar_urgencia`, `registrar_disponibilidad`, `reagendar_llamada`, `escalar_a_persona`). | [03-voz-telefono-y-llm.md](03-voz-telefono-y-llm.md) |
| **UI Clínica y Panel en Vivo** | 4 vistas: `Tabla del día`, `Armar tabla`, `Agente en vivo`, `Alertas y reemplazos` + toggle `"Vista técnica"` + paleta `#85CED1`/`#FAF8F3`/`#1F6E73`/`#182C2E`. | Informe diario imprimible y flujo visual de reaparición del original. | [04-ui-foolproof-y-panel-en-vivo.md](04-ui-foolproof-y-panel-en-vivo.md) |
| **Verificación y Demo** | `EXP-005` (3 tests reales contra Postgres), checklist de escenario, plan B celular, guion de 3 minutos en 4 actos. | — | [05-verificacion-y-demo.md](05-verificacion-y-demo.md) |
| **Extras `[D1]`** | No tocar hasta cerrar Fase 5. | Backlog ordenado de 5 mejoras `[D1]`. | [06-extras-si-queda-tiempo.md](06-extras-si-queda-tiempo.md) |

---

## Regla de oro para avanzar

1. No pases a la fase siguiente sin marcar todos los `[ ]` de verificación de la fase actual.
2. Si algo falla en Twilio o en red celular, resuélvelo en **Fase 0** (antes de escribir código) y nunca falsees un resultado en la demo.
