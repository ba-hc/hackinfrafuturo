# Pabellón Lleno — Lean Canvas v1.0

**Estado:** tesis de negocio inicial consolidada; hipótesis pendientes de validación.  
**Modelo:** HealthTech B2B · Coordinación operacional quirúrgica.

> Más personas operadas con la capacidad quirúrgica existente.

No buscamos resolver todas las listas de espera, sino intervenir sobre uno de los factores que contribuyen a ellas: la pérdida de capacidad quirúrgica por fallas de coordinación.

## 1. Problema

- Suspensiones quirúrgicas potencialmente evitables.
- Capacidad instalada desaprovechada.
- Sobrecarga de coordinación prequirúrgica.

**Alternativas existentes:** coordinación manual, planillas, sistemas hospitalarios y plataformas de automatización y optimización quirúrgica.

## 2. Segmentos de clientes

- **Segmento objetivo:** establecimientos con alto volumen de cirugía electiva.
- **Adoptantes iniciales:** clínicas privadas con unidades de cirugía mayor ambulatoria (CMA) y suficiente volumen de incidencias recuperables.
- **Usuarios:** coordinadores prequirúrgicos y jefaturas de pabellón.
- **Beneficiarios:** pacientes y prestadores de salud.
- **Comprador y sponsor:** responsables institucionales con autoridad para financiar y autorizar un piloto; roles específicos por validar.

## 3. Propuesta única de valor

**Más personas operadas con la capacidad quirúrgica existente.**

Preservar y recuperar capacidad quirúrgica automatizando la coordinación antes de la cirugía.

**Concepto de alto nivel:** una capa agéntica de coordinación prequirúrgica sobre los sistemas existentes.

## 4. Solución

- Confirmación y detección anticipada de impedimentos.
- Coordinación de incidencias y verificación de requisitos y restricciones operacionales.
- Recuperación de cupos mediante reemplazos compatibles y autorizados.

La supervisión humana y la trazabilidad son transversales. El agente no decide aptitud clínica, prioridad ni reasignaciones definitivas.

**MVP de la hackatón:** demostración local del flujo de coordinación sobre un escenario sintético de hospital público chileno. Su alcance funcional se define en [product.md](product.md); la implementación, en [architecture.md](architecture.md). Este recorte no limita la visión comercial del producto.

## 5. Canales

- Venta directa por fundadores.
- Pilotos institucionales y demostración de valor operacional.
- Referencias entre prestadores.
- Expansión dentro de cada institución.

## 6. Fuentes de ingresos

Hipótesis de monetización:

- Licenciamiento institucional recurrente.
- Componente variable por volumen de operación.
- Implementación, integración y soporte.

Precios, unidad de cobro y disposición a pagar pendientes de validación.

## 7. Estructura de costos

- Telefonía, voz e inferencia.
- Infraestructura y almacenamiento.
- Desarrollo y mantenimiento.
- Integración y soporte institucional.

Costos unitarios y márgenes pendientes de estimación y validación.

## 8. Métricas clave

**North Star Metric:** cirugías incrementales efectivamente realizadas respecto a una línea base operacional comparable.

Métricas complementarias:

- Suspensiones evitadas: cirugías realizadas por los pacientes originales tras resolver una incidencia.
- Cupos recuperados efectivamente: cirugías realizadas por reemplazos autorizados.
- Tiempo administrativo de coordinación ahorrado.
- Indicadores de seguridad y cumplimiento operacional.

Distinguir prevención y recuperación sin doble contabilización. Una llamada completada, una alerta detectada o un reemplazo asignado no equivalen a una cirugía incremental realizada. La demo sintética prueba el flujo funcional, no la eficacia clínica ni el impacto económico.

## 9. Ventaja difícil de replicar

**Todavía no establecida.**

Founder-market fit por la experiencia del equipo en salud, operaciones clínicas, desarrollo de software y sistemas agénticos.

Potenciales ventajas futuras: conocimiento operacional acumulado, integraciones institucionales y protocolos adaptados a cada prestador. Su carácter defendible deberá demostrarse.

## Estrategia de entrada al mercado

1. **Núcleo funcional:** demostrar la factibilidad técnica de la coordinación prequirúrgica con el MVP de la hackatón.
2. **Piloto institucional:** validar utilidad, factibilidad y resultados en una unidad CMA de alto volumen.
3. **Comercialización privada:** demostrar retorno operacional y replicar la solución en clínicas.
4. **Expansión pública:** adaptar integraciones, gobernanza y procesos de adquisición institucional.

El modelo operacional público de la demo y la estrategia de entrada comercial privada son decisiones complementarias. Las reglas y los procesos de cada prestador deben validarse localmente.

## Hipótesis críticas pendientes

| Dimensión | Incertidumbre |
|---|---|
| Problema | Proporción de suspensiones realmente abordables y capacidad recuperable frente al proceso actual (H-001, H-002, H-004, H-006). |
| Factibilidad | Disponibilidad de candidatos preparados y acceso autorizado a información (H-003). |
| Cliente | Quién autoriza, compra y financia la solución (H-005). |
| Monetización | Disposición a pagar y unidad de cobro. |
| Rentabilidad | Costos de implementación y operación. |
| Diferenciación | Superioridad demostrable frente a las alternativas; exclusividad local no validada (H-009). |
| Gobernanza | Encaje regulatorio y aceptación institucional de los reemplazos autorizados (H-010, H-011). |

Las hipótesis y sus criterios de validación se mantienen en los documentos de discovery y el registro de experimentos. El dimensionamiento de mercado (TAM, SAM, SOM), pricing y unit economics se desarrollarán en Business & Delivery.

## Referencias internas

- [Investigación del problema](problem-research.md)
- [Domain Discovery](discovery/domain.md)
- [Benchmark competitivo](discovery/benchmark.md)
- [Evidencias](discovery/evidencias.csv)
- [Experimentos](discovery/experimentos.csv)
