# Fase 2 — Núcleo Determinista (`src/domain/`, cero I/O)

> **Objetivo:** Implementar todas las reglas clínicas y operativas en funciones TypeScript puras dentro de `src/domain/` (sin llamadas a Postgres, `fetch` ni variables de entorno) y verificarlas contra los **21 casos exactos** de [tabla_quirurgica_demo.json](../data/tabla_quirurgica_demo.json).

---

## 1. `src/domain/preflightLinter.ts` (*Pre-flight Linter*, `RF-01b`)

Implementa `auditarTablaQuirurgica(cirugias, fechaTabla)` devolviendo `{ alertas, bloqueantesCount, advertenciasCount, puedePublicar }`.

### Reglas exactas a codificar

| Código de alerta | Severidad | Rol decisor | Regla determinista exacta | Casos en `tabla_quirurgica_demo.json` |
|---|---|---|---|---|
| `LATERALIDAD_CRUZADA` | `bloqueante` | `enfermeria` | Detectar `DERECH[AO]` vs `IZQUIERD[AO]` en `diagnostico` vs `prestacion`. Si ambos mencionan lado y son opuestos (y no dice `BILATERAL`), bloquear guardado/publicación. | `Q03-02` (`DERECHO` en dx vs `IZQUIERDO` en prestación) |
| `MENOR_SIN_REPRESENTANTE` | `bloqueante` | `enfermeria` | Si `paciente.edad < 18` (ej. `16` años) y no tiene `representanteLegal` verificado en contacto (o `requiereRepresentante === true` sin representante cargado), bloquear. | `Q03-03` (`16` años) |
| `HOSP_SIN_SALA_CAMA` | `bloqueante` | `enfermeria` | Si `origenTipo === "HOSPITALIZADO"` y `salaCama.trim() === ""` (o es `"PENDIENTE"`/`"S/C"`), bloquear. | `Q05-02`, `Q05-03`, `Q05-04` |
| `ALERGIA_RAM_TEXTO_LIBRE` | `advertencia` | `anestesia` | Regex `/\b(alergia|ram|penicilina|ketoprofeno|lidocaina|latex)\b/i` sobre `diagnostico` / `insumosRaw`. | `Q01-04`, `Q02-02`, `Q02-04` |
| `AISLAMIENTO_PRIMER_TURNO` | `advertencia` | `enfermeria` | Si `diagnostico` contiene `/aislamiento/i` y `hora === "08:00"`, advertir riesgo de contaminación cruzada en primer turno. | `Q02-01` |
| `COLISION_FLUOROSCOPIA` | `advertencia` | `enfermeria` | Agrupar cirugías con `requiereFluoroscopia === true` por bloque horario (ej. ventana de `90` min o misma franja `08:00`, `10:00`–`11:30`, `14:00`). Si coinciden `>= 2` quirófanos en la misma ventana, emitir advertencia en los casos involucrados (`14/21` en el dataset). | `Q02-01`, `Q02-03`, `Q02-04`, `Q03-01`, `Q03-03`, `Q03-04`, `Q04-01`, `Q04-03`, `Q05-03`, `Q05-04`, `Q06-01` |
| `CONSIGNACION_EXTERNA` | `advertencia` | `enfermeria` | Si `proveedoresExternos.length > 0`, advertir verificación de caja estéril y proveedor antes del turno (`13/21` en dataset). | `Q02-01`, `Q02-04`, `Q03-01`, `Q03-03`, `Q04-01`..`Q06-02` |
| `CAMBIO_ANESTESISTA` | `advertencia` | `anestesia` | Si `cambioAnestesista !== null` (string u objeto `{ hora, anestesista }` no vacío), advertir traspaso de turno anestésico. | `Q04-03` (`12:00` cambio a `DRA. FLORENCIA HERMOSILLA`) |
| `CARRIL_RAPIDO` | `advertencia` | `enfermeria` | Si `origenTipo !== "HOSPITALIZADO"` y diferencia entre `fechaTabla` y `fechaIndicacion` es `<= 7` días, marcar prioridad de contacto rápido (`E4+E5`). | `Q02-04`, `Q04-03` |
| `FUERA_DE_TABLA` | `advertencia` | `jefatura_pabellon` | Si `esFueraDeTabla === true` (o `anotacionesPapel` incluye `"Fuera de tabla"`), exigir visto bueno de Jefatura. | `Q06-01` |

