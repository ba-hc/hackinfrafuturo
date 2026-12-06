import { useEffect, useRef, useState } from 'react'
import { DropdownMenu } from 'radix-ui'
import { ChevronLeft, ChevronRight, ClipboardList, LoaderCircle, PhoneCall, RefreshCw, Settings2, SlidersHorizontal, Table2, Users, type LucideIcon } from 'lucide-react'
import { EloisaLogo } from '../brand/EloisaLogo'
import { EloisaIcon } from '../brand/EloisaIcon'
import { JuryCallPopover } from '../jury/JuryCallPopover'
import { useToast } from '../ui'
import { addDays, diaSemana, fechaLarga, relativoDia } from '../../data/format'
import { fijarFechaBackend, reconectarBackend, suscribirAvisosBackend, useBackendStatus, type BackendStatus } from '../../data/backendBridge'
import { cn } from '../../lib/utils'

// Barra superior de 56px: marca y fecha a la izquierda; lanzador de demo en
// vivo y herramientas secundarias a la derecha. Sin navegación densa ni KPIs:
// el tablero es la vista principal y el resto vive en el menú.

export type HeaderDestino = 'tablero' | 'preparados' | 'jornada' | 'tabla_completa'

export interface MinimalHeaderProps {
  /** Día visible (aaaa-mm-dd). */
  fecha: string
  onChangeFecha: (f: string) => void
  onNavigate: (v: HeaderDestino) => void
  onOpenReglas: () => void
  /** Fila del caso demo tras lanzar la llamada (opcionalmente con su fecha). */
  onJuradoCalled: (filaId: string, fecha?: string) => void
}

const HERRAMIENTAS: { destino: Exclude<HeaderDestino, 'tablero'>; label: string; icon: LucideIcon }[] = [
  { destino: 'tabla_completa', label: 'Tabla editable y CSV', icon: Table2 },
  { destino: 'preparados', label: 'Pacientes preparados', icon: Users },
  { destino: 'jornada', label: 'Jornada e historial', icon: ClipboardList },
]

const botonIcono =
  'inline-flex size-8 shrink-0 items-center justify-center rounded-[6px] border-0 bg-transparent text-[#4E6467]! transition-[background-color,color] duration-150 hover:bg-[#EEF4F4] hover:text-[#0F1B1C]! active:translate-y-px'

// El foco de teclado del menú va por dentro del ítem (-2px), sobre el tinte resaltado.
// (`outline-none` no servía: el :focus-visible global de base.css no tiene capa y gana.)
const itemMenu =
  'flex h-9 cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 text-[15px] text-[#0F1B1C] select-none focus-visible:-outline-offset-2! data-[highlighted]:bg-[#E6F6F7] data-[highlighted]:text-[#116469] [&_svg]:text-[#4E6467] data-[highlighted]:[&_svg]:text-[#116469]'

// Fila de estado: dos líneas discretas y una acción a la derecha (Conectar, Reconectar o Reintentar).
const itemEstado =
  'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 py-1.5 select-none focus-visible:-outline-offset-2! data-[disabled]:cursor-default data-[highlighted]:bg-[#E6F6F7]'

function capitalizar(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s
}

function textoConexion(s: BackendStatus): { titulo: string; detalle: string | null; accion: string | null; punto: string } {
  switch (s.estado) {
    case 'conectado':
      return { titulo: `Backend ${s.host} · Conectado`, detalle: s.mensaje ?? 'Datos y llamadas del backend local', accion: 'Reconectar', punto: 'bg-[#116469]' }
    case 'conectando':
      return { titulo: `Conectando con ${s.host}…`, detalle: null, accion: null, punto: 'bg-[#B7791F]' }
    case 'error':
      return { titulo: 'Backend sin respuesta · Reintentar', detalle: s.mensaje ?? 'Sigue la simulación local', accion: 'Reintentar', punto: 'bg-[#C93B3B]' }
    default:
      return { titulo: 'Modo local · Conectar a backend', detalle: s.mensaje ?? `Simulación sin ${s.host}`, accion: 'Conectar', punto: 'bg-[#9AAAAC]' }
  }
}

