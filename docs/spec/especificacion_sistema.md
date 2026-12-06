# Pabellón Lleno: especificación del sistema

**Estado:** propuesta, por confirmar. Fecha: 2026-12-05. Versión 2, corregida tras una revisión independiente.
**Qué es:** agentes de voz que confirman cada cirugía programada en un hospital público y, cuando un cupo se cae, consiguen un reemplazo listo antes de que el pabellón quede vacío.
**Para quién es este documento:** el equipo que lo va a construir y quien tenga que evaluarlo en el hospital.
**Diagramas:** `flujo_definitivo.png` y `arquitectura.png`, en esta misma carpeta.

Marcas de alcance: **[D]** demo de la hackatón, **[P]** piloto en un hospital, **[H]** hoja de ruta.
Las referencias EV-, R- y H- apuntan a `registros/`, en esta misma carpeta. Las metas numéricas son propuestas del equipo, no mediciones.

Supone:
- El hospital tiene reunión de tabla semanal y diaria, como pide la orientación del Minsal (EV-021). No se ha confirmado con ningún hospital.
- La tabla y la lista de pacientes preparados se pueden cargar por archivo; en el piloto no hay conexión con el sistema del hospital.
- Existe un protocolo preoperatorio escrito, aprobado por anestesia, que el agente puede leer tal cual.
- El hospital tiene un criterio de priorización vigente que se puede escribir como regla.
- Hay pacientes preparados suficientes para reemplazar (H-003, sin validar).

---

## 1. Actores

| Actor | Qué hace en el sistema |
|---|---|
| **Paciente** | Recibe las llamadas, confirma, posterga o avisa un problema. Puede devolver la llamada. |
| **Representante o cuidador** | Responde por un menor o una persona dependiente, si está registrado como tal. |
| **Tercero que contesta** | Cualquier otra persona. No recibe datos y no puede cambiar nada. |
| **Jefatura de pabellón** | Aprueba la tabla semanal y la diaria, y registra las decisiones de la reunión. Segunda firma en un salto de orden. |
| **Jefatura de especialidad** | Propone pacientes y reemplazos de su especialidad. Primera firma en un salto de orden. |
| **Enfermería de la unidad prequirúrgica** | Resuelve las alertas que el protocolo le asigna, hace las llamadas que la norma reserva a una persona, prepara la tabla. |
| **Anestesia** | Decide las alertas clínicas y aprueba el protocolo preoperatorio. |
| **Supervisora de pabellón** | Recibe los avisos de la primera cirugía del día y la lista manual si el sistema cae. |
| **Gestión de lista de espera** | Revisa el respaldo y firma las salidas de lista. |
| **Subdirección médica** | Aprobación adicional cuando un salto de orden favorece a un funcionario o a su familiar (propuesta). |
| **Administrador técnico** | Opera la plataforma. No ve audios ni datos de pacientes. |
| **Auditor** | Lee todo, no cambia nada. |
| **Agente de voz** | Llama, conversa según el guion y propone el resultado. |
| **Orquestador** | Código sin modelo. Decide qué llamada toca, aplica reglas y cambia estados. |
| **Verificador** | Segundo modelo que revisa cada llamada después de terminada. No frena nada. |

Sistemas externos: telefonía, proveedor de voz, proveedor del modelo de lenguaje, mensajería (SMS o WhatsApp), sistema del hospital (tabla y lista de espera), Registro Civil (estado vital).

---

## 2. Flujo definitivo

### 2.1 Etapas

| # | Cuándo | Qué pasa | Quién | Alcance |
|---|---|---|---|---|
| E0 | Continuo | **Lista al día.** Contacto periódico con quienes esperan: teléfonos, estado vital, «¿sigue necesitando la cirugía?», si acepta aviso corto y horarios de tarde o sábado. | Agente | [H] |
| E1 | 30 a 60 días antes | **Preparación por vencer.** Aviso a pacientes con exámenes o pases por vencer o pendientes. | Agente | [H] |
| E2 | 8 a 12 días antes | **Llamada previa a la tabla.** A los candidatos: disponibilidad esa semana, exámenes, remedios, acompañante y transporte. Sale con más días de margen que la suspensión de remedios más larga del protocolo (7 días). Lo que falla va a quien corresponda con tiempo para resolverlo. | Agente; una persona resuelve | [P] |
| E3 | Jueves | **Reunión de tabla semanal.** Aprueba la tabla, la reserva del mismo día (máximo 10 %) y el protocolo y guiones vigentes. | Jefatura de pabellón | [D] simulada |
| E4 | Jueves y viernes | **Aviso e indicaciones.** El agente informa fecha, hora y lugar, lee las indicaciones del protocolo y pide al paciente que las repita. A la reserva le pregunta si acepta quedar en reserva. Si la cirugía es dentro de las próximas 72 horas hábiles, esta misma llamada vale como confirmación (E5). | Agente | [D] |
| E5 | 24 a 72 horas hábiles antes, siempre antes de la reunión diaria | **Llamada de confirmación.** Termina en uno de los seis resultados de 2.2. | Agente | [D] |
| E6 | Desde que un cupo queda en riesgo hasta la reunión diaria | **Cupo en riesgo.** El código arma la lista de candidatos en orden. El agente hace un sondeo condicionado («si se confirma el cupo, ¿podría operarse el jueves?»), sin indicar ayuno ni prometer el cupo. | Código y agente | [D] |
| E7 | Reunión diaria (24 a 48 horas antes) | **Aprobación caso a caso.** La reunión recibe: confirmados, no confirmados con sus intentos, alertas abiertas, y por cada cupo en riesgo los candidatos dispuestos, en orden. Decide si mantiene o reemplaza a cada no confirmado, y aprueba por cada cupo un reemplazo y sus suplentes. | Jefatura de pabellón registra | [D] simulada |
| E8 | Después de la reunión | **Citación y ratificación.** El agente cita al reemplazo aprobado; si no contesta dentro del plazo, sigue con el suplente. Además contacta a todos los pacientes de la tabla diaria definitiva: ratifica fecha, hora y lugar, y refuerza la indicación clave. Quien tuvo un cambio de hora o fue sacado de la tabla recibe siempre una llamada. | Agente | [D] |
| E9 | Desde la reunión diaria hasta la cirugía | **Cupo que se cae tarde.** Se usan, en este orden, los suplentes aprobados para ese cupo y la reserva del mismo día. Aviso inmediato a la jefatura de pabellón. Si se agotan, el sistema propone el siguiente candidato a la jefatura de especialidad. | Agente; jefatura si se agota lo aprobado | [P] |
| E10 | Víspera y mañana | **Primera cirugía.** Llamada al primer paciente de cada pabellón; si avisa atraso, alerta a la supervisora antes de las 8:00. | Agente | [H] |
| E11 | Después | **Cierre.** Se registra el resultado real. Al suspendido se le llama el mismo día para reagendar; la reserva no operada recibe aviso y prioridad la semana siguiente. | Agente; persona si hay advertencia formal | [P] |