- [ ] Implementar `src/domain/preflightLinter.ts` con estas 10 reglas exactas.
- [ ] Garantizar que `puedePublicar` sea `false` siempre que exista al menos 1 alerta `bloqueante`.

---

## 2. `src/domain/originRouter.ts` (Ruteo por origen y `Fuera de tabla`, `RF-01c`)

Implementa `enrutarCirugia(cirugia, fechaTabla)`:

- [ ] **`HOSPITALIZADO` (`13/21` en demo):**
  - Retorna `{ canal: "checklist_intrahospitalario", permiteLlamadaTelefonica: false, carril: "intrahospitalario" }`.
  - Regla dura: ninguna función de aplicación puede disparar Twilio si `permiteLlamadaTelefonica === false`.
- [ ] **`L.E.Q.` domicilio (`8/21` en demo: `LEQ_URGENCIA`, `LEQ_URGENCIA_DIFERIDA`, `LEQ_GES`, `LEQ_ONCOLOGICO`):**
  - Calcula días entre `fechaIndicacion` y `fechaTabla`.
  - Si `dias <= 7`, retorna `{ canal: "llamada_telefonica", permiteLlamadaTelefonica: true, carril: "fast_track" }`.
  - Si `dias > 7`, retorna `{ canal: "llamada_telefonica", permiteLlamadaTelefonica: true, carril: "electivo" }`.
- [ ] **Evento `Fuera de tabla` (`Q06-01`):**
  - Marca `esFueraDeTabla: true`, mantiene su ruteo de origen (`HOSPITALIZADO` en `Q06-01`), y emite evento de dominio `CIRUGIA_FUERA_DE_TABLA_REGISTRADA`.

---

## 3. `src/domain/replacementRules.ts` (Elegibilidad y descarte transparente, `RF-21`)

Implementa `evaluarCandidatosReemplazo(cupoObjetivo, candidatos, catalogoFonasa)`:

- [ ] **Regla 1 — Duración FONASA:**
  - `duracionCandidato + recambioCandidato <= duracionCupo + recambioCupo + 15` (margen operativo máximo `15` min). Si excede, `elegible = false` con motivo `"Duración FONASA excede bloque disponible"`.
- [ ] **Regla 2 — Caja / insumo estéril disponible:**
  - Si `insumoRequerido` contiene `"NO DISPONIBLE"` o proveedor externo sin confirmación de consignación, `elegible = false` con motivo transparente (ej. `CAND-03`: set `Stryker Accolade II` no disponible).
- [ ] **Regla 3 — Ventana de suspensión de fármacos:**
  - Si el candidato tiene anticoagulante/antiagregante cuya ventana de suspensión (`diasSuspensionRequeridos`) supera los `diasRestantesParaCirugia`, `elegible = false` con motivo transparente (ej. `CAND-04`: requiere `7` días y restan `2` días).
- [ ] **Regla 4 — Compromiso activo previo (`RF-23`):**
  - Si el candidato ya tiene otro compromiso activo, descartar.
- [ ] **Ordenamiento:** primero `elegible === true` ordenados por `orden` institucional; luego `elegible === false` con `motivoDescarte` visible para auditoría (`RF-20`, `RF-21`).

---

## 4. `src/domain/stateMachines.ts` y `src/domain/callValidator.ts` (`RNF-01`)

