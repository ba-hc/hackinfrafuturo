# Pabellón Lleno — Lean Canvas v1.0

**Estado:** v1.0 consolidado · 2026-12-05. Ver [Carpeta Maestro de Ejecución](master/README.md), definición funcional en [product.md](product.md), arquitectura en [architecture.md](architecture.md) y diseño clínico en [ui-system.md](design/ui-system.md).

## Estrategia de entrada (Segmento resuelto)

**Núcleo Común → Piloto CMA Privada → Escala Hospital Público**

1. **Núcleo Común:** Constructor de tabla + *Pre-flight Linter* + llamadas telefónicas reales (**Twilio + ElevenLabs Agents**) + extracción (**DeepSeek V4.1 Flash + Zod**) + Monitor en Vivo + panel clínico (`PANTONE 14-4812` / `Crema`) + bitácora append-only.
2. **Etapa 1 — Piloto en CMA privada:** ciclos cortos para validar prevención de suspensiones, voz e insumos; el cupo pertenece al cirujano tratante sin reglas de lista única pública.
3. **Etapa 2 — Escala a Hospital Público:** activa gobernanza Minsal, prioridad oficial, separación `HOSPITALIZADO` vs `L.E.Q.`, resguardo NT 118 / GES y anti-salto de orden (escenario demostrado en `[D0]` con [tabla_quirurgica_demo.json](data/tabla_quirurgica_demo.json)).

---

## Lean Canvas (lectura en 1 minuto)

| Bloque | Definición ejecutiva |
|---|---|
| **1. Problema** | • **Cupos vacíos tardíos:** pacientes `L.E.Q.` que no asisten, no suspenden fármacos o llegan sin exámenes/acompañante.<br>• **Errores ocultos antes de operar (`EV-036`):** lateralidad cruzada, `HOSPITALIZADO` sin `SALA-CAMA`, choques de fluoroscopía, cajas externas y cambios de turno detectados tarde.<br>• **Llamadas manuales sin trazabilidad:** enfermería llama a ciegas sin separar `HOSPITALIZADO` de `L.E.Q.`.<br>• **Lección clave (`EV-007`):** un checklist telefónico solo no reduce suspensiones; se requiere **validación previa (Pre-flight)** + **reemplazo activo compatible**. |
| **2. Segmentos de clientes** | • **Adoptante inicial (Etapa 1):** Clínicas y Centros de Cirugía Mayor Ambulatoria (CMA) privados en Chile.<br>• **Escala institucional (Etapa 2):** Hospitales públicos de la red asistencial (Glosa 06 Q2 2026 `EV-035`, Minsal / NT 118 / GES).<br>• **Usuarios diarios:** Enfermería prequirúrgica, coordinación, anestesia y jefatura de pabellón. |
| **3. Propuesta de valor única** | **«De tabla con errores ocultos a pabellón confirmado y recuperable en 1 clic»:** detectamos fallas antes de publicar, evitamos llamar a hospitalizados, confirmamos a domicilio por teléfono con voz IA supervisada en vivo y proponemos reemplazos compatibles con trazabilidad total. |
| **4. Solución (MVP `[D0]` / `[D1]`)** | • **Constructor + Pre-flight (`RF-01b`, `RF-01d`):** detecta lateralidad cruzada, alergias/RAM, aislamiento 1er turno, menor de 18 años (`< 18`) sin representante, `HOSPITALIZADO` sin cama, fluoroscopía, cajas y cambios de turno.<br>• **Ruteo por origen (`RF-01c`):** `HOSPITALIZADO` (`13/21`) → checklist interno sin llamadas (y evento `Fuera de tabla` en `Q06-01` abre cupo en riesgo directo); `L.E.Q.` (`8/21`) → llamada telefónica real.<br>• **Voz real + Monitor en Vivo (`HU-19`):** **Twilio + ElevenLabs Agents** + **DeepSeek V4.1 Flash + Zod** (`< 1,5 s`), supervisado en tiempo real desde el panel.<br>• **Reemplazo 1 clic + Bitácora:** filtro compatible (recursos, caja estéril, duración FONASA) con transacción segura y registro append-only. |
| **5. Canales** | • **Etapa 1 (CMA privada):** venta directa B2B a gerencia médica y jefaturas de pabellón con piloto de 4–6 semanas.<br>• **Etapa 2 (Hospital público):** compra pública tras piloto validado, alineada a metas de resolución quirúrgica (`EV-035`). |
| **6. Flujos de ingresos** | • **CMA privada:** suscripción SaaS mensual por pabellón activo + consumo de minutos telefónicos.<br>• **Hospital público:** licenciamiento institucional anual + bolsa de minutos/integración en `[P]`/`[H]`. *(Precios por validar en piloto).* |
| **7. Estructura de costos** | • Telefonía (**Twilio**) y agente de voz (**ElevenLabs Agents**).<br>• Inferencia LLM (**DeepSeek V4.1 Flash**) para extracción estructurada.<br>• Infraestructura cloud, almacenamiento seguro y soporte clínico. |
| **8. Métricas clave** | • **Pre-flight:** errores críticos bloqueados y corregidos antes de publicar.<br>• **Contacto (`EXP-004`):** llamadas completadas con extracción válida (`>= 4/5`) y latencia `< 1,5 s`.<br>• **Operación:** cupos en riesgo detectados `>= 24 h` antes, horas de enfermería ahorradas y horas de pabellón recuperadas (`RF-44`, `RF-45`).<br>• **Resguardo (`RF-46`):** salidas sin aprobación humana = `0`. |
| **9. Ventaja injusta** | • **Nacido de tabla real chilena (`EV-036`):** reglas de *Pre-flight* y ruteo `HOSPITALIZADO` vs `L.E.Q.` ajustadas a pabellones y códigos FONASA reales.<br>• **Gobernanza clínica desde el día 1:** el agente nunca decide aptitud ni salta la fila; toda decisión crítica queda en personas autorizadas con bitácora auditable. |

---

## Riesgos y supuestos críticos por validar

1. **Reducción real de suspensiones (`EV-007`):** validar en piloto que *Pre-flight + confirmación + reemplazo* supera el efecto nulo de un checklist aislado.
2. **Candidatos preparados (`H-003`):** confirmar que existen pacientes listos y con caja estéril compatible para rellenar cupos con `>= 24 h` de aviso.
3. **Encaje regulatorio (`H-010`, `H-011`):** confirmar con asesoría legal que el soporte operacional no es dispositivo médico y que el orden de reemplazo con aprobación humana cumple normativa.
