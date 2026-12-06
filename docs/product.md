# Pabellón Lleno — Demo de hackatón

Especificación funcional para construir y probar la demo local. El escenario usa datos quirúrgicos sintéticos y números de prueba autorizados. La [arquitectura de la demo](architecture.md) describe cómo ejecutarla.

## 1. Objetivo y límites

Confirmar una tabla quirúrgica por teléfono, detectar incidencias a tiempo y recuperar un cupo cuando corresponda. Una persona decide si mantener o suspender una cirugía y si aprueba un reemplazo. El agente aplica un guion de prueba y deriva preguntas clínicas, alertas y decisiones fuera de su alcance.

Coordinación abre el tablero en `localhost`, sin login, Clave Única, MFA ni perfiles de acceso. La comprobación verbal de identidad ficticia del paciente forma parte de la llamada. El tablero, la persistencia y las reglas corren en el equipo. La voz, el LLM y la conexión a la red telefónica requieren internet. El escenario prescinde de fichas reales, integraciones hospitalarias, mensajería, firmas institucionales y trámites de lista de espera.

## 2. Crear o importar la tabla

- **Crear tabla quirúrgica.** Desde el tablero se crea una tabla semanal o diaria vacía. Se agregan y editan filas con fecha, hora, pabellón o bloque, especialidad, duración, paciente y teléfono de prueba. La fecha, el lugar y las indicaciones del guion quedan visibles para revisar antes de iniciar las llamadas.
- **Importar archivos.** Cargar la tabla quirúrgica y la lista de pacientes preparados desde dos plantillas CSV. Mostrar filas válidas y errores por fila antes de confirmar la importación. Una fila inválida se corrige en el archivo y se vuelve a cargar. Importar dos veces el mismo archivo evita duplicar filas. Una tabla importada se puede editar igual que una creada en el tablero.
- **Lista de preparados.** Cada candidato trae datos de contacto de prueba, especialidad, bloques compatibles, duración, vigencia de su preparación, margen requerido, necesidades de cama o insumos, prioridad de prueba y condición de reserva. Los datos se pueden revisar en el tablero.
- **Revisar y guardar.** El tablero muestra las vistas semanal y diaria sobre los mismos datos. Coordinación revisa la tabla antes de lanzar llamadas y puede guardar la versión diaria revisada. El historial deja ver los cambios sin mantener copias editables en paralelo.

## 3. Flujo de coordinación

| Paso | Qué se demuestra |
|---|---|
| Preparar la jornada | Crear o importar la tabla y cargar los candidatos preparados. Revisar las filas y el guion de prueba antes de iniciar contactos. |
| Avisar y confirmar | Lanzar llamadas salientes desde una fila o para la jornada. Leer la tabla vigente antes de marcar. Informar automatización y grabación cuando aplique, comprobar dos datos ficticios de identidad y comunicar fecha, hora, lugar e indicaciones del guion. Pedir que la persona repita la indicación clave y registrar asistencia, ayuno, medicamentos y exámenes como datos reportados. El aviso y la confirmación pueden ir en la misma llamada. |
| Reintentar y derivar | Si no contesta, está ocupado o se corta la conversación antes de obtener un resultado, agendar el siguiente intento dentro de la ventana local. Mostrar intentos, próxima llamada y hora de corte. Revisar alertas desde una bandeja y registrar las decisiones o devoluciones de llamada atendidas por coordinación. |
| Detectar el cupo en riesgo | Postergación explícita, suspensión decidida por coordinación o falta de confirmación al corte. Conservar al original asociado mientras se revisa el caso. La falta de contacto queda registrada como `No confirmado`. |
| Buscar y sondear | Filtrar candidatos por compatibilidad y preparación, mostrar los descartes y llamar en el orden de prioridad. Registrar disponibilidad condicionada, rechazo o falta de contacto. Explicar al candidato que el sondeo consulta disponibilidad, sin prometer la hora ni indicar preparación para esa cita. |
| Aprobar y citar | Coordinación revisa candidatos disponibles y decide mantener o aprobar el reemplazo y sus suplentes. Después de aprobar, citar por teléfono. Si vence el plazo de citación, ofrecer el cupo al siguiente suplente aprobado. Avisar al original del cambio sin revelar datos clínicos y dejarlo pendiente de reagendar. |
| Cerrar la jornada | Ver la tabla diaria actualizada, ratificar los cupos vigentes y llamar a quienes cambiaron. Marcar cada cirugía del escenario como realizada o suspendida y revisar los intentos, alertas, decisiones y cupos reasignados. |

