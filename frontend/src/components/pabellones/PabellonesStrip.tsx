import { useEffect, useId, useMemo, useRef } from 'react'
import { useReducedMotion } from 'motion/react'
import { Plus, Upload } from 'lucide-react'
import type { Fila } from '../../data/types'
import { useStore } from '../../data/store'
import { plural } from '../../data/format'
import { cn } from '../../lib/utils'
import { BoardingPassCard, enRiesgo } from './BoardingPassCard'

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

const accionPie =
  'inline-flex h-8 items-center gap-1.5 rounded-[8px] border-0 bg-transparent px-2.5 text-[13px]! font-medium! leading-none! text-[#116469]! transition-[background-color,translate] duration-150 hover:bg-[#E6F6F7] active:translate-y-px'

export function PabellonesStrip({ fecha, filaActiva = null, onSelectFila, onNuevaCirugia, onImportarCsv, className }: PabellonesStripProps) {
  const estado = useStore((s) => s)
  const reduce = useReducedMotion()
  const tituloId = useId()
  const listaRef = useRef<HTMLOListElement>(null)

  const filas = useMemo(() => estado.filas.filter((f) => f.fecha === fecha).sort(cronologico), [estado.filas, fecha])
  const nRiesgo = filas.filter(enRiesgo).length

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
      className={cn('flex h-full min-h-0 flex-col bg-[#F7FAFA] [--bp-ground:#F7FAFA]', className)}
    >
      <header className="flex shrink-0 items-baseline justify-between gap-3 px-4 pt-4 pb-3">
        <h2 id={tituloId}>Pabellones</h2>
        {filas.length > 0 && (
          <span className="text-[13px] text-[#4E6467] tabular-nums">
            {plural(filas.length, 'cirugía', 'cirugías')}
            {nRiesgo > 0 && (
              <>
                {' · '}
                <span className="font-medium text-[#B45309]">{nRiesgo} en riesgo</span>
              </>
            )}
          </span>
        )}
      </header>

      {filas.length > 0 ? (
        <ol ref={listaRef} className="m-0 flex min-h-0 flex-1 list-none flex-col gap-3 overflow-y-auto overscroll-contain px-4 pt-1.5 pb-4" aria-label="Cupos del día en orden de hora">
          {filas.map((f) => (
            <li key={f.id}>
              <BoardingPassCard fila={f} estado={estado} activa={f.id === filaActiva} onSelect={onSelectFila} />
            </li>
          ))}
        </ol>
      ) : (
        <div className="flex flex-1 flex-col items-start gap-1 px-4 pt-2">
          <span className="text-[15px] font-medium text-[#0F1B1C]">No hay cirugías para este día.</span>
          <span className="text-[13px] text-[#4E6467]">Agrega una cirugía o importa la tabla quirúrgica en CSV.</span>
        </div>
      )}

      <footer className="flex shrink-0 items-center gap-1 border-t border-[#E3ECEC] px-2 py-2">
        <button type="button" className={accionPie} onClick={onNuevaCirugia}>
          <Plus size={16} aria-hidden />
          Nueva cirugía
        </button>
        <button type="button" className={accionPie} onClick={onImportarCsv}>
          <Upload size={16} aria-hidden />
          Importar CSV
        </button>
      </footer>
    </section>
  )
}
