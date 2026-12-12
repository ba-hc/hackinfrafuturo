import { useEffect, useState } from 'react'
import { DropdownMenu } from 'radix-ui'
import { CalendarRange, ChevronDown, ClipboardList, PhoneCall, RefreshCw, Settings2, Table2, Users, RotateCcw } from 'lucide-react'
import type { Vista } from '../../app/nav'
import { AlbaLogo } from '../brand/AlbaLogo'
import { JuryCallPopover } from '../jury/JuryCallPopover'
import { Confirm, useToast } from '../ui'
import { fijarFechaBackend, reconectarBackend, suscribirAvisosBackend, useBackendStatus } from '../../data/backendBridge'
import { cancelarDemoConRespuesta } from '../../data/sim'

const destinations = [
  { id: 'tablero', name: 'Tablero', icon: CalendarRange },
  { id: 'tabla_completa', name: 'Tabla', icon: Table2 },
  { id: 'preparados', name: 'Preparados', icon: Users },
  { id: 'jornada', name: 'Jornada', icon: ClipboardList },
] as const

interface HeaderProps {
  fecha: string
  vista: Vista
  onNavigate: (v: Vista) => void
  onOpenReglas: () => void
  filaActiva: string | null
  demoAbierto: boolean
  onDemoOpenChange: (open: boolean) => void
  onJuradoCalled: (filaId: string, fecha?: string) => void
}

export function MinimalHeader({ fecha, vista, onNavigate, onOpenReglas, filaActiva, demoAbierto, onDemoOpenChange, onJuradoCalled }: HeaderProps) {
  const toast = useToast()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const status = useBackendStatus()
  const connecting = status.estado === 'conectando'
  const real = status.modo === 'api'
  useEffect(() => {
    fijarFechaBackend(fecha)
  }, [fecha])
  useEffect(() => suscribirAvisosBackend((a) => toast(a.mensaje, { tone: a.tono, ms: a.tono === 'bad' ? 6500 : undefined })), [toast])
  async function reset() {
    if (busy) return
    setBusy(true)
    try {
      const result = await cancelarDemoConRespuesta(filaActiva)
      toast(result.mensaje, { tone: result.ok ? 'ok' : 'bad' })
      setConfirm(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <header className="appbar">
        <a href="#inicio" aria-label="Alba Salud, volver a la portada">
          <AlbaLogo width={138} ariaHidden />
        </a>
        <nav aria-label="Secciones del tablero">
          {destinations.map(({ id, name, icon: Icon }) => (
            <button key={id} aria-current={vista === id ? 'page' : undefined} onClick={() => onNavigate(id)}>
              <Icon size={17} aria-hidden />
              {name}
            </button>
          ))}
        </nav>
        <div className="rail-art" aria-hidden="true"><img src="/santiago.webp" alt=""/></div>
        <div className="app-controls">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger className="connection" title="Conexión y reinicio de la demo">
              <span className="connection-dot" data-live={real} aria-hidden />
              {connecting ? 'Conectando' : real ? 'Llamadas reales' : 'Simulación'}
              <ChevronDown size={14} aria-hidden />
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="end" className="app-menu" sideOffset={8} collisionPadding={12}>
                <DropdownMenu.Label>
                  {real ? 'Servidor local' : 'Simulación en el navegador'} · {status.host}
                </DropdownMenu.Label>
                {status.mensaje && <p>{status.mensaje}</p>}
                <DropdownMenu.Item disabled={connecting} onSelect={() => void reconectarBackend()}>
                  <RefreshCw size={16} aria-hidden /> {real ? 'Reconectar' : 'Conectar al servidor'}
                </DropdownMenu.Item>
                <DropdownMenu.Item onSelect={() => setConfirm(true)}>
                  <RotateCcw size={16} aria-hidden />
                  Reiniciar demo
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          <button className="settings" aria-label="Configuración" title="Configuración" onClick={onOpenReglas}>
            <Settings2 size={18} aria-hidden /><span>Configuración</span>
          </button>
          <JuryCallPopover open={demoAbierto} onOpenChange={onDemoOpenChange} onCalled={onJuradoCalled}>
            <button className="prepare-demo">
              <PhoneCall size={16} aria-hidden />
              <span>Preparar </span>demo
            </button>
          </JuryCallPopover>
        </div>
      </header>
      {confirm && (
        <Confirm
          title="¿Reiniciar la demo?"
          confirm={busy ? 'Reiniciando…' : 'Reiniciar demo'}
          danger
          onClose={() => setConfirm(false)}
          onConfirm={() => void reset()}
        >
          {real
            ? 'Se detendrán las llamadas y se borrarán los cupos, candidatos, transcripciones y alertas de la demo.'
            : 'Se detendrán las llamadas simuladas y se restaurarán los datos de ejemplo. Se perderán los cambios locales.'}
        </Confirm>
      )}
    </>
  )
}