### 2.2 Resultados de una llamada de confirmación

| Resultado | Qué hace el sistema | Persona |
|---|---|---|
| **Confirma** | Queda «confirmada por canal automático», a la espera de la tabla diaria. El paciente repite la indicación clave. | No |
| **Posterga** (no puede esa fecha) | Libera la hora, pregunta qué fechas le sirven y deja el caso para acordar fecha nueva. Cuenta la postergación como «informada por canal automático». | Sí, desde la segunda: la advertencia formal y lo que venga después lo hace una persona |
| **Rechaza** la cirugía | No registra rechazo. Deriva el caso con la cita textual. | Sí |
| **Sin contacto** al corte | Queda «no confirmado», con el registro de todos los intentos. Nunca «inasistente», «no contactable» ni salida de lista. | La reunión diaria decide si lo mantiene o lo reemplaza; GES siempre persona |
| **Alerta** (remedio no suspendido, fiebre, duda de ayuno, embarazo posible, sin acompañante) | No opina. Deriva con la cita textual al rol que el protocolo fija para ese tipo de alerta. | Sí: mantiene o suspende |
| **Riesgo grave** | Indica ir al servicio de urgencia más cercano y avisa de inmediato. | Aviso, no aprobación |

El «corte» es la hora límite antes de la reunión diaria. El resultado queda firme cuando la llamada termina completa y la revisión automática coincide con lo que propuso el agente (7.5); una llamada cortada se repite.

Situaciones de quien contesta, que cortan el guion normal:
- **Tercero no registrado:** no se entrega ningún dato, no se cambia nada, se pide un horario para ubicar al paciente.
- **Informan que falleció:** condolencias, se detienen todas las llamadas y el caso pasa a una persona. No se registra fallecimiento por un dicho telefónico.
- **No quiere hablar con una máquina o no acepta la grabación:** se deriva a una persona.
- **No se entiende** (ruido, idioma, hipoacusia) o respuesta ambigua: nunca cuenta como confirmación; se reintenta o se deriva.

### 2.3 Si el paciente original reaparece

1. **Antes de que la reunión apruebe un reemplazo:** recupera su hora con solo confirmar, o deshaciendo su postergación. El cupo vuelve a «ocupado» y a los sondeados se les avisa que no se abrió; conservan su lugar.
2. **Después de la aprobación:** la hora es del reemplazo. El original queda para reagendar con prioridad. Si no contestó, eso no cuenta como inasistencia ni como postergación.
3. **Aviso al original reemplazado sin contacto:** mensaje sin datos de salud que dice que su hora cambió y que llame antes de presentarse. Se le sigue llamando hasta la víspera.
4. **Riesgo que queda:** si igual llega, decide la jefatura de pabellón y queda registrado.

### 2.4 Dónde entra una persona

1. **Decisión clínica:** remedios, síntomas, pase de anestesia.
2. **Actos que quitan derechos:** salida de lista, advertencia formal de postergación, rechazo, todo lo de garantías GES. El agente arma el respaldo; la persona hace la llamada o firma.
3. **La tabla:** la reunión semanal aprueba tabla y reserva; la diaria aprueba reemplazos y suplentes. Son reuniones que ya existen.
4. **Saltar el orden:** dos firmas y motivo.

Todo lo demás es automático: llamar, reintentar, confirmar, liberar la hora, ordenar candidatos, sondear, citar al aprobado, pasar al suplente, activar la reserva aprobada, ratificar la tabla diaria, registrar y avisar.

### 2.5 Diagrama del flujo

```mermaid
flowchart TD
    E2["8 a 12 días antes: llamada previa a la tabla"] --> E3["Jueves: reunión semanal aprueba tabla, reserva y protocolo"]
    E3 --> E4["Aviso e indicaciones"]
    E4 --> E5["24 a 72 h antes: llamada de confirmación"]
    E5 -->|Confirma| C["Confirmada, espera tabla diaria"]
    E5 -->|Posterga| A["Cupo en riesgo"]
    E5 -->|Sin contacto| NC["No confirmado, con sus intentos"]
    E5 -->|Rechaza| P1["Una persona explica consecuencias"]
    E5 -->|Alerta| P2["Anestesia o enfermería, según el tipo"]
    E5 -->|Riesgo grave| U["Urgencias y aviso"]
    P2 -->|Mantiene| C
    P2 -->|Suspende| A
    NC --> A
    A --> O["Código ordena candidatos"]
    O --> S["Agente sondea disponibilidad condicionada"]
    S --> R["Reunión diaria: mantiene o reemplaza; aprueba reemplazo y suplentes"]
    C --> R
    R --> Z["Agente cita al reemplazo; si no contesta, sigue el suplente"]
    R --> T["Agente ratifica a todos los pacientes de la tabla diaria"]
    Z --> F["Día de la cirugía"]
    T --> F
    F -->|Cupo cae después de la reunión| V["Suplentes y reserva ya aprobados; aviso a jefatura"]
    F --> K["Cierre: resultado real, reagendar suspendidos, prioridad a la reserva no operada"]
```

### 2.6 Estados

Cirugía de un paciente:

```mermaid
stateDiagram-v2
    [*] --> Programada
    Programada --> EnContacto
    EnContacto --> ConfirmadaPorAgente
    EnContacto --> NoConfirmada
    EnContacto --> Postergada
    EnContacto --> RechazoDerivado
    EnContacto --> AlertaAbierta
    EnContacto --> LlamadasDetenidas
    AlertaAbierta --> ConfirmadaPorAgente: una persona mantiene
    AlertaAbierta --> Suspendida: una persona suspende
    NoConfirmada --> ConfirmadaPorAgente: el paciente llama antes de la aprobación
    NoConfirmada --> EnTablaDiaria: la reunión lo mantiene
    NoConfirmada --> Reemplazada: la reunión aprueba un reemplazo
    ConfirmadaPorAgente --> EnTablaDiaria: la reunión lo mantiene
    ConfirmadaPorAgente --> Suspendida: la reunión lo saca de la tabla
    EnTablaDiaria --> Ratificada
    EnTablaDiaria --> Suspendida
    Ratificada --> Operada
    Ratificada --> Suspendida
    RechazoDerivado --> CerradaPorPersona
    RechazoDerivado --> PorReagendar: una persona aclara que no era rechazo
    LlamadasDetenidas --> CerradaPorPersona
    LlamadasDetenidas --> Programada: una persona reanuda
    Postergada --> PorReagendar
    Suspendida --> PorReagendar
    Reemplazada --> PorReagendar
    Operada --> [*]
    PorReagendar --> [*]
    CerradaPorPersona --> [*]
```

- «Riesgo grave» abre una alerta con aviso inmediato; la cirugía sigue el camino de `AlertaAbierta`.
- `LlamadasDetenidas` cubre el aviso de fallecimiento y cualquier orden de no llamar.
- El reemplazo aprobado entra directo a `EnTablaDiaria`; la reserva activada, a `Ratificada`.
- `PorReagendar` termina esta programación; la siguiente empieza de nuevo en `Programada`.

