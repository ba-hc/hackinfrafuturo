import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/base.css'
import './styles/components.css'
import './styles/grid.css'
import './styles/views.css'
import './styles/landing.css'
import './styles/workspace.css'
import Landing from './Landing'

const Dashboard = lazy(async () => {
  const [app, simulation] = await Promise.all([
    import('./App'),
    import('./data/sim'),
  ])
  simulation.iniciarSimulacion()
  return app
})

const isDashboard = () =>
  Boolean(location.hash && !['#ejemplo', '#inicio'].includes(location.hash))
const dashboard = isDashboard()
// Al salir del tablero se detienen también sus temporizadores y conexiones.
window.addEventListener('hashchange', () => {
  if (dashboard !== isDashboard()) location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={<p role="status">Abriendo el tablero…</p>}>
      {dashboard ? <Dashboard /> : <Landing />}
    </Suspense>
  </StrictMode>,
)
