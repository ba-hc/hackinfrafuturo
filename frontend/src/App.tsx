import { useEffect, useState } from 'react'
import { NavProvider, useNav } from './app/nav'
import { Sidebar } from './app/Sidebar'
import { FilaDrawer } from './app/FilaDrawer'
import { ReglasDialog } from './app/ReglasDialog'
import { ToastProvider } from './components/ui'
import { TablaView } from './views/TablaView'
import { PreparadosView } from './views/PreparadosView'
import { AlertasView } from './views/AlertasView'
import { ReemplazosView } from './views/ReemplazosView'
import { HistorialView } from './views/HistorialView'
import { CierreView } from './views/CierreView'

function useCompact() {
  const [manual, setManual] = useState<boolean | null>(() => {
    const v = localStorage.getItem('cq:menu')
    return v === null ? null : v === 'compacto'
  })
  const [narrow, setNarrow] = useState(() => window.innerWidth < 1280)
  useEffect(() => {
    const on = () => setNarrow(window.innerWidth < 1280)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  const compact = manual ?? narrow
  const toggle = () => {
    const next = !compact
    localStorage.setItem('cq:menu', next ? 'compacto' : 'amplio')
    setManual(next)
  }
  return { compact, toggle }
}

function Shell() {
  const { vista, filaAbierta, reglas } = useNav()
  const { compact, toggle } = useCompact()

  useEffect(() => {
    const titulos: Record<string, string> = {
      tabla: 'Tabla quirúrgica',
      preparados: 'Pacientes preparados',
      alertas: 'Alertas',
      reemplazos: 'Cupos y reemplazos',
      historial: 'Historial',
      cierre: 'Cierre de jornada',
    }
    document.title = `${titulos[vista]} · Coordinación quirúrgica`
  }, [vista])

  return (
    <div className="app" data-compact={compact}>
      <a className="skip-link" href="#contenido">
        Saltar al contenido
      </a>
      <Sidebar compact={compact} onToggle={toggle} />
      <main className="main" id="contenido" tabIndex={-1}>
        {vista === 'tabla' && <TablaView />}
        {vista === 'preparados' && <PreparadosView />}
        {vista === 'alertas' && <AlertasView />}
        {vista === 'reemplazos' && <ReemplazosView />}
        {vista === 'historial' && <HistorialView />}
        {vista === 'cierre' && <CierreView />}
      </main>
      {filaAbierta && <FilaDrawer />}
      {reglas && <ReglasDialog />}
    </div>
  )
}

export default function App() {
  return (
    <ToastProvider>
      <NavProvider>
        <Shell />
      </NavProvider>
    </ToastProvider>
  )
}