Cupo:

```mermaid
stateDiagram-v2
    [*] --> Ocupado
    Ocupado --> EnRiesgo
    EnRiesgo --> EnSondeo
    EnRiesgo --> Ocupado: el original recupera su hora
    EnSondeo --> Propuesto: hay candidatos dispuestos
    EnSondeo --> SinCandidatos: nadie dispuesto
    EnSondeo --> Ocupado: el original recupera su hora
    Propuesto --> Aprobado: la reunión aprueba reemplazo y suplentes
    Propuesto --> Ocupado: la reunión mantiene al original
    Propuesto --> SinCandidatos: la reunión los rechaza
    Aprobado --> Citado: contesta el reemplazo o un suplente
    Aprobado --> SinCandidatos: nadie contesta en el plazo
    Citado --> EnRiesgoTardio: el citado se cae
    Ocupado --> EnRiesgoTardio: se cae después de la reunión
    EnRiesgoTardio --> Citado: suplente o reserva ya aprobados
    EnRiesgoTardio --> SinCandidatos
    SinCandidatos --> Citado: la jefatura aprueba la propuesta
    SinCandidatos --> Vacio
    Citado --> Operado
    Ocupado --> Operado
    Ocupado --> Anulado: el hospital cierra el bloque
    Operado --> [*]
    Vacio --> [*]
    Anulado --> [*]
```

`Vacio` es el cupo perdido: es lo que el sistema quiere llevar a cero y lo que se cuenta en el embudo (RF-45).

---

## 3. Reglas de negocio

La columna «Tipo» separa lo que dice una norma leída de lo que es decisión nuestra. Las decisiones propias falta validarlas con el hospital.

| # | Regla | Tipo | Respaldo |
|---|---|---|---|
| RN-01 | La reserva del mismo día no supera el 10 % de la programación. Excluye a personas mayores, rurales, con diabetes, dependientes de cuidados, menores de 2 años, con condiciones de salud mental, con preparaciones especiales y cirugías largas o complejas. | Norma | EV-022 |
| RN-02 | La reserva que no se opera queda programada y con prioridad en la tabla de la semana siguiente. No vuelve a quedar en reserva (esto último es lectura nuestra). | Norma | EV-022 |
| RN-03 | El tope de 10 % no rige para reemplazos aprobados en la reunión diaria: salen de pacientes preparados, suspendidos anteriores y hospitalizados. | Lectura nuestra de la norma | R-012 |
| RN-04 | La confirmación se hace entre 24 y 72 horas hábiles antes (recomendación de la guía). «No confirmado al corte» significa que no hubo contacto efectivo antes de la reunión diaria. Propuesta: al menos tres intentos, en horarios distintos, uno fuera de horario hábil, a todos los teléfonos del paciente y de su cuidador, en tantos días distintos como permita el plazo. | El plazo es norma; el corte y sus intentos, decisión propia | EV-023 |
| RN-05 | Declarar a alguien «no contactable» exige tres intentos en días y horarios distintos y lo hace una persona. El agente nunca lo declara. | Norma | Orientación de contactabilidad, pág. 50 |
| RN-06 | Lo que registra el agente nunca respalda por sí solo una salida de lista ni una excepción o cierre de garantía GES. | Norma | EV-026 |
| RN-07 | El agente no decide ni aconseja sobre remedios, ayuno fuera del protocolo o síntomas. Lee el protocolo aprobado y deriva. | Decisión propia; la norma deja esas decisiones a anestesia y a la unidad prequirúrgica | EV-025 |
| RN-08 | Cada tipo de alerta tiene un rol que decide, fijado en el protocolo. Por defecto: síntomas, embarazo posible, anticoagulantes y otros remedios van a anestesia; acompañante, transporte, exámenes y documentos van a enfermería prequirúrgica. | Lectura nuestra de la norma | EV-025 |
| RN-09 | Los candidatos a un cupo se ordenan así: primero los suspendidos de días anteriores y la reserva no operada; después los preparados, según el criterio de priorización vigente del hospital. Cada descartado queda con su motivo. Los hospitalizados prioritarios los incorpora la reunión, y eso no es un salto de orden. | Lo primero y lo último son norma; el resto, decisión propia | Orientación de proceso quirúrgico, págs. 21 y 24; EV-029 |
| RN-10 | Rechazar a un candidato en la reunión exige un motivo de una lista cerrada: cama, insumos, equipo, personal, incompatibilidad clínica o paciente ya no disponible. Cualquier otro motivo es un salto de orden. | Decisión propia | EV-029 |
| RN-11 | Saltar el orden exige dos firmas de personas distintas y motivo escrito. Si favorece a un funcionario o a su familiar, además la aprobación de la subdirección médica y copia a auditoría. | Decisión propia | EV-029 |
| RN-12 | Un salto de orden el mismo día en que el hospital suspendió cirugías por causa propia levanta una alarma a auditoría. | Decisión propia | EV-029 |
| RN-13 | Se puede postergar hasta dos veces, hasta seis meses cada una; en la segunda hay que advertir que la tercera saca de la lista. Nosotros agregamos: desde la segunda, lo gestiona una persona. | Norma | EV-024, EV-034 |
| RN-14 | Rechazo: hay que explicar las consecuencias. En GES debe constar por escrito. Nosotros agregamos: lo explica una persona. | Norma | EV-024, EV-026 |
| RN-15 | En GES, la falta de contacto y la falta de confirmación pasan siempre a una persona. | Lectura nuestra de la norma | EV-026 |
| RN-16 | Cada llamada anuncia al inicio el hospital, que es automática y que se graba. | Decisión propia, más estricta que la guía: su guion automático avisa la grabación al final | EV-023 |
| RN-17 | No se nombra la cirugía ni el diagnóstico antes de verificar la identidad. Nunca se piden datos bancarios, claves ni códigos. | Lo segundo es norma; lo primero, decisión propia | EV-026 |
| RN-18 | Por SMS, WhatsApp o correo no viaja ningún dato de salud. | Norma | EV-023 |
| RN-19 | Ante un riesgo grave, el agente indica ir de inmediato al servicio de urgencia más cercano. | Norma | Orientación de contactabilidad, pág. 17 |
| RN-20 | Antes de cada llamada se revisa el estado vital registrado. | Decisión propia | EV-032 |
| RN-21 | Antes de la reunión diaria el agente solo sondea; no cita ni indica ayuno a un reemplazo no aprobado. | Decisión propia, para respetar el orden de la norma | R-013 |
| RN-22 | Después de la reunión diaria se contacta a todos los pacientes de la tabla definitiva para ratificar fecha, hora y lugar y reforzar las indicaciones. | Norma | Orientación de proceso quirúrgico, pág. 24 |
| RN-23 | Después de la reunión, el reemplazo automático solo usa lo que la reunión aprobó: los suplentes de ese cupo, en su orden, y la reserva del mismo día. Agotado eso, propone a la jefatura de especialidad y avisa a la de pabellón. | Decisión propia; la norma pide coordinar el reemplazo con la jefatura de especialidad y comunicarlo a la de pabellón | Orientación de proceso quirúrgico, pág. 16; R-013 |
| RN-24 | Un paciente tiene un solo compromiso activo a la vez: programado, reemplazo aprobado, citado o reserva. | Decisión propia | H-008 |
| RN-25 | Entre el paciente original y el reemplazo manda la aprobación de la reunión: antes de ella el original recupera su hora; después, la hora es del reemplazo y el original se reagenda con prioridad (2.3). | Decisión propia | R-013 |
| RN-26 | Audios y transcripciones se guardan 5 años; 15 si respaldan una salida de lista. | Norma | EV-023 |

