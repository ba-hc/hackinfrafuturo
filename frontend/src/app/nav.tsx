import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { nextWorkday } from '../data/format'
import { getState } from '../data/store'

/**
 * El tablero es el escenario en vivo (Eloísa + pabellones). La tabla editable,
 * los preparados y la jornada son herramientas secundarias del menú.
 */
export type Vista = 'tablero' | 'tabla_completa' | 'preparados' | 'jornada'

/** Ruta de cada vista. La tabla completa conserva la ruta histórica #/tabla. */
const RUTA: Record<Vista, string> = {
  tablero: '#/tablero',
  tabla_completa: '#/tabla',
  preparados: '#/preparados',
  jornada: '#/jornada',
}
/** Pestañas del panel derecho del tablero. */
export type PanelTab = 'vivo' | 'decisiones' | 'reemplazos'
export type MovilVista = 'tabla' | 'panel'

export interface Foco {
  fila?: string
  alerta?: string
  reemplazo?: string
}

export interface IrOpts {
  panelTab?: PanelTab
  filaId?: string | null
  alerta?: string
  reemplazo?: string
}

export interface NavApi {
  vista: Vista
  ir: (v: Vista, opts?: IrOpts) => void
  panelTab: PanelTab
  setPanelTab: (t: PanelTab) => void
  filaActiva: string | null
  seleccionarFila: (id: string | null) => void
  foco: Foco
  fecha: string
  setFecha: (f: string) => void
  reglas: boolean
  setReglas: (v: boolean) => void
  /** Solo en pantallas de 860px o menos: qué columna del tablero se ve. */
  movilVista: MovilVista
  setMovilVista: (m: MovilVista) => void
}

const Ctx = createContext<NavApi | null>(null)

/** Hash actual y rutas antiguas (#/alertas, #/reemplazos, #/cierre, #/historial). */
function leerHash(): { vista: Vista; panelTab?: PanelTab } {
  const h = location.hash.replace(/^#\/?/, '').split('?')[0]
  switch (h) {
    case 'tabla':
      return { vista: 'tabla_completa' }
    case 'preparados':
      return { vista: 'preparados' }
    case 'jornada':
    case 'cierre':
    case 'historial':
      return { vista: 'jornada' }
    case 'alertas':
    case 'decisiones':
      return { vista: 'tablero', panelTab: 'decisiones' }
    case 'reemplazos':
      return { vista: 'tablero', panelTab: 'reemplazos' }
    default:
      return { vista: 'tablero' }
  }
}

function fechaInicial(): string {
  const guardada = sessionStorage.getItem('cq:fecha')
  if (guardada && /^\d{4}-\d{2}-\d{2}$/.test(guardada)) return guardada
  // Próximo día hábil si tiene cirugías; si no, el primer día con datos.
  const s = getState()
  const prox = nextWorkday()
  return s.filas.some((f) => f.fecha === prox) ? prox : (s.filas[0]?.fecha ?? prox)
}

/** Primera cirugía del día (por hora y pabellón), para que el panel no parta en blanco. */
function primeraFila(fecha: string): string | null {
  const delDia = getState().filas.filter((f) => f.fecha === fecha)
  if (!delDia.length) return null
  const orden = (f: (typeof delDia)[number]) => `${f.hora || '99:99'} ${f.pabellon}`
  return delDia.reduce((a, b) => (orden(b) < orden(a) ? b : a)).id
}

function conTransicion(aplicar: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown }
  const reducido = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (typeof doc.startViewTransition === 'function' && !reducido) doc.startViewTransition(() => flushSync(aplicar))
  else aplicar()
}

export function NavProvider({ children }: { children: ReactNode }) {
  const [inicio] = useState(leerHash)
  const [vista, setVista] = useState<Vista>(inicio.vista)
  const [panelTab, setPanelTab] = useState<PanelTab>(inicio.panelTab ?? 'vivo')
  const [foco, setFoco] = useState<Foco>({})
  const [fecha, setFechaState] = useState(fechaInicial)
  const [filaActiva, setFilaActiva] = useState<string | null>(() => primeraFila(fecha))
  const [reglas, setReglas] = useState(false)
  const [movilVista, setMovilVista] = useState<MovilVista>(inicio.panelTab ? 'panel' : 'tabla')

  const vistaRef = useRef(vista)
  useEffect(() => {
    vistaRef.current = vista
  }, [vista])

  // Atrás/adelante del navegador y enlaces antiguos.
  useEffect(() => {
    const on = () => {
      const h = leerHash()
      const aplicar = () => {
        if (h.panelTab) setPanelTab(h.panelTab)
        setVista(h.vista)
      }
      if (h.vista !== vistaRef.current) conTransicion(aplicar)
      else aplicar()
    }
    window.addEventListener('popstate', on)
    window.addEventListener('hashchange', on)
    return () => {
      window.removeEventListener('popstate', on)
      window.removeEventListener('hashchange', on)
    }
  }, [])

  const ir = useCallback((v: Vista, opts: IrOpts = {}) => {
    const aplicar = () => {
      setFoco({ fila: opts.filaId ?? undefined, alerta: opts.alerta, reemplazo: opts.reemplazo })
      if (opts.filaId !== undefined) setFilaActiva(opts.filaId)
      if (opts.panelTab) {
        setPanelTab(opts.panelTab)
        setMovilVista('panel')
      }
      setVista(v)
    }
    // pushState no dispara hashchange: el estado lo aplica esta función.
    if (location.hash !== RUTA[v]) history.pushState(null, '', RUTA[v])
    if (v !== vistaRef.current) conTransicion(aplicar)
    else aplicar()
  }, [])

  const setFecha = useCallback((f: string) => {
    sessionStorage.setItem('cq:fecha', f)
    setFechaState(f)
  }, [])

  const api = useMemo<NavApi>(
    () => ({
      vista,
      ir,
      panelTab,
      setPanelTab,
      filaActiva,
      seleccionarFila: setFilaActiva,
      foco,
      fecha,
      setFecha,
      reglas,
      setReglas,
      movilVista,
      setMovilVista,
    }),
    [vista, ir, panelTab, filaActiva, foco, fecha, setFecha, reglas, movilVista],
  )
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>
}

export function useNav(): NavApi {
  const v = useContext(Ctx)
  if (!v) throw new Error('useNav fuera de NavProvider')
  return v
}