### 3.1 Resultados de contacto

| Resultado | Acción |
|---|---|
| Confirma | Guarda los datos del guion y mantiene la asignación. |
| Posterga | Guarda que no puede asistir y la disponibilidad alternativa si la indica. Abre el cupo en riesgo. |
| Rechaza | Guarda la cita textual y deriva a revisión humana. La asignación cambia solo con una decisión posterior. |
| Sin contacto | Deja un intento visible y reintenta dentro de la ventana. Al corte, queda no confirmado. |
| Alerta | Registra el motivo y una cita textual. Coordinación decide mantener o suspender. |
| Riesgo grave | Señala revisión humana prioritaria en el tablero y corta el guion automático. El escenario usa texto de prueba. |

Un representante de prueba registrado puede responder. Un tercero no autorizado recibe solo una solicitud de contacto. Dudas clínicas, barreras de comunicación, identidad no verificada, negativa a continuar y aviso de fallecimiento pasan a revisión humana. Una llamada ambigua o incompleta nunca confirma por sí sola.

### 3.2 Orden y asignación

- La lista muestra el motivo de cada descarte. Se consideran especialidad y bloque, duración, preparación vigente, margen exigido y disponibilidad de cama o insumos según los datos del escenario. Entre elegibles rige la prioridad precargada y, en empate, el orden de la lista.
- El original puede confirmar o revertir la postergación antes de la aprobación. Si recupera su hora, se cierra el sondeo. Luego de aprobar el reemplazo, la reaparición del original se deriva a coordinación sin desplazar al candidato.
- Si el aprobado confirma la citación, se ratifica la asignación. Si declina o se agotan sus intentos y vence el plazo, se cierra su oferta antes de citar al siguiente suplente aprobado. Si se agotan los suplentes, coordinación decide si usa la reserva compatible. Solo una persona puede tener el cupo asignado a la vez y cada candidato puede tener un solo compromiso activo.
- El historial muestra llamadas, cambios de horarios, decisiones y motivos. El resumen de la jornada distingue confirmaciones, alertas, no confirmados y cupos reasignados. Una reasignación demuestra el cierre del flujo en el escenario.

## 4. Criterios de aceptación de la demo

1. Crear una tabla vacía, agregar y editar una cirugía, importar una tabla y una lista de preparados y verificar que persisten al cerrar y volver a abrir la aplicación. Una fila inválida aparece con su motivo y una recarga del mismo archivo no duplica filas.
2. Llamar por teléfono a un número de prueba y confirmar una cirugía. Repetir con un número ocupado o que no conteste, ver el intento y comprobar el reintento y el corte. Ver que una alerta aparece con su evidencia y se resuelve desde el tablero.
3. Marcar un cupo en riesgo, revisar los candidatos elegibles, sondearlos por teléfono y aprobar uno. Ver la citación y la tabla actualizada. Mostrar el avance al suplente cuando vence el plazo del aprobado.
4. Confirmar al paciente original antes de la aprobación en otra corrida. Comprobar que el sondeo se cierra y que una aprobación repetida o sobre un cupo ya resuelto no duplica asignaciones.
5. Abrir el tablero en `localhost` sin login y ejecutar el flujo sin publicar el servidor. Usar ElevenLabs para la voz y DeepSeek V4.1 Flash 1017 vía Mistral durante la conversación.

### 4.1 Pruebas técnicas registradas

| Prueba | Umbral | Estado |
|---|---|---|
| EXP-004 / H-007 | 4 de 5 llamadas de prueba a integrantes del equipo, con identidad, asistencia, ayuno, medicamentos y exámenes bien registrados en la primera hora de construcción. | Pendiente |
| EXP-005 / H-008 | 5 recorridos completos seguidos y 3 de 3 casos de reintento, doble aprobación y aceptación simultánea sin duplicados contra el backend local. | Pendiente |

Consultar el [registro de experimentos](discovery/experimentos.csv), el [contexto del problema](problem-research.md) y la [especificación histórica v2](https://github.com/ba-hc/hackinfrafuturo/blob/36a6215deb087cfa4587a9e19131ac4252cbc2fb/docs/spec/especificacion_sistema.md).