Las dos orientaciones están en `investigacion/`.

---

## 4. Requisitos funcionales

### Datos y programación
| # | Requisito | Alcance |
|---|---|---|
| RF-01 | Cargar la tabla semanal y la lista de pacientes preparados desde un archivo, con validación de formato y de duplicados. | [D] |
| RF-02 | Guardar cada versión de la tabla semanal y de cada tabla diaria definitiva; ningún cambio sobrescribe la anterior. | [D] |
| RF-03 | Registrar por paciente: teléfonos y su tipo, cuidador o representante autorizado, nombre social, canal y horario preferido, si acepta aviso corto, exclusiones de reserva, si es GES, si es funcionario o familiar, remedios que exigen suspensión. | [P] |
| RF-04 | Cargar y versionar el protocolo preoperatorio, los guiones, el criterio de priorización y la tabla de tipos de alerta con su rol decisor; cada llamada queda ligada a la versión usada. | [D] |

### Campañas y llamadas
| # | Requisito | Alcance |
|---|---|---|
| RF-05 | Crear automáticamente las llamadas de cada etapa según la fecha de cirugía, y unir E4 y E5 en una sola llamada cuando la cirugía cae dentro de las 72 horas hábiles. | [D] |
| RF-06 | Priorizar el orden de llamada por riesgo operativo (primera cirugía del día, remedios de suspensión larga, garantía por vencer). Esto ordena llamadas, nunca la lista quirúrgica. | [P] |
| RF-07 | Reintentar según RN-04, variando día, hora y teléfono, y respetando el horario preferido. | [D] |
| RF-08 | Releer la tabla vigente justo antes de marcar; si la cirugía cambió o se suspendió, no llamar con datos viejos. | [D] |
| RF-09 | Revisar el estado vital antes de marcar (RN-20). | [P] |
| RF-10 | Atender llamadas entrantes del paciente que devuelve el llamado, retomar su caso y aplicar RN-25. | [P] |
| RF-11 | Enviar un aviso previo sin datos de salud con el número oficial desde el que se llamará. | [P] |

### Conversación
| # | Requisito | Alcance |
|---|---|---|
| RF-12 | Abrir cada llamada con el anuncio de RN-16 y verificar identidad con dos datos no financieros. | [D] |
| RF-13 | Distinguir paciente, representante registrado y tercero, y aplicar 2.2. | [D] |
| RF-14 | Leer solo indicaciones del protocolo vigente y pedir al paciente que repita la indicación clave. | [D] |
| RF-15 | Clasificar la llamada en uno de los seis resultados con la cita textual que lo respalda. El resultado queda firme solo si la llamada terminó completa y el extractor y el validador coinciden con lo propuesto; si no, cuenta como ambigua. | [D] |
| RF-16 | Ante pregunta clínica fuera del protocolo, responder que una persona del equipo llamará y crear la alerta. | [D] |
| RF-17 | Usar el nombre social cuando esté registrado. | [P] |
| RF-18 | Derivar a una persona cuando no se entiende, hay barrera de idioma o audición, o el paciente lo pide. | [D] |

### Cupos y reemplazo
| # | Requisito | Alcance |
|---|---|---|
| RF-19 | Marcar un cupo «en riesgo» apenas hay postergación, suspensión o falta de confirmación al corte. | [D] |
| RF-20 | Generar la lista de candidatos con el orden de RN-09 y los filtros, mostrando el motivo de cada descarte. | [D] |
| RF-21 | Filtrar «igual por igual»: misma especialidad y bloque, duración compatible, sin cama ni insumos especiales, preparación vigente, y que alcance a cumplir la suspensión de remedios en los días que quedan. | [D] |
| RF-22 | Sondear candidatos en orden y registrar su disponibilidad condicionada. | [D] |
| RF-23 | Impedir que dos pacientes queden con el mismo cupo y que un paciente quede con dos compromisos (RN-24). | [D] |
| RF-24 | Presentar a la reunión diaria, por cada cupo, los candidatos dispuestos en orden. La jefatura de pabellón registra el reemplazo y los suplentes aprobados; cada rechazo lleva un motivo de la lista cerrada (RN-10). | [D] |
| RF-25 | Citar al reemplazo aprobado; si no contesta dentro del plazo definido, citar al suplente siguiente. | [D] |
| RF-26 | Comparar la tabla diaria definitiva con la versión anterior y contactar a todos sus pacientes: llamada a quien tuvo cambios; ratificación breve al resto (RN-22). | [D] |
| RF-27 | Aplicar la prioridad entre original y reemplazo (RN-25) y avisar al original reemplazado, sin datos de salud, que llame antes de presentarse. | [D] |
| RF-28 | Si un cupo cae después de la reunión, usar suplentes y reserva aprobados y avisar a la jefatura; agotados, enviar la propuesta a la jefatura de especialidad (RN-23). | [P] |
| RF-29 | Sugerir a la reunión cambiar una cirugía con cama bloqueada por cirugías ambulatorias compatibles. | [H] |

### Alertas y trabajo de las personas
| # | Requisito | Alcance |
|---|---|---|
| RF-30 | Bandeja de alertas por rol según el tipo (RN-08), con cita textual, audio y botones «mantiene» o «suspende». Solo el rol decisor puede cerrarla. | [D] |
| RF-31 | Bandeja de casos que requieren llamada humana: rechazo, segunda postergación en adelante, GES sin contacto, fallecimiento informado. | [P] |
| RF-32 | Escalar una alerta no atendida dentro del plazo definido. | [P] |
| RF-33 | Informe para la reunión diaria: confirmados, no confirmados con sus intentos, alertas abiertas y cupos con candidatos. | [D] |
| RF-34 | Entregar cada día a la supervisora una copia de la lista de cirugías de las próximas 48 horas con su estado, para que exista aunque caiga la plataforma. | [P] |
| RF-35 | Borrador de ficha de suspensión con los datos que ya tiene el sistema. | [H] |

