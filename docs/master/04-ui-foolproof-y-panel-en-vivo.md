# Fase 4 — UI Clínica Foolproof y Panel del Agente en Vivo

> **Objetivo:** Construir las 4 vistas en Next.js + Tailwind con lenguaje humano clínico, separación visual inequívoca entre `HOSPITALIZADO` y `L.E.Q.`, y visibilidad en tiempo real de lo que está haciendo el agente de voz.

Referencia visual obligatoria: [ui-system.md](../design/ui-system.md).

---

## 1. Tokens Tailwind y regla estricta WCAG AA

Configura estos tokens en `src/app/globals.css` (o `tailwind.config.ts`) desde el primer minuto:

| Token | Hex | Uso permitido |
|---|---|---|
| `aqua-splash` | `#85CED1` | Encabezados suaves, badges de identidad clínica, indicador de agente activo. **Texto encima: SIEMPRE `#182C2E` (NUNCA `#FFFFFF`).** |
| `crema-base` | `#FAF8F3` | Fondo principal (`body`) para evitar deslumbramiento. |
| `crema-panel` | `#F3EFE6` | Barra lateral, cabeceras de tabla, agrupadores. |
| `superficie` | `#FFFFFF` | Tarjetas, filas de tabla quirúrgica, modales. |
| `borde-calido` | `#E6E0D4` | Bordes de `1px` entre tarjetas y filas. |
| `cta-teal` | `#1F6E73` | Botones primarios (*Publicar tabla*, *Llamar ahora*, *Aprobar reemplazo 1 clic*) con texto `#FFFFFF`. |
| `texto-pizarra` | `#182C2E` | Tipografía principal, horas quirúrgicas y texto sobre `#85CED1`. |
| Semánticos | `#1D7A42` / `#E5F6EA` (OK) · `#B4690E` / `#FFF5E4` (Alerta) · `#C84343` / `#FDECEC` (Crítico) | Badges y alertas clínicas. |

### Regla de lenguaje clínico + toggle `"Vista técnica"`

- [ ] Por defecto, toda la interfaz habla en **lenguaje humano de pabellón** (ej. *"Falta cama asignada"*, *"Lado derecho/izquierdo no coincide"*, *"Llamando al paciente..."*, *"Esperando aprobación de Jefatura"*).
- [ ] Agregar en la barra superior un toggle discreto **`Vista técnica`**: cuando está activo, muestra debajo de cada etiqueta su código FONASA, ID técnico (`Q03-02`), regla del linter (`LATERALIDAD_CRUZADA`), `idempotencyKey` y latencia de DeepSeek (`ms`).

---

## 2. Las 4 vistas en Next.js App Router

### Vista 1: `Tabla del día` (`/`)
- [ ] **Banner de Revisión Previa (*Pre-flight*):** resume en 1 línea cuántas alertas bloqueantes y de advertencia quedan, con botón directo a corregir en `Armar tabla`.
- [ ] **Grilla de quirófanos `Q01`–`Q06`:** tarjetas por pabellón ordenadas por hora (`08:00`, `10:00`, `11:30`, `14:00`), mostrando hora, glosa amigable, badge `HOSPITALIZADO` vs `L.E.Q.` y badge `Fuera de tabla` (`Q06-01`).
- [ ] **Indicador vivo del agente:** si hay una llamada en curso, muestra un pill animado en `#85CED1` con texto `#182C2E` (`"Agente llamando a Q02-04..."`) enlazado a `Agente en vivo`.

### Vista 2: `Armar tabla` (`/armar-tabla`)
- [ ] **Constructor fila a fila (`RF-01d`):** permite editar directamente lateralidad, `SALA-CAMA`, fluoroscopía, proveedores externos, cambio de anestesista y marcar `Fuera de tabla` (además de botón *"Cargar JSON demo"*).
- [ ] **Revisión en vivo:** cada cambio llama a `PATCH /api/tablas/[id]/cirugias/[cid]` y actualiza el panel lateral de alertas del *Pre-flight Linter* al instante.
- [ ] **Bloqueo de guardado/publicación:** mientras exista cualquier alerta `bloqueante` (como `LATERALIDAD_CRUZADA` en `Q03-02`, `MENOR_SIN_REPRESENTANTE` en `Q03-03` o `HOSP_SIN_SALA_CAMA` en `Q05`), el botón **`Publicar tabla`** permanece deshabilitado con mensaje claro indicando qué fila corregir.

### Vista 3: `Agente en vivo` (`/agente`)
- [ ] **Dos carriles físicamente separados (`RF-01c`):**
  - **Columna izquierda — Cola Domicilio (`L.E.Q.`, `8/21`):** lista priorizada (`fast_track` primero), campo opcional para ingresar el teléfono real de prueba en vivo (`DEMO_PRESENTER_PHONE`) y botón **`Llamar ahora`** (`#1F6E73`).
  - **Columna derecha — Checklist Hospitalizados (`13/21`):** **sin botón de llamar** (imposible disparar llamada por error); solo casillas de verificación intrahospitalaria (cama lista, ayuno en piso, consentimiento).
- [ ] **Monitor en vivo (conectado a `GET /api/agente/stream`):**
  - Muestra paso a paso qué está haciendo el agente en este segundo:
    1. `Marcando vía Twilio...` (`agente_llamando`)
    2. `Verificando identidad...` (`herramienta_ejecutada: verificar_identidad`)
    3. `Leyendo indicaciones / escuchando respuesta...` (`transcripcion_parcial`)
    4. `Alerta clínica detectada` (`alerta_creada`) o `Extracción DeepSeek + Zod lista` (`resultado_verificado`)
    5. **Estado destacado cuando espera decisión humana:** tarjeta en `#FFF5E4` (*"El agente propuso Posterga — Esperando aprobación humana en Alertas y reemplazos"*).

### Vista 4: `Alertas y reemplazos` (`/reemplazos`)
- [ ] **Selector de rol simulado en cabecera:** `Enfermería` | `Anestesia` | `Jefatura de Pabellón` (para demostrar autoridad de cierre).
- [ ] **Bandeja de alertas abiertas:** muestra cita textual del paciente, regla activada y botones **`Mantener en tabla`** / **`Suspender y abrir cupo`** según el rol decisor.
- [ ] **Candidatos compatibles para cupos en riesgo (`RF-21`):**
  - Muestra primero los candidatos elegibles (`CAND-01`, `CAND-02`) con su duración FONASA e insumo compatible.
  - Muestra debajo en bloque colapsable/atenuado los descartados (`CAND-03`, `CAND-04`) con el **motivo exacto de descarte transparente**.
  - Botón **`Aprobar y citar en 1 clic`** (`POST /api/propuestas/[id]/decision`) con estado de carga que previene doble clic y actualiza la tabla al instante.
- [ ] **Línea de tiempo auditable (`RF-36`, `RF-42`):** lista cronológica append-only de cada evento del cupo/cirugía (oculta detalles técnicos salvo que se active `"Vista técnica"`).

---

## 3. Verificación rápida de UI

- [ ] Comprobar que ningún texto blanco (`#FFFFFF`) aparece sobre `#85CED1`.
- [ ] Comprobar que ningún paciente `HOSPITALIZADO` tiene botón de llamada telefónica en ninguna vista.
- [ ] Comprobar que al corregir `Q03-02`, `Q03-03` y `Q05-02/03/04` en `Armar tabla`, el botón **`Publicar tabla`** se habilita inmediatamente.

> **Siguiente paso:** Continúa con [05-verificacion-y-demo.md](05-verificacion-y-demo.md) para ejecutar `EXP-005` y ensayar el pitch de 3 minutos.
