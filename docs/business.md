# Business & Delivery — Pabellón Lleno

**Fecha:** 2026-12-06 · **Estado:** modelo económico y estrategia comercial preliminares; pendientes de validación institucional.  
**Alcance:** complemento del [Lean Canvas v1.0](lean-canvas.md). El problema, el workflow y la competencia se desarrollan en [Domain Discovery](discovery/domain.md) y [Benchmark](discovery/benchmark.md). El [MVP](product.md) demuestra factibilidad técnica con datos sintéticos, no impacto económico observado.

## 1. Mercado y cliente inicial

**Segmento objetivo:** prestadores con alto volumen de cirugía electiva. Entrada por unidades de cirugía mayor ambulatoria (CMA) en clínicas privadas; expansión posterior a otras unidades y al sistema público.

**ICP:** volumen suficiente, coordinación manual intensiva, incidencias recuperables, candidatos preparados identificables y capacidad de actuar sobre impedimentos. Un establecimiento de alto volumen pero altamente automatizado puede no justificar la inversión.

| Actor | Rol comercial probable |
|---|---|
| Coordinación prequirúrgica, enfermería y administración | Usuarios y validadores operacionales |
| Jefatura de pabellón | Champion interno |
| Gerencia de operaciones o dirección ejecutiva | Comprador económico |
| Dirección médica, TI, seguridad y asesoría jurídica | Validadores institucionales |

La autoridad de compra y aprobación debe verificarse por establecimiento.

### 1.1 Dimensionamiento bottom-up

Chile registró 2.238.135 intervenciones quirúrgicas en 2024. La infraestructura disponible incluye 558 quirófanos públicos electivos y 402 privados indiferenciados; otros 60 privados son obstétricos. RM y Biobío concentran 343 de los 462 quirófanos privados (74,2%) [1]. Estas cifras no identifican específicamente unidades CMA ni su volumen elegible.

| Mercado | Base de cálculo | Ingreso recurrente anual ilustrativo |
|---|---|---:|
| TAM — techo de referencia nacional | 960 quirófanos × $4 M/año equivalentes | $3.840 M |
| SAM — entrada RM y Biobío | 343 quirófanos × 40% elegible supuesto ≈ 137 | $548 M |
| SOM — objetivo inicial | 5 clínicas × $1 M/mes | $60 M |

Supuestos: cliente de referencia con tres pabellones y 650 cirugías mensuales; precio institucional total de $1 M/mes (equivalente a $4 M/año por pabellón). El 40% de elegibilidad y los cinco clientes son hipótesis, no catastro ni previsión de ventas. El TAM es un techo de infraestructura, no demanda pagadora comprobada. El SOM es un objetivo de captación sin plazo comprometido. Reemplazar el proxy por número de establecimientos elegibles, volumen y precio contractual al validar el segmento.

### 1.2 Evidencia de demanda

En 2026, Lampa contrató a Botlab (Cero.ai) una plataforma omnicanal de agendamiento, confirmación y gestión de listas de espera: $1,8 M mensuales netos por hasta 10.000 contactos efectivos, $160 por contacto adicional y presupuesto máximo de $30 M IVA incluido [2]. Es evidencia de contratación institucional de automatización, no de disposición a pagar por Pabellón Lleno. Tampoco es una comparación directa por caso: el servicio, volumen y canales difieren.

## 2. Modelo integral de valor económico

El producto busca reducir el costo total de coordinación y generar más cirugías efectivamente realizadas con capacidad existente. No sustituye decisiones clínicas ni la aprobación humana.

### 2.1 Eficiencia laboral

El proceso actual distribuye trabajo entre contact center, administración, enfermería y jefaturas: revisar antecedentes, contactar, registrar, derivar incidencias, buscar reemplazos y actualizar la tabla. Se automatiza la fracción repetitiva, no el cargo completo.

Ofertas chilenas de 2026 para contact center de salud publican remuneraciones líquidas de $595–613 mil mensuales [3]. Existen cargos públicos dedicados a la coordinación quirúrgica [4]. No se dispone de dotación, costo laboral integral ni tiempos representativos de una CMA privada chilena.

