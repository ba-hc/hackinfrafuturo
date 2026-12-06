import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { nextWorkday } from '../data/format'
import { getState } from '../data/store'

export type Vista = 'tabla' | 'preparados' | 'alertas' | 'reemplazos' | 'historial' | 'cierre'
const VISTAS: Vista[] = ['tabla', 'preparados', 'alertas', 'reemplazos', 'historial', 'cierre']

interface Foco {
  fila?: string
  reemplazo?: string
  alerta?: string
}

interface NavApi {
  vista: Vista
  ir: (v: Vista, foco?: Foco) => void
  foco: Foco
  fecha: string
  setFecha: (f: string) => void
  filaAbierta: string | null
  abrirFila: (id: string | null) => void
  reglas: boolean
  setReglas: (v: boolean) => void
}

const Ctx = createContext<NavApi | null>(null)

function leerHash(): Vista {
  const v = location.hash.replace(/^#\/?/, '').split('?')[0] as Vista
  return VISTAS.includes(v) ? v : 'tabla'
}

function fechaInicial(): string {
  const guardada = sessionStorage.getItem('cq:fecha')
  if (guardada && /^\d{4}-\d{2}-\d{2}$/.test(guardada)) return guardada
  // Día con más cirugías por confirmar, o el próximo día hábil.
  const s = getState()
  const prox = nextWorkday()
  return s.filas.some((f) => f.fecha === prox) ? prox : (s.filas[0]?.fecha ?? prox)
}

export function NavProvider({ children }: { children: ReactNode }) {
  const [vista, setVista] = useState<Vista>(leerHash)
  const [foco, setFoco] = useState<Foco>({})
  const [fecha, setFechaState] = useState(fechaInicial)
  const [filaAbierta, setFilaAbierta] = useState<string | null>(null)
  const [reglas, setReglas] = useState(false)

  useEffect(() => {
    const on = () => setVista(leerHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  const ir = useCallback((v: Vista, f: Foco = {}) => {
    setFoco(f)
    if (location.hash !== `#/${v}`) location.hash = `/${v}`
    setVista(v)
  }, [])

  const setFecha = useCallback((f: string) => {
    sessionStorage.setItem('cq:fecha', f)
    setFechaState(f)
  }, [])

  const api = useMemo<NavApi>(
    () => ({ vista, ir, foco, fecha, setFecha, filaAbierta, abrirFila: setFilaAbierta, reglas, setReglas }),
    [vista, ir, foco, fecha, setFecha, filaAbierta, reglas],
  )
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>
}

export function useNav(): NavApi {
  const v = useContext(Ctx)
  if (!v) throw new Error('useNav fuera de NavProvider')
  return v
}