function FilaConexion() {
  const s = useBackendStatus()
  const t = textoConexion(s)
  const conectando = s.estado === 'conectando'
  return (
    <DropdownMenu.Item
      className={itemEstado}
      disabled={conectando}
      onSelect={(e) => {
        // El menú queda abierto para ver cómo cambia el estado.
        e.preventDefault()
        void reconectarBackend()
      }}
    >
      <span aria-hidden className={cn('size-2 shrink-0 rounded-full', t.punto)} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[13px] font-medium text-[#0F1B1C]">{t.titulo}</span>
        {t.detalle && <span className="truncate text-[12px] leading-snug text-[#566B6E]">{t.detalle}</span>}
      </span>
      {conectando ? (
        <LoaderCircle size={15} aria-hidden className="shrink-0 animate-spin text-[#4E6467] motion-reduce:animate-none" />
      ) : (
        t.accion && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-[6px] border border-[#C5D5D7] bg-white px-1.5 py-0.5 text-[12px] font-medium text-[#116469]">
            <RefreshCw size={12} aria-hidden />
            {t.accion}
          </span>
        )
      )}
    </DropdownMenu.Item>
  )
}

function SelectorFecha({ fecha, onChangeFecha }: Pick<MinimalHeaderProps, 'fecha' | 'onChangeFecha'>) {
  const inputRef = useRef<HTMLInputElement>(null)
  const larga = fechaLarga(fecha)
  const relativo = relativoDia(fecha)

  const abrirCalendario = () => {
    const input = inputRef.current
    if (!input) return
    try {
      input.showPicker()
    } catch {
      input.focus()
    }
  }

  return (
    <div role="group" aria-label="Fecha de la tabla" className="relative flex h-8 items-center rounded-[8px] border border-[#E3ECEC] bg-white">
      <button type="button" className={botonIcono} aria-label="Día anterior" onClick={() => onChangeFecha(addDays(fecha, -1))}>
        <ChevronLeft size={16} aria-hidden />
      </button>
      <button
        type="button"
        onClick={abrirCalendario}
        title={larga}
        aria-label={`Elegir fecha. Ahora: ${larga}`}
        className="h-8 min-w-0 border-0 bg-transparent px-1.5 text-[13px]! font-medium! whitespace-nowrap text-[#0F1B1C]! tabular-nums transition-[color] duration-150 hover:text-[#116469]!"
      >
        <span className="min-[720px]:hidden">{relativo ?? capitalizar(diaSemana(fecha))}</span>
        <span className="hidden min-[720px]:inline">
          {relativo && <span className="text-[#4E6467]">{relativo} · </span>}
          {larga}
        </span>
      </button>
      <input
        ref={inputRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={fecha}
        onChange={(e) => e.target.value && onChangeFecha(e.target.value)}
        className="pointer-events-none absolute bottom-0 left-1/2 h-px w-px opacity-0"
      />
      <button type="button" className={botonIcono} aria-label="Día siguiente" onClick={() => onChangeFecha(addDays(fecha, 1))}>
        <ChevronRight size={16} aria-hidden />
      </button>
    </div>
  )
}

export function MinimalHeader({ fecha, onChangeFecha, onNavigate, onOpenReglas, onJuradoCalled }: MinimalHeaderProps) {
  const [juradoAbierto, setJuradoAbierto] = useState(false)
  const toast = useToast()

  // El día visible es el que se sincroniza con el backend.
  useEffect(() => {
    fijarFechaBackend(fecha)
  }, [fecha])

  // Rechazos del backend y cambios de conexión llegan como toast desde cualquier vista.
  useEffect(() => suscribirAvisosBackend((a) => toast(a.mensaje, { tone: a.tono, ms: a.tono === 'bad' ? 6500 : undefined })), [toast])

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#E3ECEC] bg-[rgba(255,255,255,0.82)] px-3 backdrop-blur-[14px] [view-transition-name:topbar] min-[560px]:px-5">
      <div className="flex min-w-0 items-center gap-3 min-[560px]:gap-5">
        <a
          href="#/tablero"
          onClick={(e) => {
            e.preventDefault()
            onNavigate('tablero')
          }}
          aria-label="Eloísa, ir al tablero"
          className="flex shrink-0 items-center rounded-[6px]"
        >
          <span className="hidden min-[560px]:block">
            <EloisaLogo tone="dark" width={98} ariaHidden />
          </span>
          <span className="block min-[560px]:hidden">
            <EloisaIcon tone="teal" size={26} ariaHidden />
          </span>
        </a>
        <SelectorFecha fecha={fecha} onChangeFecha={onChangeFecha} />
      </div>

      <div className="flex shrink-0 items-center gap-1.5 min-[560px]:gap-2">
        <JuryCallPopover open={juradoAbierto} onOpenChange={setJuradoAbierto} onCalled={onJuradoCalled}>
          <button
            type="button"
            className="inline-flex h-8 items-center gap-2 rounded-[8px] border border-[#C5D5D7] bg-white px-2.5 text-[13px]! font-medium! whitespace-nowrap text-[#116469]! transition-[background-color,border-color,translate] duration-150 hover:border-[#116469] hover:bg-[#E6F6F7] active:translate-y-px data-[state=open]:border-[#116469] data-[state=open]:bg-[#E6F6F7] min-[480px]:px-3"
          >
            <PhoneCall size={15} aria-hidden />
            <span className="max-[479px]:sr-only">Iniciar demo</span>
          </button>
        </JuryCallPopover>

        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              aria-label="Herramientas"
              className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border-0 bg-transparent px-2 text-[13px]! font-medium! text-[#4E6467]! transition-[background-color,color] duration-150 hover:bg-[#EEF4F4] hover:text-[#0F1B1C]! active:translate-y-px data-[state=open]:bg-[#EEF4F4] data-[state=open]:text-[#0F1B1C]!"
            >
              <SlidersHorizontal size={16} aria-hidden />
              <span className="hidden min-[860px]:inline" aria-hidden="true">
                Herramientas
              </span>
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={8}
              collisionPadding={12}
              className="z-50 min-w-[240px] origin-(--radix-dropdown-menu-content-transform-origin) rounded-[12px] border border-[#E3ECEC] bg-[rgba(255,255,255,0.84)] p-1 shadow-[0_16px_40px_-24px_rgba(14,26,28,0.28)] backdrop-blur-[14px] transition-[opacity,scale] duration-150 ease-eloisa starting:scale-[0.97] starting:opacity-0"
            >
              {HERRAMIENTAS.map(({ destino, label, icon: Icono }) => (
                <DropdownMenu.Item key={destino} className={itemMenu} onSelect={() => onNavigate(destino)}>
                  <Icono size={16} aria-hidden />
                  {label}
                </DropdownMenu.Item>
              ))}
              <DropdownMenu.Separator className="mx-1 my-1 h-px bg-[#E3ECEC]" />
              <DropdownMenu.Item className={itemMenu} onSelect={onOpenReglas}>
                <Settings2 size={16} aria-hidden />
                Configuración
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="mx-1 my-1 h-px bg-[#E3ECEC]" />
              <FilaConexion />
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    </header>
  )
}