**Escenario de referencia:** 650 cirugías/mes, 145 horas productivas mensuales por trabajador. Costos laborales integrales supuestos: $797.500/mes administrativo y $1.740.000/mes enfermería.

| Actividad | Min/cirugía actual → residual | Costo hora | Horas liberadas/mes | Valor liberado/mes |
|---|---:|---:|---:|---:|
| Administración/contact center | 8 → 2 | $5.500 | 65 | $357.500 |
| Enfermería de coordinación | 5 → 2 | $12.000 | 32,5 | $390.000 |
| **Total** | **13 → 4** | — | **97,5** | **$747.500** |

Reducción hipotética de tiempo: 69,2%. Equivale a 0,67 jornadas productivas completas distribuidas entre roles, no a empleados eliminados. Con un aprovechamiento económico supuesto del 75%, el valor laboral realizable sería $560.625/mes. Solo existe ahorro efectivo de caja si disminuyen gastos reales; las horas reasignadas representan capacidad productiva.

### 2.2 Productividad quirúrgica

En la red pública, enero–junio 2026: 15.279 suspensiones de 231.263 cirugías mayores electivas programadas (6,61%), según Minsal, Glosa 06, tablas 47–48 [5]. No extrapolar esta tasa a clínicas privadas.

| Recuperación incremental hipotética sobre suspensiones | Cirugías adicionales/año, red pública completa |
|---:|---:|
| 5% | 1.528 |
| 10% | 3.056 |
| 20% | 6.112 |

Base anualizada: 30.558 suspensiones; supone ritmo constante y cobertura completa. Son escenarios de impacto, no resultados ni proyecciones de adopción. Distinguir cirugía original preservada de cupo recuperado con reemplazo, sin doble contabilización.

Para un privado, valorizar cada cirugía incremental efectivamente realizada por su **margen de contribución** (ingreso adicional menos costos adicionales), no por el arancel completo ni el costo histórico de una cirugía pública. El margen debe obtenerse del prestador.

### 2.3 Beneficios complementarios

| Fuente de valor | Método de cuantificación |
|---|---|
| Capacitación y rotación | Incorporaciones × horas de formación evitadas × costo hora del nuevo trabajador e instructor |
| Reprocesos y errores | Incidencias evitadas × costo incremental de corrección |
| Gastos evitables | Horas extra, insumos perdidos y exámenes repetidos efectivamente evitados |
| Escalabilidad | Contrataciones adicionales evitadas para absorber demanda comparable |
| Estandarización y trazabilidad | Cumplimiento de protocolos, errores por 100 casos, tiempo de resolución y acciones documentadas |

No asignar valor monetario a beneficios no medidos. No sumar nuevamente horas, contrataciones, reprocesos o insumos ya incorporados en el ahorro laboral o margen quirúrgico. La IA introduce riesgos propios; la reducción de errores es una hipótesis, no una garantía.

## 3. Unit economics

Unidad económica: **cirugía programada incorporada a coordinación**, incluyendo una asignación razonable de reintentos, sondeos y citaciones. No cobrar individualmente cada llamada ni incentivar reemplazos innecesarios.

Tarifas de referencia sin beneficios promocionales [6–8]: Twilio $0,0746 USD/min a móviles chilenos y Media Streams $0,0044 USD/min cuando corresponda; ElevenAgents $0,08 USD/min adicional en condiciones estándar; Mistral DeepSeek V4.1 Flash 1017 $0,30/$1,20 USD por millón de tokens de entrada/salida (sin aplicar descuento de caché).

| Variable | Escenario base |
|---|---:|
| Llamadas conectadas equivalentes por cirugía | 1,2 |
| Duración media | 2,5 min |
| Minutos de conversación / telefonía redondeada | 3 / 3,6 |
| Tokens de entrada / salida por cirugía | 20.000 / 2.000 |
| Tipo de cambio de planificación | $950 CLP/USD |
| Telefonía + Media Streams (estimación conservadora) | $270 CLP/cirugía |
| ElevenAgents | $228 CLP/cirugía |
| LLM | $8 CLP/cirugía |
| **Costo variable tecnológico** | **≈ $506 CLP/cirugía** |