### `stateMachines.ts`
Codifica las transiciones válidas de [architecture.md](../architecture.md#3-estados-del-dominio) como mapas explícitos `Record<Estado, Estado[]>`:
- [ ] **`CirugiaEstado`:** `Programada` → `ChecklistHospitalizado` | `EnContacto` → `{ConfirmadaPorAgente, NoConfirmada, Postergada, RechazoDerivado, AlertaAbierta, LlamadasDetenidas}` → `EnTablaDiaria` / `Reemplazada` / `Suspendida` / `PorReagendar` / `CerradaPorPersona`.
- [ ] **`CupoEstado`:** `Ocupado` → `EnRiesgo` → `Propuesto` (`[D0]`) | `EnSondeo` (`[D1]`) → `{Propuesto, SinCandidatos, Ocupado}` → `Aprobado` → `Citado` → `Operado`.
- [ ] Función `assertTransicionValida(entidad, actual, siguiente)` que lanza `DomainTransitionError` ante cualquier salto ilegal.

### `callValidator.ts` (`RNF-01`: 0 confirmaciones falsas)
Implementa `validarResultadoLlamada(propuestaAgente, extraccionDeepSeek, estadoLlamada)`:
- [ ] Si `estadoLlamada !== "completada"` (ej. `cortada` o `fallida`), **nunca** devuelve `Confirma`; retorna `{ resultadoFirme: "SinContacto", motivo: "llamada_incompleta" }`.
- [ ] Si `identidadVerificada` es `"tercero"` o `"fallida"`, **nunca** confirma; retorna `{ resultadoFirme: "SinContacto", motivo: "identidad_no_verificada" }`.
- [ ] Si `propuestaAgente.resultado === "Confirma"` pero `extraccionDeepSeek.asistencia === "no_confirma" | "posterga" | "rechaza" | "ambiguo"` o `extraccionDeepSeek.repeticionIndicacionOk === false`, **nunca** confirma; retorna `{ resultadoFirme: "Alerta", requiereRevisionHumana: true, motivo: "discrepancia_propuesta_extractor" }`.
- [ ] Solo devuelve `resultadoFirme: "Confirma"` cuando: llamada completa + identidad paciente/representante verificada + coincidencia exacta entre propuesta y extracción Zod + `repeticionIndicacionOk === true`.

---

## 5. Suite de tests Vitest (`src/domain/__tests__/`)

Crea y ejecuta los siguientes tests unitarios antes de pasar a la Fase 3:

- [ ] `preflightLinter.test.ts`: carga `docs/data/tabla_quirurgica_demo.json`, ejecuta `auditarTablaQuirurgica` sobre las **21 cirugías** y verifica que cada `Q01-01`..`Q06-02` produzca exactamente sus `alertas_preflight_esperadas` (incluida `Q03-03` con `edad: 16` → `MENOR_SIN_REPRESENTANTE`, `Q03-02` → `LATERALIDAD_CRUZADA`, `Q05-02/03/04` → `HOSP_SIN_SALA_CAMA`, y `Q06-01` → `FUERA_DE_TABLA`).
- [ ] `originRouter.test.ts`: verifica que `13` cirugías salen como `HOSPITALIZADO` (`permiteLlamadaTelefonica: false`) y `8` como `L.E.Q.` (`permiteLlamadaTelefonica: true`, con `Q02-04` y `Q04-03` en `fast_track`).
- [ ] `replacementRules.test.ts`: verifica `CAND-01` y `CAND-02` como `elegible: true`, y `CAND-03` y `CAND-04` como `elegible: false` con motivo de descarte no vacío.
- [ ] `callValidator.test.ts`: verifica `RNF-01` con 6 casos borde (llamada cortada, tercero no autorizado, respuesta ambigua *"creo que sí pero no sé el ayuno"*, negativa, discrepancia propuesta vs DeepSeek, y confirmación válida completa).

```bash
npm test
```
- [ ] **Criterio de salida:** 100% de los tests en `src/domain/__tests__/` en verde en `< 2 s`.

> **Siguiente paso:** Continúa con [03-voz-telefono-y-llm.md](03-voz-telefono-y-llm.md) para conectar ElevenLabs Agents + Twilio y DeepSeek V4.1 Flash.
