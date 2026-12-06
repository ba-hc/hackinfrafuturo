# TPL-014 — Guion de entrevista de descubrimiento (Mom Test)

**Proyecto:** Pabellón Lleno · **Versión:** v1 · **Fecha:** 2026-12-05 · **Responsable:** equipo (por asignar)

> **Para qué sirve:** Obtener hechos del pasado sobre el problema, sin vender ni pedir opinión sobre la idea.
> **Cuándo NO usarla:** En una reunión comercial con un comprador que ya reconoce el problema y pide propuesta.

**Gate:** G1 · **Alimenta:** `entrevistas.csv`, `evidencias.csv`

## Para esta noche

**Hipótesis que pone a prueba:** H-001, H-002, H-003, H-004, H-005, H-011
**A quién:** personas que trabajaron con la tabla quirúrgica de un hospital público en el último mes: enfermería de pabellón, gestión de casos o de lista de espera, anestesia, cirugía, jefatura de pabellón. Una clínica privada sirve como contraste, registrada aparte. No cuenta gente de salud sin contacto con pabellón ni otros participantes del evento.
**Duración:** 15 a 20 minutos, por teléfono o audio · **Meta:** 3 a 5 conversaciones antes de las 10:00 del domingo.

**Mensaje para pedir la conversación (copiar y enviar):**
> Hola. Estoy en una hackatón investigando cómo se coordina la tabla quirúrgica en los días previos a operar. ¿Tienes 15 minutos hoy para contarme cómo fue la última suspensión que te tocó? No vendo nada y no anoto nombres ni datos de pacientes.

**Apertura y consentimiento (leer tal cual):** "Estoy investigando cómo se preparan hoy las cirugías programadas en los días previos. Tomaré notas sin tu nombre, sin el nombre del hospital y sin datos de pacientes, solo para este trabajo; puedes pedirme que las borre cuando quieras. ¿Te parece bien?" → si dice sí, `consentimiento=si`.

| Bloque | Preguntas (hechos y pasado) | Hipótesis |
|---|---|---|
| Contexto | ¿Cómo se arma y se confirma la tabla de una semana normal? ¿Dónde vive: sistema, planilla o pizarra? ¿Quién participa? La tabla de esta semana, ¿cuántos días antes quedó publicada? | H-004, H-005 |
| Última vez | Cuéntame la última cirugía que se suspendió en tu pabellón. ¿Qué pasó, paso a paso? ¿Cuándo se supo? | H-001 |
| Cuándo se supo | ¿Cuándo se enteró el equipo de esa causa? ¿Había algún registro o aviso antes? ¿Dónde estaba? | H-001, H-004 |
| El cupo | ¿Qué pasó con ese cupo? ¿Entró otra persona? ¿Quién la eligió y cómo? | H-002, H-011 |
| El reemplazo | La última vez que sí lograron rellenar un cupo caído, ¿de dónde salió el paciente y qué tenía listo (exámenes, evaluación de anestesia)? ¿Tienen hoy una lista de reserva o de llamado rápido, y quién la arma? | H-003 |
| Alternativa | ¿Quién llama a los pacientes antes de operar, cuántos días antes y qué les pregunta? ¿Cuánto tiempo le tomó la semana pasada? | H-001, H-005 |
| Frecuencia | La semana pasada, ¿cuántas cirugías se cayeron en tu pabellón y por qué cada una? | H-006 |
| El paciente suspendido | A la persona de esa última suspensión, ¿cuándo se la reprogramó? | H-002 (EV-004) |
| Intentos previos | ¿Han probado algo para esto: recordatorios, WhatsApp, call center, unidad prequirúrgica? ¿Qué pasó? | H-009 |
| Decisión | La última vez que cambió una herramienta o un proceso en pabellón, ¿quién lo aprobó y cómo se compró? | H-005, H-012 |
| Cierre | ¿Con quién más debería hablar? ¿Me mostrarías la tabla de una semana con los datos tapados? | — |

*Prohibidas antes del cierre: "¿Usarías…?", "¿Te serviría…?", "¿Confiarías en un asistente que…?". La quinta pregunta del documento de respaldo ("¿qué tendría que pasar para que confiaras en un asistente que hace esas llamadas?") es hipotética: si se hace, va después del cierre y se anota como opinión, no como evidencia.*

## Criterio fijado antes de llamar

| Experimento | Lo que cuenta | Umbral | Si no se cumple |
|---|---|---|---|
| EXP-001 (H-001) | relata una suspensión del último mes por una causa que se podía saber 72 h antes | al menos 2 de 3, 3 de 4 o 3 de 5 | el problema en terreno es otro (equipo quirúrgico, tabla): se replantea el foco |
| EXP-002 (H-002) | dice que el último cupo caído quedó vacío | al menos 2 de 3, 3 de 4 o 3 de 5 | el reemplazo deja de ser el centro del pitch |
| EXP-003 (H-003) | confirma que hay pacientes con preoperatorio vigente llamables con 24 a 48 h | al menos 2 de 3, 3 de 4 o 3 de 5 | el reemplazo se presenta como hipótesis, no como promesa |
| EXP-006 (H-005) | nombra un rol que aprobó la última herramienta o cambio de proceso | al menos 1 de las personas entrevistadas | el lunes no hay a quién pedirle la prueba: primero encontrar al sponsor |

No se cambia el umbral después de ver las respuestas. Lo desfavorable también se registra.

## Qué traer de vuelta

- Hechos con número y denominador ("3 de 12 la semana pasada"), no impresiones.
- Citas de 15 palabras o menos.
- Contradicciones entre personas o entre lo que dicen y las cifras del Minsal.
- Quién decide y cómo se compró lo último.
- Sin nombre, teléfono, RUT, nombre del hospital ni datos de pacientes.

**Registro (una fila por persona):**
```
py -3 <skill>/scripts/expediente.py add entrevistas --dir pabellon_lleno segmento="hospital público de alta complejidad" rol="enfermería de pabellón" situacion="última suspensión: …" hecho_o_cita_breve="…" alternativa="…" contradiccion="…" consentimiento=si
```
Después, una evidencia por hallazgo (`add evidencias tipo=primaria hypothesis_id=H-00X afirmacion=… fuente_url_o_ruta=ENT-00X resultado=a-favor|en-contra`) y el resultado en `update experimentos EXP-00X resultado=…`.

## Decisión

Criterio fijado antes: tabla de arriba · Resultado: pendiente · Decisión: pendiente (Go / Hold / Recycle / Kill) · Próxima acción: 3 a 5 conversaciones, equipo, domingo 2026-12-06 antes de las 10:00.