Fórmula USD: `3,6 × (0,0746 + 0,0044) + 3 × 0,08 + (20.000 × 0,30 + 2.000 × 1,20)/1.000.000 = 0,5328`.

A 650 cirugías/mes: costo variable $328.900 + $150.000 supuestos de infraestructura y soporte directo = **$478.900/mes**. A $1 M/mes de ingreso, contribución bruta estimada $521.100 (52,1%).

No es utilidad neta. Faltan validar consumo real, minutos facturados en intentos fallidos, planes mínimos, concurrencia, cargos de integración, almacenamiento, seguridad y soporte de producción; excluye impuestos, ventas, desarrollo y administración. La voz y telefonía representan alrededor del 98% del costo variable modelado. Priorizar eficiencia conversacional y negociación por volumen.

## 4. Pricing y retorno del cliente

Modelo híbrido: licencia institucional recurrente + volumen de cirugías coordinadas; implementación/integración inicial y soporte empresarial cuando corresponda. El precio se negocia por volumen, complejidad y valor demostrado. No fijar una tarifa definitiva antes del piloto.

**Reglas de pricing:**

- Piso: costo directo / (1 − margen bruto objetivo).
- Techo económico: beneficio realizable para el cliente / múltiplo beneficio-costo objetivo, ajustado por costos de transición y operación adicionales.
- Contrastar con costo del proceso actual, alternativas comerciales y disposición a pagar. Si piso > techo, revisar cliente, alcance o costos.

### 4.1 Caso económico de referencia

650 cirugías mensuales; $560.625 de valor laboral realizable; $300.000 de margen por cirugía incremental (supuesto); otros beneficios monetarios = $0 hasta medirlos.

| Cirugías adicionales/mes | Valor total/mes | Precio máximo para beneficio/costo 2× |
|---:|---:|---:|
| 0 | $560.625 | $280.313 |
| 3 | $1.460.625 | $730.313 |
| 5 | $2.060.625 | $1.030.313 |
| 10 | $3.560.625 | $1.780.313 |

Con cinco cirugías adicionales y precio ilustrativo de $1 M/mes: beneficio neto del cliente $1.060.625/mes, beneficio/costo 2,06× (ROI 106,1%); ARR por cliente $12 M. Piso para margen bruto del 50%: $957.800. El rango viable del escenario es estrecho; sin productividad adicional, el precio no se sostiene por eficiencia laboral solamente. Con una tasa privada supuesta del 5%, cinco cirugías equivalen al 15,4% de las suspensiones esperadas. No es eficacia probada.

El precio incluye licencia y volumen en este escenario; el ARR suma doce mensualidades, no es un cobro adicional. Todos los valores excluyen impuestos y costos de implementación/transición. No confundir contribución incremental de la clínica con ingresos de Pabellón Lleno.

## 5. Go-to-Market

Venta directa por fundadores. Priorizar Santiago y Concepción por concentración de infraestructura y acceso del equipo a redes profesionales. Identificar responsables operacionales, conseguir un champion y trabajar con un primer *design partner*.

Embudo exploratorio: 20 establecimientos → 10 conversaciones → 5 diagnósticos → 3 propuestas → 1 piloto. Son metas de actividad, no conversiones históricas.

| Fase del piloto | Entregable | Duración orientativa |
|---|---|---|
| Diagnóstico | Línea base de volumen, tiempos, costos, suspensiones y recuperación manual | 1–2 semanas |
| Adaptación | Protocolos y reglas autorizadas, integración mínima, pruebas sintéticas y supervisión | 1–2 semanas tras autorizaciones |
| Operación controlada | Una unidad CMA de volumen suficiente; automatización gradual | 4–8 semanas |
| Evaluación | Comparación operacional y económica; decisión de contratación | Al cierre |