### Respaldo, permisos y auditoría
| # | Requisito | Alcance |
|---|---|---|
| RF-36 | Registrar cada acción como un evento que no se puede editar ni borrar. | [D] |
| RF-37 | Ligar audio, transcripción y evento con una huella que delate cualquier cambio. | [P] |
| RF-38 | Armar el paquete de respaldo de una salida de lista según la causal, para firma de gestión de lista de espera. | [P] |
| RF-39 | Armar el paquete de un salto de orden: orden vigente al abrirse el cupo, descartes con motivo, cruce de conflicto de interés y todas las firmas. | [P] |
| RF-40 | Cuentas personales con roles según la matriz de 7.7; registro de quién vio o escuchó qué. | [P] |
| RF-41 | Alarmas: prioritario sin fecha por sobre un umbral, plazo clínico por vencer, muchas salidas en pocos días, saltos de orden repetidos, rechazos de candidatos repetidos por la misma persona. | [P] |
| RF-42 | Línea de tiempo por paciente y por cupo que reconstruya cada decisión. | [D] |
| RF-43 | Verificación posterior de cada llamada: compara transcripción, registro y guion, y marca discrepancias o consejos no autorizados. | [P] |

### Medición
| # | Requisito | Alcance |
|---|---|---|
| RF-44 | Horas de pabellón operadas por reemplazos efectivos, con las horas reales de ingreso y salida de quirófano. | [P] |
| RF-45 | Embudo: contactados, detectados con 24 horas o más, cupos liberados, rellenados, operados y vacíos. | [D] simulado |
| RF-46 | Indicadores de resguardo: tasa global de suspensión, reserva no operada priorizada, salidas ejecutadas sin persona (debe ser cero). | [P] |

---

## 5. Requisitos no funcionales

| # | Tema | Requisito |
|---|---|---|
| RNF-01 | Seguridad del paciente | Cero confirmaciones falsas en el conjunto de prueba: una respuesta ambigua, negada o de una llamada cortada nunca termina en «confirmada». |
| RNF-02 | Seguridad del paciente | Cero consejos clínicos fuera del protocolo en el conjunto de prueba. |
| RNF-03 | Privacidad | Los proveedores de voz y de modelo oyen y leen la conversación completa: nombre, respuestas de identidad, fecha y lugar, y lo que el paciente cuente de remedios y síntomas. Se los trata como encargados de datos de salud. Lo que el sistema les entrega se reduce al mínimo de esa llamada: nunca RUN, número de ficha, diagnóstico ni datos de otros pacientes. |
| RNF-04 | Privacidad | Contrato con cada proveedor: sin retención, sin uso para entrenamiento, almacenamiento del lado del proveedor desactivado y ubicación de los datos acordada con el hospital, que es el responsable. |
| RNF-05 | Seguridad | Cifrado en tránsito y en reposo. Doble factor para toda cuenta humana. |
| RNF-06 | Seguridad | El modelo solo produce una estructura cerrada validada por esquema; no ejecuta acciones libres. |
| RNF-07 | Seguridad | Pruebas periódicas de manipulación por voz y monitoreo de anomalías. |
| RNF-08 | Integridad | Registro de solo agregar; ninguna cuenta, tampoco la técnica, puede editar o borrar eventos. Cadena de huellas verificable. |
| RNF-09 | Trazabilidad | Cualquier decisión se reconstruye en menos de 5 minutos desde la línea de tiempo (meta propuesta). |
| RNF-10 | Conservación | Retención de 5 y 15 años (RN-26), con bloqueo de borrado si hay reclamo o sumario. |
| RNF-11 | Disponibilidad | 99,5 % en horario de llamadas (meta propuesta). |
| RNF-12 | Continuidad | Si cae el proveedor de voz o de modelo, se congelan las campañas y enfermería recibe en menos de 15 minutos la lista manual de las próximas 48 horas (meta propuesta). Si cae la plataforma, se usa la copia diaria de RF-34. Lo hecho a mano se incorpora después al registro. |
| RNF-13 | Rendimiento | Respuesta del agente en la conversación bajo 1,5 segundos en el percentil 95 (meta propuesta). |
| RNF-14 | Capacidad | 10 llamadas simultáneas por hospital, ampliable sin rediseño (estimación en 7.9). |
| RNF-15 | Idempotencia | Reintentar cualquier operación no duplica llamadas, eventos ni asignaciones. |
| RNF-16 | Equidad | Quien no puede usar el canal automático tiene siempre un camino a una persona, sin perder lugar. Rechazar un aviso corto o un horario de tarde nunca penaliza. |
| RNF-17 | Calidad | Conjunto de llamadas de prueba con los casos borde, ejecutado antes de cambiar guion, protocolo o modelo. |
| RNF-18 | Mantenibilidad | Protocolo, guiones, criterio de priorización y tipos de alerta son datos versionados, no código. |
| RNF-19 | Observabilidad | Métricas de llamadas, errores y costos sin datos personales. |
| RNF-20 | Cumplimiento | Leyes 19.628, 20.584 y 21.719, ley marco de ciberseguridad, Circular 711 de 2023 y orientaciones del Minsal. Orientación general, no asesoría legal. |
| RNF-21 | Costo | Costo por cirugía gestionada medido y visible (sin meta hasta tener datos). |
| RNF-22 | Portabilidad | Cambiar de proveedor de voz o de modelo no toca el orquestador. |

---

## 6. Historias de usuario

