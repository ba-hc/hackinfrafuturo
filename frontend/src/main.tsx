import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/base.css'
import './styles/landing.css'
import Landing from './Landing'

// El simulador y la conexión local solo se inician dentro del tablero.
// Al salir se descarga la aplicación, incluidos sus temporizadores.
const Dashboard = lazy(async () => {
  const [app, simulation] = await Promise.all([import('./App'), import('./data/sim')])
  simulation.iniciarSimulacion()
  return app
})
const inApp = () => /^#\/?(tablero|tabla|preparados|jornada|cierre|historial|alertas|decisiones|reemplazos)(\?|$)/.test(location.hash)
const dashboard = inApp()
if (dashboard) document.documentElement.classList.add('in-app')
window.addEventListener('hashchange', () => {
  if (inApp() !== dashboard) location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={<p role="status">Abriendo el tablero…</p>}>{dashboard ? <Dashboard /> : <Landing />}</Suspense>
  </StrictMode>,
)
