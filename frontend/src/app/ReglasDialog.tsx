import { useState } from 'react'
import { RotateCcw, Scissors } from 'lucide-react'
import { Confirm, Dialog, useToast } from '../components/ui'
import { useStore, resetDemo } from '../data/store'
import { actualizarConfig } from '../data/actions'
import { useNav } from './nav'

const INTERVALOS = [
  { v: 0.5, label: '30 segundos (demo)' },
  { v: 1, label: '1 minuto' },
  { v: 2, label: '2 minutos' },
  { v: 5, label: '5 minutos' },
  { v: 15, label: '15 minutos' },
  { v: 60, label: '1 hora' },
]

const PLAZOS = [
  { v: 1, label: '1 minuto (demo)' },
  { v: 2, label: '2 minutos' },
  { v: 5, label: '5 minutos' },
  { v: 30, label: '30 minutos' },
  { v: 120, label: '2 horas' },
]

export function ReglasDialog() {
  const { setReglas } = useNav()
  const config = useStore((s) => s.config)
  const toast = useToast()
  const [reset, setReset] = useState(false)
  const close = () => setReglas(false)

  return (
    <Dialog
      title="Reglas de llamadas"
      sub="Ventana, reintentos y plazos de la jornada. Se aplican desde el próximo intento."
      onClose={close}
      width={620}
      foot={
        <button className="btn btn--primary" onClick={close}>
          Listo
        </button>
      }
    >
      <div className="form-grid">
        <label className="field">
          <span className="field__label">Tiempo entre intentos</span>
          <select className="select" value={config.intervaloMin} onChange={(e) => actualizarConfig({ intervaloMin: Number(e.target.value) })}>
            {INTERVALOS.map((o) => (
              <option key={o.v} value={o.v}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field__label">Máximo de intentos por persona</span>
          <select className="select" value={config.maxIntentos} onChange={(e) => actualizarConfig({ maxIntentos: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? 'intento' : 'intentos'}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field__label">Hora de corte de hoy</span>
          <input className="input" type="time" value={config.corte} onChange={(e) => actualizarConfig({ corte: e.target.value })} />
          <span className="field__hint">Después del corte, quien no contestó queda no confirmado.</span>
        </label>
        <label className="field">
          <span className="field__label">Plazo para responder una citación</span>
          <select className="select" value={config.plazoCitacionMin} onChange={(e) => actualizarConfig({ plazoCitacionMin: Number(e.target.value) })}>
            {PLAZOS.map((o) => (
              <option key={o.v} value={o.v}>
                {o.label}
              </option>
            ))}
          </select>
          <span className="field__hint">Si vence, el cupo pasa al siguiente suplente aprobado.</span>
        </label>
      </div>

      <label className="toggle-row">
        <input type="checkbox" className="switch" checked={config.camasDisponibles} onChange={(e) => actualizarConfig({ camasDisponibles: e.target.checked })} />
        <span>
          <strong>Hay cama disponible en el escenario</strong>
          <span className="muted" style={{ display: 'block', fontSize: 'var(--t-small)' }}>
            Candidatos que requieren cama solo son elegibles si está activado.
          </span>
        </span>
      </label>

      <div className="panel" style={{ padding: 'var(--s-4) var(--s-5)' }}>
        <h3 style={{ marginBottom: 'var(--s-2)' }}>Cómo responde la simulación</h3>
        <p className="muted" style={{ fontSize: 'var(--t-small)', marginBottom: 'var(--s-3)' }}>
          Mientras no esté conectado el backend, el último dígito del teléfono de prueba decide qué contesta la persona.
        </p>
        <table className="mini-table">
          <thead>
            <tr>
              <th>Último dígito</th>
              <th>Confirmación</th>
              <th>Sondeo de reemplazo</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="mono">1 2 3 4</td>
              <td>Confirma</td>
              <td>Disponible (el 4 declina al citar)</td>
            </tr>
            <tr>
              <td className="mono">5</td>
              <td>Ocupado y luego confirma</td>
              <td>Disponible con condición</td>
            </tr>
            <tr>
              <td className="mono">6</td>
              <td>No contesta</td>
              <td>No contesta</td>
            </tr>
            <tr>
              <td className="mono">7</td>
              <td>Posterga</td>
              <td>No disponible</td>
            </tr>
            <tr>
              <td className="mono">8</td>
              <td>Alerta: anticoagulante</td>
              <td>Disponible</td>
            </tr>
            <tr>
              <td className="mono">9</td>
              <td>Duda: quiere hablar con su médico</td>
              <td>Disponible con condición</td>
            </tr>
            <tr>
              <td className="mono">0</td>
              <td>Riesgo grave (texto de prueba)</td>
              <td>No disponible</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div style={{ display: 'flex', gap: 'var(--s-2)', flexWrap: 'wrap' }}>
        <button
          className="btn"
          onClick={() => {
            const d = new Date()
            const hh = String(d.getHours()).padStart(2, '0')
            const mm = String(d.getMinutes()).padStart(2, '0')
            actualizarConfig({ corte: `${hh}:${mm}` })
            toast(`Corte fijado a las ${hh}:${mm}. Quien estaba en reintento queda no confirmado.`, { tone: 'ok' })
          }}
        >
          <Scissors size={16} aria-hidden /> Aplicar el corte ahora
        </button>
        <button className="btn btn--danger" onClick={() => setReset(true)}>
          <RotateCcw size={16} aria-hidden /> Restablecer datos de demostración
        </button>
      </div>

      {reset && (
        <Confirm
          title="¿Restablecer los datos de demostración?"
          confirm="Restablecer"
          danger
          onClose={() => setReset(false)}
          onConfirm={() => {
            resetDemo()
            close()
            toast('Escenario de demostración restablecido.', { tone: 'ok' })
          }}
        >
          <p>Se borran las tablas, llamadas, alertas e historial de este navegador y se vuelve al escenario inicial. No se puede deshacer.</p>
        </Confirm>
      )}
    </Dialog>
  )
}