| # | Historia | Criterio de aceptación |
|---|---|---|
| HU-01 | Como **paciente**, quiero que me llamen para confirmar mi cirugía y recordarme la preparación, para llegar listo. | Dado que estoy en la tabla, cuando contesto y me identifico, entonces oigo fecha, hora, lugar e indicaciones, repito la indicación clave y mi cirugía queda confirmada. |
| HU-02 | Como **paciente**, quiero avisar que no puedo ir, para que otra persona use mi hora. | Cuando digo que no puedo, el sistema libera la hora, me pregunta qué fechas me sirven y recibo un comprobante por mensaje sin datos de salud. |
| HU-03 | Como **paciente**, quiero saber que la llamada es de verdad del hospital. | La llamada anuncia hospital, que es automática y que se graba; no me piden claves; puedo cortar y llamar al número oficial. |
| HU-04 | Como **paciente que no contestó**, quiero recuperar mi hora si llamo a tiempo. | Si llamo antes de que la reunión apruebe un reemplazo, mi hora vuelve a ser mía. Si llamo después, me reagendan con prioridad y no me cuenta como inasistencia. |
| HU-05 | Como **paciente con cirugía confirmada**, quiero saber si algo cambió después de la reunión. | Después de la reunión diaria me ratifican fecha, hora y lugar; si hubo un cambio, me llaman. |
| HU-06 | Como **paciente de reemplazo**, quiero que me pregunten antes de comprometerme. | En el sondeo me dicen que el cupo no está confirmado y no me indican ayuno; solo tras la aprobación recibo la citación. |
| HU-07 | Como **paciente de reserva**, quiero saber apenas se decida que no me operarán. | Cuando el día se cierra sin usar la reserva, recibo aviso y quedo con prioridad la semana siguiente. |
| HU-08 | Como **familiar** de un paciente fallecido, quiero que dejen de llamar. | Cuando informo el fallecimiento, la llamada termina con respeto, no hay más llamadas y una persona verifica. |
| HU-09 | Como **enfermera prequirúrgica**, quiero ver solo los casos que me toca resolver. | Mi bandeja muestra las alertas de mi rol con la frase del paciente y el audio; marco «mantiene» o «suspende» y queda registrado quién decidió. |
| HU-10 | Como **anestesista**, quiero enterarme con tiempo de un remedio no suspendido. | Si el paciente contesta la llamada previa a la tabla, recibo la alerta con más días que los que exige suspender ese remedio. Si el contacto llega tarde, la alerta lo dice. |
| HU-11 | Como **jefatura de pabellón**, quiero llegar a la reunión diaria con los reemplazos ya conversados. | El informe muestra por cada cupo en riesgo los candidatos dispuestos, en orden, con sus descartes; registro reemplazo y suplentes, y cada rechazo con su motivo. |
| HU-12 | Como **jefatura de especialidad**, quiero que nadie salte el orden de mis pacientes sin dejar rastro. | Un salto exige mi propuesta con motivo y la firma de pabellón; queda en el paquete de respaldo. |
| HU-13 | Como **gestora de lista de espera**, quiero firmar una salida con todo el respaldo a la vista. | El paquete trae los intentos, audios y datos que exige la causal; sin paquete completo no puedo firmar. |
| HU-14 | Como **auditor**, quiero reconstruir por qué se operó a una persona antes que a otra. | La línea de tiempo del cupo muestra el orden vigente, cada descarte con motivo, quién aprobó y cuándo. |
| HU-15 | Como **administrador técnico**, quiero operar la plataforma sin ver datos de pacientes. | Veo colas, errores y métricas sin datos personales; no puedo abrir audios ni transcripciones. |
| HU-16 | Como **supervisora de pabellón**, quiero que una caída del sistema no me deje a ciegas. | Tengo la copia diaria de las próximas 48 horas, y si cae un proveedor recibo la lista manual actualizada. |

---

## 7. Arquitectura de software

### 7.1 Principios

1. **El modelo conversa; el código decide.** El modelo de lenguaje entiende al paciente y llena un formulario cerrado. Los cambios de estado, el orden de candidatos y las reglas viven en código determinista.
2. **Mínimo privilegio.** El agente tiene pocas herramientas y ninguna puede suspender, egresar, cambiar la tabla ni saltar el orden.
3. **Todo es un evento.** Nada se edita; una corrección es un evento nuevo.
4. **Todo se puede reintentar.** Cada operación lleva una clave de idempotencia.
5. **Proveedores intercambiables.** Voz, telefonía y modelo están detrás de adaptadores.

### 7.2 Vista de contexto

```mermaid
flowchart LR
    PAC["Paciente"] <-->|voz| TEL["Telefonía"]
    TEL <--> VOZ["Proveedor de voz"]
    VOZ <-->|herramientas acotadas| API["Plataforma Pabellón Lleno"]
    API -->|contexto mínimo de una llamada| LLM["Modelo de lenguaje"]
    API -->|aviso sin datos de salud| MSG["Mensajería"]
    MSG --> PAC
    HOSP["Sistema del hospital"] -->|tabla y lista por archivo| API
    RC["Registro Civil"] -.->|estado vital| API
    PER["Personas del hospital"] <-->|panel web| API
    AUD["Auditor"] -->|solo lectura| API
```

### 7.3 Componentes

| Componente | Responsabilidad | Tecnología propuesta |
|---|---|---|
| **Panel web** | Bandejas por rol, informe de reunión, línea de tiempo, aprobaciones. | Next.js |
| **API** | Entrada única; autenticación, permisos, validación. | Next.js o FastAPI |
| **Orquestador** | Máquinas de estado de cirugía y cupo; decide la siguiente acción. Sin modelo. | Código propio sobre Postgres |
| **Motor de reglas** | Elegibilidad, orden y filtros. Función pura: mismas entradas, misma salida y motivo de cada descarte. | Código propio |
| **Planificador de campañas** | Crea llamadas por etapa, reintentos, ventanas horarias, prioridad de llamada. | Cola de trabajos sobre Postgres |
| **Adaptador de voz** | Inicia llamadas, recibe eventos, entrega el contexto mínimo y expone las herramientas. | ElevenLabs Agents; Twilio o troncal SIP |
| **Herramientas del agente** | Las únicas acciones que el agente puede pedir (7.5). | Endpoints internos |
| **Extractor** | Al terminar la llamada, convierte la transcripción en el formulario cerrado con cita textual. | Claude `claude-opus-5-5`, salida estructurada, API de mensajes directa |
| **Validador** | Reglas deterministas: esquema, coherencia con el estado y coincidencia con lo que propuso el agente. | Código propio |
| **Verificador posterior** | Compara transcripción, registro y guion; marca discrepancias. Asíncrono. | Segundo modelo |
| **Registro de eventos** | Solo agregar, cadena de huellas. | Postgres |
| **Almacén de audios** | Audio y transcripción inmutables, con huella. | Almacenamiento de objetos con bloqueo de borrado |
| **Servicio de respaldo** | Arma los paquetes de salida y de salto de orden. | Código propio |
| **Notificaciones** | Avisos sin datos de salud y comprobantes. | SMS; WhatsApp Business |
| **Identidad y permisos** | Cuentas personales, roles, doble factor, registro de accesos. | Proveedor de identidad; Clave Única en piloto |
| **Integraciones** | Carga por archivo; después, conexión al sistema del hospital y Registro Civil. | CSV [D]; HL7 FHIR [H] |
| **Observabilidad** | Métricas, errores y costos sin datos personales. | Trazas y paneles |

```mermaid
flowchart TB
    subgraph Plataforma
        WEB["Panel web"] --> APIX["API"]
        APIX --> ORQ["Orquestador"]
        ORQ --> REG["Motor de reglas"]
        ORQ --> PLAN["Planificador de campañas"]
        PLAN --> ADV["Adaptador de voz"]
        ADV --> HER["Herramientas del agente"]
        HER --> ORQ
        ADV --> EXT["Extractor"]
        EXT --> VAL["Validador"]
        VAL --> ORQ
        ORQ --> EVT[("Registro de eventos")]
        ADV --> AUDIO[("Audios y transcripciones")]
        EVT --> VER["Verificador posterior"]
        EVT --> RES["Servicio de respaldo"]
        ORQ --> NOT["Notificaciones"]
        APIX --> IAM["Identidad y permisos"]
    end
```

### 7.4 Modelo de datos

