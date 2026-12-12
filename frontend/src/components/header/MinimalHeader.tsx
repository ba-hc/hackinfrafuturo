import { useEffect, useRef, useState } from 'react'
import { DropdownMenu } from 'radix-ui'
import { ChevronDown, ChevronLeft, ChevronRight, ClipboardList, LoaderCircle, PhoneCall, RefreshCw, Settings2, SlidersHorizontal, Table2, Users, XCircle, type LucideIcon } from 'lucide-react'
import { AlbaLogo } from '../brand/AlbaLogo'
import { AlbaIcon } from '../brand/AlbaIcon'
import { JuryCallPopover } from '../jury/JuryCallPopover'
import { Confirm, useToast } from '../ui'
import { addDays, diaSemana, fechaLarga, relativoDia } from '../../data/format'
import { fijarFechaBackend, reconectarBackend, suscribirAvisosBackend, useBackendStatus, type BackendStatus } from '../../data/backendBridge'
import { cancelarDemoConRespuesta } from '../../data/sim'
import { useStore } from '../../data/store'
import { cn } from '../../lib/utils'

// Barra superior de 56px: marca y fecha a la izquierda; lanzador y cancelación
// de demo en vivo y herramientas secundarias a la derecha.

export type HeaderDestino = 'tablero' | 'preparados' | 'jornada' | 'tabla_completa'

export interface MinimalHeaderProps {
  /** Día visible (aaaa-mm-dd). */
  fecha: string
  onChangeFecha: (f: string) => void
  onNavigate: (v: HeaderDestino) => void
  onOpenReglas: () => void
  /** Fila enfocada en el escenario actual. */
  filaActiva?: string | null
  /** Control del popover Iniciar demo para poder abrirlo también desde el escenario vacío. */
  demoAbierto?: boolean
  onDemoOpenChange?: (open: boolean) => void
  /** Fila del caso demo tras lanzar la llamada (opcionalmente con su fecha). */
  onJuradoCalled: (filaId: string, fecha?: string) => void
}

const HERRAMIENTAS: { destino: Exclude<HeaderDestino, 'tablero'>; label: string; icon: LucideIcon }[] = [
  { destino: 'tabla_completa', label: 'Tabla editable y CSV', icon: Table2 },
  { destino: 'preparados', label: 'Pacientes preparados', icon: Users },
  { destino: 'jornada', label: 'Jornada e historial', icon: ClipboardList },
]

const botonIcono =
  'inline-flex size-8 shrink-0 items-center justify-center rounded-[6px] border-0 bg-transparent text-[#5E544C]! transition-[background-color,color] duration-150 hover:bg-[#F1EFEC] hover:text-[#221C18]! active:translate-y-px'

const itemMenu =
  'flex h-9 cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 text-[15px] text-[#221C18] select-none focus-visible:-outline-offset-2! data-[highlighted]:bg-[#FBEDE4] data-[highlighted]:text-[#B0502C] [&_svg]:text-[#5E544C] data-[highlighted]:[&_svg]:text-[#B0502C]'

const itemEstado =
  'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 py-1.5 select-none focus-visible:-outline-offset-2! data-[disabled]:cursor-default data-[highlighted]:bg-[#FBEDE4]'

// Botones de la barra (32px). Al presionar bajan 1px; no se elevan en hover.
const botonBarra =
  'inline-flex h-8 shrink-0 items-center rounded-[8px] border text-[13px]! font-medium! leading-none! whitespace-nowrap transition-[background-color,border-color,color,translate] duration-150 active:translate-y-px'

/** Primario de la barra: terracota relleno (#FFFBF7 sobre #B0502C, 5,1:1; 7,0:1 en hover). */
const botonDemo = cn(
  botonBarra,
  'gap-2 border-transparent bg-[#B0502C] px-2.5 text-[#FFFBF7]! hover:bg-[#8F3F21] data-[state=open]:bg-[#8F3F21] min-[480px]:px-3.5',
)

/** Contorno ámbar-rosado apagado: destructivo, pero sin competir con el primario (#A61E3E, 6,6:1 sobre blanco). */
const botonCancelar = cn(
  botonBarra,
  'gap-1.5 border-[#EFC9D3] bg-white px-2.5 text-[#A61E3E]! hover:border-[#E2A9B8] hover:bg-[#FDF1F4] disabled:cursor-default disabled:opacity-60 min-[621px]:px-3',
)