Antes de usar datos reales: resolver privacidad, seguridad, acceso, integración, protocolos y aprobación institucional. El MVP local no es un sistema listo para producción. Acordar alcance, responsabilidades, criterios de salida y condiciones comerciales del piloto antes de iniciar.

**Land & expand:** unidad CMA → especialidades y pabellones del mismo prestador → red de clínicas → sector público, sujeto a validación, gobernanza e instrumentos de contratación aplicables.

## 6. Validación comercial y operacional

| Hipótesis / métrica | Criterio propuesto |
|---|---|
| Carga laboral automatizable | ≥30% menos tiempo humano por cirugía; medir por rol y actividad |
| Productividad | Cirugías incrementales realizadas frente a línea base comparable; distinguir prevención y reemplazo |
| Retorno económico | Beneficio/costo ≥2×, incluyendo costos adicionales del cliente |
| Seguridad operacional | Cero asignaciones duplicadas y decisiones clínicas autónomas no autorizadas; trazabilidad de decisiones completa |
| Calidad | Medir errores, reprocesos, tiempos de resolución y cumplimiento del protocolo antes/después |
| Viabilidad comercial | Comprador identificado, disposición a pagar y costos de implementación/soporte validados |

Usar línea base comparable por volumen, especialidad, complejidad y disponibilidad de recursos; una comparación antes/después no basta para atribuir causalidad. El piloto puede estimar eficiencia laboral antes de contar con evidencia suficiente sobre suspensiones. Medir costos de telefonía, voz e inferencia por caso y margen incremental por procedimiento. CAC, LTV, retención y escalabilidad siguen sin validar.

## 7. Delivery: mensaje económico

**Más personas operadas con la capacidad quirúrgica existente.** La coordinación automatizada libera tiempo humano, estandariza tareas y permite preservar o recuperar cupos bajo supervisión. La demo acredita ejecución del workflow, no ahorros ni cirugías reales adicionales. Para el jurado: priorizar impacto, diferenciación y flujo funcional; presentar el caso económico como escenario explícitamente hipotético, no como tracción.

## Fuentes y referencias

- [1] [Clínicas de Chile A.G., Dimensionamiento del Sector Salud en Chile — cifras a 2024](https://www.clinicasdechile.cl/biblioteca/dimensionamiento-del-sector-de-salud-en-chile-2024/), pp. 86–87 y 95. La figura 39 contradice el reparto público/privado de la figura 40; se usa solo el total de intervenciones y las tablas de infraestructura verificadas.
- [2] [Corporación Municipal de Lampa — contrato Botlab SpA, ID 1271359-9-LE26](https://corporacionlampa.cl/transparencia/wp-content/uploads/2026/05/Contrato-BOTLAB-ID-1271359-9-LE26.pdf), pp. 2–3.
- [3] Sercomed, ofertas 2026: [agendamiento de exámenes](https://www.chiletrabajos.cl/trabajo/3879048) y [agenda médica](https://www.chiletrabajos.cl/trabajo/3931998). Referencias salariales, no muestra representativa.
- [4] [Servicio Civil, Empleos Públicos — coordinación del proceso quirúrgico electivo](https://www.empleospublicos.cl/pub/convocatorias/avisotrabajoficha.aspx?i=138172). Referencia funcional, no salarial.
- [5] Minsal, Glosa 06, II trimestre 2026, tablas 47–48; fuente y límites registrados en [Domain Discovery, §5](discovery/domain.md#5-incidencias-y-recuperación).
- [6] [Twilio — Voice Pricing Chile](https://www.twilio.com/en-us/voice/pricing/cl).
- [7] [ElevenLabs — ElevenAgents pricing](https://elevenlabs.io/pricing/agents).
- [8] [Mistral — API pricing](https://docs.mistral.ai/inference/pricing).

Tarifas y referencias consultadas el 6 de diciembre de 2026. Las restantes cifras económicas son estimaciones propias y supuestos de planificación.
