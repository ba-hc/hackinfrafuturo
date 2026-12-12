import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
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
  tablero: 'En vivo',
  tabla_completa: 'Tabla quirúrgica',
  preparados: 'Pacientes preparados',
  jornada: 'Jornada',
}

/** Barra discreta de las herramientas secundarias: una sola salida, de vuelta al escenario. */
function VolverAlEscenario() {
  const { ir } = useNav()
  return (
    <div className="flex shrink-0 items-center border-b border-[#ECE5DD] bg-[rgba(255,255,255,0.6)] px-2 py-1.5 min-[560px]:px-4">
      <button
        type="button"
        onClick={() => ir('tablero')}
        className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border-0 bg-transparent px-2 text-[13px] font-medium text-[#B0502C] transition-[background-color] duration-150 hover:bg-[#FBEDE4] active:translate-y-px"
      >
        <ArrowLeft size={16} aria-hidden />
        Volver al escenario en vivo
      </button>
    </div>
  )
}

function Shell() {
  const { vista, ir, reglas, setReglas, fecha, setFecha, filaActiva } = useNav()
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
        onChangeFecha={setFecha}
        onNavigate={ir}
        onOpenReglas={() => setReglas(true)}
        filaActiva={filaActiva}
        demoAbierto={demoAbierto}
        onDemoOpenChange={setDemoAbierto}
        onJuradoCalled={onJuradoCalled}
      />
      <main className="main" id="contenido" tabIndex={-1} data-vista={vista}>
        {vista === 'tablero' ? (
          <AutopilotView onAbrirDemo={() => setDemoAbierto(true)} />
        ) : (
          <>
            <VolverAlEscenario />
            {vista === 'tabla_completa' && <TablaView />}
            {vista === 'preparados' && <PreparadosView />}
            {vista === 'jornada' && <JornadaView />}
          </>
        )}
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
