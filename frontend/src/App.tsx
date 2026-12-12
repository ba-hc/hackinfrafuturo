import { useCallback, useEffect, useState } from 'react'
import './styles/components.css'
import './styles/grid.css'
import './styles/views.css'
import './styles/desk.css'
import './styles/studio.css'
import { gsap, useMotion } from './motion'
import { NavProvider, useNav, type Vista } from './app/nav'
import { ReglasDialog } from './app/ReglasDialog'
import { MinimalHeader } from './components/header/MinimalHeader'
import { ToastProvider } from './components/ui'
import { nextWorkday } from './data/format'
import { getState } from './data/store'
import { AutopilotView } from './views/AutopilotView'
import { TablaView } from './views/TablaView'
import { PreparadosView } from './views/PreparadosView'
import { JornadaView } from './views/JornadaView'

const titulos: Record<Vista, string> = {
  tablero: 'Agenda de pabellones',
  tabla_completa: 'Tabla quirúrgica',
  preparados: 'Pacientes preparados',
  jornada: 'Jornada',
}

function Shell() {
  const { vista, ir, reglas, setReglas, fecha, setFecha, filaActiva } = useNav()
  const content = useMotion<HTMLElement>(vista, (el) => {
    gsap.from(el.children, { opacity: 0.5, y: 6, duration: 0.22, ease: 'power3.out', clearProps: 'opacity,transform' })
  })
  const [demoAbierto, setDemoAbierto] = useState(false)

  useEffect(() => {
    document.title = `${titulos[vista]} · Alba Salud`
  }, [vista])

  // Desde cualquier vista, la llamada de demo vuelve al escenario con su cupo en foco.
  const onJuradoCalled = useCallback(
    (filaId: string, fechaCupo?: string) => {
      const fila = getState().filas.find((f) => f.id === filaId)
      setFecha(fechaCupo || fila?.fecha || nextWorkday())
      ir('tablero', { filaId })
    },
    [ir, setFecha],
  )

  return (
    <div className="app">
      {/* Sin cambiar el hash: un enlace a #contenido sacaría al tablero desde otra vista. */}
      <a
        className="skip-link"
        href="#contenido"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('contenido')?.focus()
        }}
      >
        Saltar al contenido
      </a>
      <MinimalHeader
        fecha={fecha}
        vista={vista}
        onNavigate={ir}
        onOpenReglas={() => setReglas(true)}
        filaActiva={filaActiva}
        demoAbierto={demoAbierto}
        onDemoOpenChange={setDemoAbierto}
        onJuradoCalled={onJuradoCalled}
      />
      <main ref={content} className="main" id="contenido" tabIndex={-1} data-vista={vista}>
        {vista === 'tablero' && <AutopilotView onAbrirDemo={() => setDemoAbierto(true)} />}
        {vista === 'tabla_completa' && <TablaView />}
        {vista === 'preparados' && <PreparadosView />}
        {vista === 'jornada' && <JornadaView />}
      </main>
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