| Tabla | Campos principales |
|---|---|
| `paciente` | id interno, RUN cifrado, nombre, nombre social, fecha de nacimiento, comuna, GES, exclusiones de reserva, acepta aviso corto, es funcionario o familiar, remedios con suspensión, estado vital y fecha de revisión |
| `contacto` | paciente, teléfono, tipo (titular, cuidador, representante), horario preferido, autorizado para decidir |
| `tabla_version` | tipo (semanal o diaria), fecha o semana, versión, aprobada por, fecha de aprobación, huella |
| `cirugia_programada` | paciente, tabla_version, pabellón, bloque, orden, especialidad, duración estimada, requiere cama, insumos especiales, estado |
| `cupo` | cirugía de origen, estado; restricción única de un asignado activo por cupo |
| `compromiso` | paciente, cupo, tipo (programado, reemplazo aprobado, citado, reserva), activo; restricción única de un compromiso activo por paciente |
| `candidato` | cupo, paciente, posición en el orden, motivo de descarte, disponibilidad condicionada |
| `propuesta_reemplazo` | cupo, candidato, posición aprobada (reemplazo, suplente 1, suplente 2…), decisión, motivo de rechazo (lista cerrada), registrada por |
| `llamada` | paciente, etapa, intento, teléfono, inicio, fin, completa o cortada, versión de guion y protocolo, resultado propuesto, resultado firme, comprensión confirmada |
| `evento` | id, fecha, actor y tipo de actor, entidad, estado anterior y nuevo, datos, clave de idempotencia única, huella del evento anterior |
| `alerta` | llamada, tipo, rol decisor, cita textual, decisión, decidida por, fecha |
| `salto_orden` | cupo, propuesto por, motivo, conflicto de interés revisado |
| `firma` | acto firmado (salto de orden, salida de lista, tabla), persona, rol, fecha |
| `paquete_respaldo` | tipo (salida, salto de orden), caso, contenido, huella |
| `usuario`, `rol`, `acceso` | cuenta personal, rol, y cada lectura de audio o ficha |
| `protocolo_version`, `guion_version`, `regla_version` | contenido, aprobado por, vigencia |

### 7.5 Herramientas del agente

| Herramienta | Qué hace | Qué no puede |
|---|---|---|
| `verificar_identidad` | Compara dos datos y devuelve paciente, representante o tercero. | Revelar el dato correcto |
| `proponer_resultado` | Propone uno de los seis resultados con su cita textual. | Cambiar el estado: eso ocurre al terminar la llamada, si extractor y validador coinciden |
| `levantar_alerta_clinica` | Crea la alerta con tipo y cita. Actúa de inmediato. | Decidir mantener o suspender |
| `derivar_urgencia` | Registra el riesgo grave y avisa. Actúa de inmediato. | — |
| `registrar_disponibilidad` | Guarda fechas posibles o la respuesta al sondeo. | Asignar el cupo |
| `reagendar_llamada` | Pide volver a llamar en un horario. | — |
| `escalar_a_persona` | Pasa el caso con el motivo. | — |

No existen herramientas para suspender, egresar, cambiar la tabla, saltar el orden ni leer datos de otros pacientes.

Si lo propuesto por el agente y lo extraído después no coinciden, la llamada cuenta como ambigua: se reintenta o se deriva. Las alertas y la derivación a urgencias no esperan esa revisión, porque ahí lo seguro es actuar.

### 7.6 Interfaces principales

| Operación | Quién la usa |
|---|---|
| `POST /tablas/importar` | Enfermería prequirúrgica |
| `POST /tablas/{id}/aprobar` (semanal o diaria) | Jefatura de pabellón |
| `POST /voz/eventos` (firmado) | Proveedor de voz |
| `POST /herramientas/{nombre}` | Agente, con credencial de la sesión de llamada |
| `GET /reunion-diaria/{fecha}` | Participantes de la reunión |
| `POST /propuestas/{id}/decision` | Jefatura de pabellón |
| `POST /alertas/{id}/decision` | El rol decisor de ese tipo de alerta |
| `POST /saltos-orden` | Jefatura de especialidad |
| `POST /saltos-orden/{id}/firmar` | Jefatura de pabellón; subdirección médica si hay conflicto de interés |
| `POST /propuestas-tardias/{id}/decision` | Jefatura de especialidad, con aviso a pabellón |
| `GET /linea-de-tiempo?cupo=` | Todos según rol; auditor |
| `GET /respaldos/{id}` | Gestión de lista de espera; auditor |

### 7.7 Permisos

| Rol | Tabla | Alertas | Salida de lista | Saltar el orden | Audios |
|---|---|---|---|---|---|
| Jefatura de pabellón | Aprueba; registra reemplazos y suplentes | No | No | Segunda firma | Por incidente |
| Jefatura de especialidad | Propone; aprueba propuestas tardías | Indicación quirúrgica | No | Primera firma | Su especialidad |
| Enfermería prequirúrgica | Propone | Las que el protocolo le asigna | Hace la llamada humana | No | Su cartera |
| Anestesia | Bloquea por no apto | Las clínicas | No | No | Alertas clínicas |
| Supervisora de pabellón | Lee | Recibe avisos | No | No | No |
| Gestión de lista de espera | No | No | Firma | No | Los de salidas |
| Subdirección médica | Lee | No | No | Firma adicional si hay conflicto de interés | Por incidente |
| Administrador técnico | No | No | No | No | Ninguno |
| Auditor | Solo lectura | Solo lectura | Solo lectura | Solo lectura | Todos, con requerimiento |
| Agente y orquestador | Marca estados; cita lo aprobado | Las crea | Arma el borrador | No | Escribe; no lee ajenos |

Acceso de emergencia: elevación temporal con motivo obligatorio, aviso inmediato a la jefatura y revisión posterior.

### 7.8 Secuencias clave

Llamada de confirmación:

```mermaid
sequenceDiagram
    participant O as Orquestador
    participant V as Agente de voz
    participant P as Paciente
    participant E as Extractor y validador
    participant R as Registro de eventos
    O->>O: relee tabla y estado vital
    O->>V: inicia llamada con contexto mínimo
    V->>P: anuncia hospital, llamada automática y grabación
    P->>V: se identifica
    V->>O: verificar_identidad
    V->>P: fecha, hora, lugar e indicaciones
    P->>V: repite la indicación y responde
    V->>O: proponer_resultado con cita textual
    V->>P: lee de vuelta lo que quedó y se despide
    O->>E: transcripción de la llamada completa
    E->>O: formulario validado
    O->>O: si coincide con lo propuesto, cambia el estado
    O->>R: evento y huella del audio
```

Cupo en riesgo:

```mermaid
sequenceDiagram
    participant O as Orquestador
    participant M as Motor de reglas
    participant V as Agente de voz
    participant C as Candidatos
    participant J as Reunión diaria
    O->>M: cupo en riesgo
    M->>O: candidatos en orden, con descartes y motivo
    O->>V: sondeo condicionado
    V->>C: si se confirma el cupo, ¿podría operarse ese día?
    C->>V: sí o no
    V->>O: registrar_disponibilidad
    O->>J: informe con candidatos dispuestos
    J->>O: reemplazo y suplentes aprobados, rechazos con motivo
    O->>O: reserva el compromiso del reemplazo
    O->>V: citación al reemplazo
    V->>C: fecha, hora, lugar e indicaciones
    O->>O: si no contesta en el plazo, pasa al suplente
```

