import { Fragment, useEffect, useId, useMemo, useRef, type ReactNode } from 'react'
import { useReducedMotion } from 'motion/react'
import { AlertTriangle, Megaphone, PhoneForwarded, Plus, Upload } from 'lucide-react'
import type { Fila, Reemplazo } from '../../data/types'
import { useStore } from '../../data/store'
import { nombreCorto, plural } from '../../data/format'
import { avisarCambio } from '../../data/sim'
import { useToast } from '../ui'
import { cn } from '../../lib/utils'
import { ANCHO_TALON, BoardingPassCard, Perforacion, cupoProtegido, enRiesgo, pabCorto, reemplazoVigente } from './BoardingPassCard'

// Plano secundario del tablero: los cupos del día en orden cronológico, como
// una tira de boarding passes. El foco de una tarjeta lo recibe el escenario
// de Eloísa a través de onSelectFila.

export interface PabellonesStripProps {
  /** Día visible (aaaa-mm-dd). */
  fecha: string
  /** Cirugía enfocada en el escenario de Eloísa. */
  filaActiva?: string | null
  onSelectFila: (filaId: string) => void
  onNuevaCirugia: () => void
  onImportarCsv: () => void
  className?: string
}

const ORDEN_PABELLON = new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' })

function cronologico(a: Fila, b: Fila): number {
  const ha = /^\d{2}:\d{2}$/.test(a.hora) ? a.hora : '99:99'
  const hb = /^\d{2}:\d{2}$/.test(b.hora) ? b.hora : '99:99'
  return ha.localeCompare(hb) || ORDEN_PABELLON.compare(a.pabellon, b.pabellon)
}

// ---------- Impacto en producción ----------

interface ResumenDia {
  /** Minutos de pabellón que se siguen gestionando (sin las suspendidas). */
  gestion: number
  /** Minutos confirmados por su paciente o rescatados con un reemplazo. */
  protegidos: number
  nRiesgo: number
  /** Algún cupo en riesgo ya tiene un caso de reemplazo abierto. */
  reemplazo: boolean
}

function resumirDia(filas: Fila[], reemplazos: Reemplazo[]): ResumenDia {
  const r: ResumenDia = { gestion: 0, protegidos: 0, nRiesgo: 0, reemplazo: false }
  for (const f of filas) {
    const min = f.duracion ?? 0
    if (f.estadoCirugia !== 'suspendida') r.gestion += min
    if (cupoProtegido(f)) r.protegidos += min
    if (enRiesgo(f)) {
      r.nRiesgo++
      if (reemplazoVigente(f.id, reemplazos)) r.reemplazo = true
    }
  }
  return r
}

const MINUTOS = new Intl.NumberFormat('es-CL')

/** Duración en IBM Plex Mono a 12px, ópticamente igual al Outfit de 13px que la rodea. */
function Min({ n }: { n: number }) {
  return <span className="font-mono text-[12px] tabular-nums">{MINUTOS.format(n)}</span>
}

/**
 * Una sola línea de contexto, no un KPI: cuánto pabellón está en juego y qué
 * lo amenaza. El riesgo manda; sin riesgo, se cuenta lo ya protegido.
 */
function MetricaDia({ r }: { r: ResumenDia }) {
  const partes: { key: string; nodo: ReactNode }[] = []
  if (r.gestion > 0) {
    partes.push({
      key: 'gestion',
      nodo: (
        <span>
          <Min n={r.gestion} /> min de pabellón en gestión
        </span>
      ),
    })
  }
  if (r.nRiesgo > 0) {
    partes.push({
      key: 'riesgo',
      nodo: (
        <span className="font-medium whitespace-nowrap text-[#86600A]">
          {/* Centrado óptico con la altura de mayúsculas de Outfit a 13px. */}
          <AlertTriangle size={13} strokeWidth={2} aria-hidden className="mr-1 inline-block align-[-2px] text-[#A87C00]" />
          {r.nRiesgo} en riesgo
        </span>
      ),
    })
    if (r.reemplazo) partes.push({ key: 'reemplazo', nodo: <span className="whitespace-nowrap text-[#221C18]">Reemplazo en curso</span> })
  } else if (r.protegidos > 0) {
    partes.push({
      key: 'protegidos',
      nodo: (
        <span className="font-medium whitespace-nowrap text-[#B0502C]">
          <Min n={r.protegidos} /> min protegidos
        </span>
      ),
    })
  }
  if (!partes.length) return null

  // El punto queda pegado a la parte anterior (espacio duro): nunca abre un renglón.
  return (
    <p className="text-[13px] leading-snug text-[#5E544C]">
      {partes.map((p, k) => (
        <Fragment key={p.key}>
          {k > 0 && (
            <>
              <span aria-hidden="true" className="text-[#9A8F85]">
                {' ·'}
              </span>
              <span className="sr-only">,</span>{' '}
            </>
          )}
          {p.nodo}
        </Fragment>
      ))}
    </p>
  )
}