/** Disparador del menú: silencioso en reposo, con chevron que dice "menú". */
const botonHerramientas = cn(
  botonBarra,
  'group gap-1.5 border-transparent bg-transparent px-2 text-[#5E544C]! hover:bg-[#F1EFEC] hover:text-[#221C18]! data-[state=open]:bg-[#F1EFEC] data-[state=open]:text-[#221C18]! min-[860px]:pr-1.5',
)

function capitalizar(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s
}

function textoConexion(s: BackendStatus): { titulo: string; detalle: string | null; accion: string | null; punto: string } {
  switch (s.estado) {
    case 'conectado':
      return { titulo: `Backend ${s.host} · Conectado`, detalle: s.mensaje ?? 'Datos y llamadas del backend local', accion: 'Reconectar', punto: 'bg-[#B0502C]' }
    case 'conectando':
      return { titulo: `Conectando con ${s.host}…`, detalle: null, accion: null, punto: 'bg-[#A87C00]' }
    case 'error':
      return { titulo: 'Backend sin respuesta · Reintentar', detalle: s.mensaje ?? 'Sigue la simulación local', accion: 'Reintentar', punto: 'bg-[#B42345]' }
    default:
      return { titulo: 'Modo local · Conectar a backend', detalle: s.mensaje ?? `Simulación sin ${s.host}`, accion: 'Conectar', punto: 'bg-[#A89E94]' }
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
        e.preventDefault()
        void reconectarBackend()
      }}
    >
      <span aria-hidden className={cn('size-2 shrink-0 rounded-full', t.punto)} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[13px] font-medium text-[#221C18]">{t.titulo}</span>
        {t.detalle && <span className="truncate text-[12px] leading-snug text-[#6B6158]">{t.detalle}</span>}
      </span>
      {conectando ? (
        <LoaderCircle size={15} aria-hidden className="shrink-0 animate-spin text-[#5E544C] motion-reduce:animate-none" />
      ) : (
        t.accion && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-[6px] border border-[#D6CCC1] bg-white px-1.5 py-0.5 text-[12px] font-medium text-[#B0502C]">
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
    <div role="group" aria-label="Fecha de la tabla" className="relative flex h-8 items-center rounded-[8px] border border-[#ECE5DD] bg-white">
      <button type="button" className={botonIcono} aria-label="Día anterior" onClick={() => onChangeFecha(addDays(fecha, -1))}>
        <ChevronLeft size={16} aria-hidden />
      </button>
      <button
        type="button"
        onClick={abrirCalendario}
        title={larga}
        aria-label={`Elegir fecha. Ahora: ${larga}`}
        className="h-8 min-w-0 border-0 bg-transparent px-1.5 text-[13px]! font-medium! whitespace-nowrap text-[#221C18]! tabular-nums transition-[color] duration-150 hover:text-[#B0502C]!"
      >
        <span className="min-[720px]:hidden">{relativo ?? capitalizar(diaSemana(fecha))}</span>
        <span className="hidden min-[720px]:inline">
          {relativo && <span className="text-[#5E544C]">{relativo} · </span>}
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

export function MinimalHeader({ fecha, onChangeFecha, onNavigate, onOpenReglas, filaActiva, demoAbierto, onDemoOpenChange, onJuradoCalled }: MinimalHeaderProps) {
  const [juradoAbiertoInterno, setJuradoAbiertoInterno] = useState(false)
  const abierto = demoAbierto ?? juradoAbiertoInterno
  const setAbierto = onDemoOpenChange ?? setJuradoAbiertoInterno

  const [confirmCancelar, setConfirmCancelar] = useState(false)
  const [cancelando, setCancelando] = useState(false)
  const toast = useToast()

  const hayActividadDemo = useStore(
    (s) => s.filas.length > 0 || s.intentos.length > 0 || s.alertas.length > 0 || s.candidatos.length > 0,
  )

  useEffect(() => {
    fijarFechaBackend(fecha)
  }, [fecha])

  useEffect(() => suscribirAvisosBackend((a) => toast(a.mensaje, { tone: a.tono, ms: a.tono === 'bad' ? 6500 : undefined })), [toast])

  const confirmarCancelacion = async () => {
    if (cancelando) return
    setCancelando(true)
    try {
      const r = await cancelarDemoConRespuesta(filaActiva ?? null)
      toast(r.mensaje, { tone: r.ok ? 'ok' : 'bad' })
      setConfirmCancelar(false)
    } finally {
      setCancelando(false)
    }
  }

  return (
    <>
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#ECE5DD] bg-[rgba(255,255,255,0.82)] px-3 backdrop-blur-[14px] [view-transition-name:topbar] min-[560px]:px-5">
        <div className="flex min-w-0 items-center gap-3 min-[560px]:gap-5">
          <a
            href="#/tablero"
            onClick={(e) => {
              e.preventDefault()
              onNavigate('tablero')
            }}
            aria-label="Alba Salud, ir al tablero"
            className="flex shrink-0 items-center rounded-[6px]"
          >
            <span className="hidden min-[560px]:block">
              <AlbaLogo tone="color" width={140} ariaHidden />
            </span>
            <span className="block min-[560px]:hidden">
              <AlbaIcon tone="alba" size={28} ariaHidden />
            </span>
          </a>
          <SelectorFecha fecha={fecha} onChangeFecha={onChangeFecha} />
        </div>

        <div className="flex shrink-0 items-center gap-1.5 min-[560px]:gap-2">
          {/* Controles de la demo en vivo: el primario a la derecha, la cancelación a su lado solo si hay algo que limpiar. */}
          {hayActividadDemo && (
            <button type="button" disabled={cancelando} onClick={() => setConfirmCancelar(true)} className={botonCancelar}>
              <XCircle size={15} strokeWidth={2} aria-hidden />
              <span className="max-[620px]:sr-only">{cancelando ? 'Cancelando…' : 'Cancelar demo'}</span>
            </button>
          )}

          <JuryCallPopover open={abierto} onOpenChange={setAbierto} onCalled={onJuradoCalled}>
            <button type="button" className={botonDemo}>
              <PhoneCall size={15} strokeWidth={2} aria-hidden />
              <span className="max-[479px]:sr-only">Iniciar demo</span>
            </button>
          </JuryCallPopover>

          {/* Divisor fino: separa la demo de las herramientas secundarias. */}
          <span aria-hidden="true" className="mx-0.5 hidden h-5 w-px bg-[#ECE5DD] min-[560px]:block" />

          <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger asChild>
              <button type="button" aria-label="Herramientas" className={botonHerramientas}>
                <SlidersHorizontal size={16} strokeWidth={2} aria-hidden />
                <span className="hidden min-[860px]:inline" aria-hidden="true">
                  Herramientas
                </span>
                <ChevronDown
                  size={14}
                  strokeWidth={2}
                  aria-hidden
                  className="hidden text-[#9A8F85] transition-[rotate,color] duration-150 group-hover:text-[#5E544C] group-data-[state=open]:rotate-180 group-data-[state=open]:text-[#5E544C] min-[860px]:block"
                />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={8}
                collisionPadding={12}
                className="z-50 min-w-[240px] origin-(--radix-dropdown-menu-content-transform-origin) rounded-[12px] border border-[#ECE5DD] bg-[rgba(255,255,255,0.84)] p-1 shadow-[0_16px_40px_-24px_rgba(34, 24, 18,0.28)] backdrop-blur-[14px] transition-[opacity,scale] duration-150 ease-eloisa starting:scale-[0.97] starting:opacity-0"
              >
                {HERRAMIENTAS.map(({ destino, label, icon: Icono }) => (
                  <DropdownMenu.Item key={destino} className={itemMenu} onSelect={() => onNavigate(destino)}>
                    <Icono size={16} aria-hidden />
                    {label}
                  </DropdownMenu.Item>
                ))}
                <DropdownMenu.Separator className="mx-1 my-1 h-px bg-[#ECE5DD]" />
                <DropdownMenu.Item className={itemMenu} onSelect={onOpenReglas}>
                  <Settings2 size={16} aria-hidden />
                  Configuración
                </DropdownMenu.Item>
                <DropdownMenu.Separator className="mx-1 my-1 h-px bg-[#ECE5DD]" />
                <FilaConexion />
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </header>

      {confirmCancelar && (
        <Confirm
          title="¿Cancelar demo y limpiar todo?"
          confirm={cancelando ? 'Limpiando…' : 'Cancelar demo'}
          danger
          onClose={() => setConfirmCancelar(false)}
          onConfirm={() => void confirmarCancelacion()}
        >
          <p>Se detendrán las llamadas activas y se borrarán los cupos, candidatos, transcripciones y alertas para dejar todo listo desde cero.</p>
        </Confirm>
      )}
    </>
  )
}