### 7.9 Concurrencia, carga y fallos

- **Dos pacientes para un cupo.** La asignación ocurre en una transacción que verifica el estado previo del cupo; la base tiene una restricción única de un asignado activo por cupo. El sondeo no asigna nada; la citación va de a uno, en orden.
- **Un paciente en dos cupos.** Restricción única de un compromiso activo por paciente. El motor de reglas descarta a quien ya está en la tabla, en reserva o aprobado en otro cupo.
- **El original reaparece.** La regla RN-25 se evalúa dentro de la misma transacción que cambia el cupo, para que la confirmación tardía y la aprobación del reemplazo no puedan ganar las dos.
- **Reintentos.** Cada operación lleva clave de idempotencia; repetirla no duplica llamadas, eventos ni asignaciones (H-008).
- **Carga estimada.** Con 3,1 cirugías por pabellón al día (EV-027), un hospital de 10 pabellones programa unas 155 cirugías a la semana. Con cuatro a seis contactos por cirugía son entre 600 y 950 intentos semanales; 10 llamadas simultáneas alcanzan (estimación propia, supone 10 pabellones).
- **Caída de un proveedor.** Un cortacircuito congela las campañas y genera la lista manual para enfermería (RNF-12).
- **Caída de la plataforma.** La supervisora tiene la copia diaria (RF-34).
- **Llamada cortada.** Queda como intento incompleto y se repite; lo propuesto durante esa llamada no cambia ningún estado. Las alertas y la derivación a urgencias sí quedan.
- **Tabla cambiada durante una campaña.** Cada llamada relee la tabla antes de marcar (RF-08).

### 7.10 Seguridad

- Identidad del paciente con dos datos no financieros; la cirugía se nombra solo después.
- Cancelación o postergación: comprobante por otro canal. Se puede deshacer hasta que la reunión apruebe un reemplazo (RN-25). Un tercero nunca libera un cupo.
- Los proveedores de voz y de modelo procesan la conversación completa (RNF-03). El contexto que se les entrega es el de una sola llamada, sin RUN, ficha ni diagnóstico, y el contrato cubre datos de salud (RNF-04).
- Salida del modelo validada por esquema; una instrucción anómala del interlocutor termina la llamada o la deriva, con alerta de seguridad.
- Respuestas clínicas solo desde bloques cerrados del protocolo versionado.
- Audios en almacenamiento institucional acordado con el hospital, con acceso por rol y registro de cada reproducción. El respaldo de un acto queda ligado a la ficha clínica del hospital (EV-034).
- Secretos fuera del código; llamadas del proveedor de voz firmadas.

### 7.11 Despliegue por etapa

| | Demo [D] | Piloto [P] |
|---|---|---|
| Datos | Sintéticos | Reales, bajo convenio con el hospital |
| Voz | ElevenLabs Agents en el navegador; llamada saliente por Twilio como extra | Troncal SIP con operador chileno y numeración que cumpla la norma de Subtel |
| Aplicación | Una sola aplicación con URL pública | API, trabajador de campañas y panel separados |
| Base | Postgres administrado | Postgres con respaldo, en la ubicación que acuerde el hospital |
| Modelo | Claude `claude-opus-5-5` con salida estructurada | Igual, con conjunto de evaluación y contrato sin retención |
| Mensajes | No | SMS y WhatsApp Business para avisos sin datos de salud |
| Identidad | Usuarios de prueba por rol | Cuentas personales con doble factor |
| Reuniones | Simuladas en el panel | Informe real para las reuniones semanal y diaria |

### 7.12 Decisiones y lo que se sacrifica

| Decisión | Por qué | Costo |
|---|---|---|
| Orquestador en código, no un agente que planifica | Cada cambio de estado debe poder explicarse ante una auditoría (EV-029, EV-030) | Menos flexible; cada regla nueva se programa |
| Un agente de voz con varios guiones, no varios agentes | Menos latencia y menos fallos; nada que ganar con agentes conversando entre sí | Los guiones crecen y hay que versionarlos bien |
| Confirmar antes de la reunión diaria y ratificar después | La reunión llega con los problemas ya detectados y los reemplazos conversados; la norma pide el contacto posterior (RN-22) | Dos contactos por paciente en vez de uno |
| Sondeo antes y citación después de la reunión | Es el orden que fija la norma (R-013) | El reemplazo espera a la reunión |
| La reunión aprueba reemplazo y suplentes | Si el primero no contesta, el sistema sigue solo sin volver a reunir a nadie | La reunión revisa más nombres por cupo |
| El resultado queda firme al terminar la llamada | Evita que una llamada cortada o mal entendida libere una hora | Unos segundos de espera antes de abrir el cupo |
| Verificador asíncrono | No frena la llamada ni la demo | Un error fino se detecta después, no durante |
| Carga por archivo en vez de integración | Los hospitales usan sistemas distintos; integrar no es viable en el piloto | Trabajo manual de carga y riesgo de datos desfasados |
| Voz arrendada, lógica propia | La voz es un producto resuelto; el valor está en las reglas y el respaldo | Dependencia del proveedor, mitigada con el adaptador |

**Qué revisar cuando crezca:** integración directa con el sistema del hospital, cruce automático con Registro Civil y nómina funcionaria, varios hospitales con cupos en red, y modelo de riesgo de inasistencia para ordenar llamadas.

---

## 8. Fuera de alcance

- Decidir sobre remedios, síntomas o aptitud para operarse.
- Sacar a alguien de la lista de espera o cerrar una garantía.
- Cambiar la tabla sin la aprobación de la reunión.
- Gestionar camas, esterilización o insumos.
- Reducir suspensiones por causas del equipo quirúrgico o cirugías que se alargan.

## 9. Preguntas que faltan responder con gente de pabellón

1. ¿Tienen unidad prequirúrgica y hacen la reunión diaria? ¿A qué hora?
2. Cuando un cupo se cae, ¿cuántas veces queda vacío? (H-002)
3. ¿Usan pacientes de reserva del mismo día? ¿Hay pacientes preparados para reemplazar con 48 horas? (H-003)
4. ¿Les sirve recibir candidatos ya sondeados y aprobar reemplazo y suplentes por cada cupo?
5. ¿Cuál es el criterio de priorización vigente y quién lo fija?
6. ¿Con cuánta anticipación existe la lista de candidatos de la semana? ¿Alcanza para llamar 8 a 12 días antes?
7. ¿Quién decide hoy cada tipo de alerta: anestesia o enfermería?
8. ¿Quién hace hoy las llamadas y cuántas alcanza a hacer?