// ---------- Estado vacío ----------

/** Tarjeta en blanco limpia cuando aún no se cargan pacientes para el día. */
function EstadoVacio() {
  const tituloId = useId()
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 pt-1.5 pb-4">
      <section aria-labelledby={tituloId} className="rounded-[12px] border border-[#ECE5DD] bg-white">
        <div className="flex items-stretch">
          <span aria-hidden="true" className={cn('flex shrink-0 flex-col justify-center gap-1.5 py-3.5 pr-3 pl-4', ANCHO_TALON)}>
            <span className="font-mono text-[20px] leading-none font-medium tracking-[-0.02em] whitespace-nowrap text-[#D6CCC1] tabular-nums">
              --:--
            </span>
            <span className="text-[13px] leading-tight font-medium whitespace-nowrap text-[#9A8F85]">Sin cupo</span>
          </span>
          <Perforacion notch="border-[#ECE5DD]" perf="text-[#D6CCC1]" />
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 py-3.5 pr-4 pl-4">
            <h3 id={tituloId} className="text-[15px] leading-snug font-semibold tracking-[-0.005em] text-[#221C18] [text-wrap:balance]">
              Sin pacientes cargados
            </h3>
            <p className="text-[13px] leading-snug text-[#5E544C] [text-wrap:pretty]">
              Usa «Iniciar demo» para preparar titular y reemplazo.
            </p>
          </div>
        </div>
      </section>
    </div>
  )
}

// ---------- Tira ----------

const accionPie =
  'inline-flex h-8 items-center gap-1.5 rounded-[8px] border-0 bg-transparent px-2.5 text-[13px]! font-medium! leading-none! text-[#B0502C]! transition-[background-color,translate] duration-150 hover:bg-[#FBEDE4] active:translate-y-px'

