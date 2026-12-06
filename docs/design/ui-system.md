# Pabellón Lleno — Sistema de Diseño UI Clínico

**Propósito:** definir una interfaz clínica **amigable, cálida y altamente legible** para personal de pabellón (enfermería prequirúrgica, coordinación y jefatura), reduciendo la fatiga visual en turnos tempranos (`07:30`–`08:00`) y haciendo evidentes los riesgos operativos sin ruido visual.

Ver alcance funcional en [product.md](../product.md), dataset sintético en [tabla_quirurgica_demo.json](../data/tabla_quirurgica_demo.json) y flujo MVP en [mvp-workflow.svg](../diagrams/mvp-workflow.svg).

---

## 1. Paleta de color y tokens

| Rol | Nombre / Uso | Hex | Regla de aplicación |
|---|---|---|---|
| **Primario** | **PANTONE 14-4812 Aqua Splash** | `#85CED1` | Encabezados suaves, badges de identidad clínica, indicadores activos y acentos de calma hospitalaria. |
| **Fondo base** | **Blanco hueso / Crema cálido** | `#FAF8F3` | Fondo principal de la aplicación; evita el deslumbramiento del blanco puro en jornadas largas. |
| **Fondo secundario** | **Crema tenue** | `#F3EFE6` | Barras laterales, cabeceras de tabla y agrupadores de sección. |
| **Superficies** | **Blanco puro** | `#FFFFFF` | Tarjetas, filas de tabla quirúrgica, modales y paneles de detalle. |
| **Bordes** | **Borde cálido** | `#E6E0D4` | Divisores sutiles de 1 px entre tarjetas, celdas y controles. |
| **Acento CTA** | **Teal clínico accesible** | `#1F6E73` | Botones primarios (*Publicar tabla*, *Llamar ahora*, *Aprobar reemplazo 1 clic*), enlaces activos y foco de teclado. |
| **Texto principal** | **Pizarra clínica profunda** | `#182C2E` | Tipografía principal, cifras, horas quirúrgicas y texto sobre `#85CED1`. |

### Estados semánticos clínicos

| Estado | Texto / Ícono | Fondo suave | Uso en pabellón |
|---|---|---|---|
| **Confirmado / OK** | `#1D7A42` | `#E5F6EA` | Paciente `L.E.Q.` confirmado, `Pre-flight` aprobado, checklist hospitalizado completo. |
| **Alerta / Atención** | `#B4690E` | `#FFF5E4` | Cambio de anestesista (`12:00`), caja externa pendiente, `Sin contacto` al corte, `Fuera de tabla`. |
| **Crítico / Bloqueante** | `#C84343` | `#FDECEC` | Lateralidad cruzada (`DERECHO` vs `IZQUIERDO`), menor de 18 años (`< 18`) sin representante, `HOSPITALIZADO` sin `SALA-CAMA`, colisión de fluoroscopía. |

> **Regla estricta de contraste WCAG AA:**
> **NUNCA** colocar texto blanco (`#FFFFFF`) sobre **PANTONE 14-4812 Aqua Splash (`#85CED1`)** (contraste insuficiente).
> - Sobre `#85CED1`, usar siempre texto **`#182C2E`**.
> - Cuando se requiera texto blanco (`#FFFFFF`) en un botón o badge de acción, usar siempre el acento CTA **`#1F6E73`** (o los tonos oscuros de estado `#1D7A42`, `#B4690E`, `#C84343`).

---

## 2. Galería de vistas clave

Las **4 vistas** comparten la misma barra lateral de navegación, el mismo logotipo clínico y dos principios transversales de seguridad y claridad:
- **Lenguaje clínico humano + toggle discreto `"Vista técnica"`:** la interfaz principal habla en español clínico claro (sin jerga técnica innecesaria), mientras que un selector discreto permite mostrar IDs internos, payloads JSON y trazas técnicas cuando se requiera.
- **Guardado bloqueado con candado (fool-proof):** ante una alerta crítica de lateralidad incompatible (`DERECHO` vs `IZQUIERDO`), el botón de guardado/publicación queda **bloqueado con candado** hasta corregir la inconsistencia.

### Vista 1 — Tablero de Tabla Quirúrgica y Pre-flight
Vista principal de coordinación: resume alertas del *Pre-flight Linter*, separa automáticamente los pacientes `HOSPITALIZADO` (checklist intrahospitalario, cero llamadas) de los `L.E.Q.` domicilio (cola de llamadas reales) y muestra el estado por quirófano (`Q01`–`Q06`).

![Tablero de Tabla Quirúrgica y Pre-flight](ui-dashboard-tabla.png)

### Vista 2 — Constructor de Tabla Quirúrgica
Editor fila a fila dentro de la misma plataforma (`RF-01d`) con soporte de `Fuera de tabla` e importación JSON/CSV (`RF-01`). Ejecuta el *Pre-flight Linter* (`RF-01b`) en vivo mientras se editan lateralidad, `SALA-CAMA`, fluoroscopía, cajas/consignación y representante legal; **bloquea el guardado con candado** si existe lateralidad crítica incompatible.

![Constructor de Tabla Quirúrgica](ui-constructor-tabla.png)

### Vista 3 — Monitor del Agente en Vivo
Pantalla de supervisión en tiempo real (`HU-19`): muestra qué paciente está llamando el agente (**Twilio + ElevenLabs Agents**), la transcripción en vivo de lo que responde, el estado de verificación de identidad y la acción segura que propone (**DeepSeek V4.1 Flash + Zod**) antes de tocar cualquier estado en la tabla.

![Monitor del Agente en Vivo](ui-agente-en-vivo.png)

### Vista 4 — Decisión Clínica y Reemplazo 1 Clic
Consola operativa para revisar alertas clínicas y resultados de llamada con cita textual, ejecutar la aprobación y citación de reemplazo compatible en **1 clic** (transacción atómica en Postgres) y auditar la línea de tiempo del cupo.

![Decisión Clínica y Reemplazo 1 Clic](ui-llamada-reemplazo.png)

---

## 3. Criterios de simplicidad operativa para personal de pabellón

1. **Separación visual inequívoca (`HOSPITALIZADO` vs `L.E.Q.`):** las pestañas y badges impiden disparar por error una llamada telefónica a un paciente hospitalizado; su seguimiento ocurre en un checklist intrahospitalario dedicado.
2. **Pre-flight accionable, no decorativo:** cada alerta bloqueante o de advertencia enlaza directo a la fila culpable en el Constructor para corregirla en segundos antes de publicar.
3. **Acciones frecuentes en 1 clic:** *Validar Pre-flight*, *Disparar llamada*, *Marcar checklist* y *Aprobar reemplazo compatible* están visibles sin submenús profundos.
4. **Jerarquía de lectura rápida:** hora de pabellón, código/nombre de cirugía, lateralidad y estado de confirmación destacan por encima de metadatos administrativos.
5. **Trazabilidad sin fricción:** cada aprobación o cambio de estado registra automáticamente su evento en la bitácora append-only sin pedir formularios redundantes.