export function PabellonesStrip({ fecha, filaActiva = null, onSelectFila, onNuevaCirugia, onImportarCsv, className }: PabellonesStripProps) {
  const estado = useStore((s) => s)
  const toast = useToast()
  const reduce = useReducedMotion()
  const tituloId = useId()
  const listaRef = useRef<HTMLDivElement>(null)

  const filas = useMemo(() => estado.filas.filter((f) => f.fecha === fecha).sort(cronologico), [estado.filas, fecha])
  const resumen = useMemo(() => resumirDia(filas, estado.reemplazos), [filas, estado.reemplazos])
  const pendientesHumano = useMemo(
    () => filas.filter((f): f is Fila & { original: NonNullable<Fila['original']> } => f.estadoCupo === 'reasignado' && f.original !== null),
    [filas],
  )
  const hayFilas = filas.length > 0

  // Si el foco llega desde otro lugar (isla, jurado), la tarjeta entra a la vista.
  // Solo se desplaza la lista por dentro, y solo si tiene scroll propio (escritorio).
  // En móvil la lista crece con su contenido; scrollIntoView movería la página
  // completa y se saltaría el encabezado del escenario.
  useEffect(() => {
    if (!filaActiva) return
    const lista = listaRef.current
    if (!lista || lista.scrollHeight <= lista.clientHeight + 2) return
    const el = lista.querySelector<HTMLElement>(`[data-fila-id="${CSS.escape(filaActiva)}"]`)
    if (!el) return

    // Posición de la tarjeta dentro del contenido desplazable de la lista.
    const caja = lista.getBoundingClientRect()
    const tarjeta = el.getBoundingClientRect()
    const estilo = getComputedStyle(lista)
    const margenArriba = parseFloat(estilo.paddingTop) || 0
    const margenAbajo = parseFloat(estilo.paddingBottom) || 0
    const arriba = tarjeta.top - caja.top - lista.clientTop + lista.scrollTop
    const abajo = arriba + tarjeta.height

    // Equivalente a block: 'nearest', respetando el relleno de la lista.
    const visibleArriba = lista.scrollTop + margenArriba
    const visibleAbajo = lista.scrollTop + lista.clientHeight - margenAbajo
    let destino: number | null = null
    if (arriba < visibleArriba || tarjeta.height > visibleAbajo - visibleArriba) destino = arriba - margenArriba
    else if (abajo > visibleAbajo) destino = abajo - lista.clientHeight + margenAbajo
    if (destino == null) return

    const max = lista.scrollHeight - lista.clientHeight
    lista.scrollTo({ top: Math.min(Math.max(destino, 0), max), behavior: reduce ? 'auto' : 'smooth' })
  }, [filaActiva, filas.length, reduce])

  return (
    <section
      aria-labelledby={tituloId}
      className={cn('flex h-full min-h-0 flex-col bg-[#F7F6F4] [--bp-ground:#F7F6F4]', className)}
    >
      <header className="flex shrink-0 flex-col gap-1 px-4 pt-4 pb-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id={tituloId}>Pabellones</h2>
          {hayFilas && <span className="text-[13px] whitespace-nowrap text-[#5E544C] tabular-nums">{plural(filas.length, 'cirugía', 'cirugías')}</span>}
        </div>
        {hayFilas && <MetricaDia r={resumen} />}
      </header>

      {hayFilas ? (
        <>
          <div
            ref={listaRef}
            className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 pt-1.5 pb-4 [scrollbar-color:#C5D5D7_transparent] [scrollbar-width:thin]"
          >
            <ol className="m-0 flex list-none flex-col gap-3 p-0" aria-label="Cupos del día en orden de hora">
              {filas.map((f) => (
                <li key={f.id}>
                  <BoardingPassCard fila={f} estado={estado} activa={f.id === filaActiva} onSelect={onSelectFila} />
                </li>
              ))}
            </ol>

            {pendientesHumano.length > 0 && (
              <section aria-label="Pendientes de llamada humana" className="flex flex-col gap-2">
                <header className="flex items-baseline justify-between gap-2 px-0.5">
                  <h3 className="m-0 text-[13px] font-semibold tracking-normal text-[#7A5506]">Pendientes de llamada humana</h3>
                  <span className="text-[12px] font-medium text-[#86600A] tabular-nums">{pendientesHumano.length}</span>
                </header>
                <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                  {pendientesHumano.map((f) => (
                    <li key={`orig-${f.id}`} className="rounded-[12px] border border-[#EBDCA6] bg-[#FFFDF5] p-3.5 shadow-[0_1px_2px_rgba(34, 28, 24,0.03)]">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#FCF4D4] text-[#86600A]" aria-hidden="true">
                            <PhoneForwarded size={14} strokeWidth={2} />
                          </span>
                          <span className="truncate text-[15px] leading-snug font-semibold text-[#221C18]">{f.original.paciente}</span>
                        </div>
                        <span className="shrink-0 rounded-full bg-[#FCF4D4] px-2 py-0.5 text-[12px] font-medium whitespace-nowrap text-[#7A5506]">
                          Pendiente de reagendar
                        </span>
                      </div>

                      <p className="mt-2 mb-0 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12.5px] leading-snug text-[#5E544C]">
                        {f.original.telefono && <span className="font-mono text-[12px] tabular-nums">{f.original.telefono}</span>}
                        {f.original.telefono && <span aria-hidden="true">·</span>}
                        <span>
                          Liberó {f.hora} ({pabCorto(f.pabellon)})
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Cubierto por {nombreCorto(f.paciente)}</span>
                      </p>

                      <div className="mt-2.5 flex items-center justify-between gap-2 border-0 border-t border-dashed border-[#EBDCA6] pt-2">
                        {f.avisoCambio === 'pendiente' ? (
                          <button
                            type="button"
                            onClick={() => {
                              const r = avisarCambio(f.id)
                              toast(r.mensaje, { tone: r.ok ? 'ok' : 'bad' })
                            }}
                            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[7px] border border-[#D9C072] bg-white px-2.5 text-[12.5px] font-medium text-[#7A5506] transition-[background-color,border-color] duration-150 hover:border-[#A87C00] hover:bg-[#FCF4D4]"
                          >
                            <Megaphone size={13} aria-hidden="true" />
                            Avisar cambio
                          </button>
                        ) : (
                          <span className="text-[12px] leading-snug text-[#6B5310]">
                            {f.avisoCambio === 'hecho' ? 'Aviso de cambio enviado · coordinar nueva hora' : 'Seguimiento humano para coordinar nueva hora'}
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          {/* Con cupos, las vías de entrada viven en el pie; vacía, las explica la tarjeta. */}
          <footer className="flex shrink-0 items-center gap-1 border-t border-[#ECE5DD] px-2 py-2">
            <button type="button" className={accionPie} onClick={onNuevaCirugia}>
              <Plus size={16} aria-hidden />
              Nueva cirugía
            </button>
            <button type="button" className={accionPie} onClick={onImportarCsv}>
              <Upload size={16} aria-hidden />
              Importar CSV
            </button>
          </footer>
        </>
      ) : (
        <EstadoVacio />
      )}
    </section>
  )
}
