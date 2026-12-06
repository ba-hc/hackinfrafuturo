import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent, type ReactElement, type ReactNode } from 'react'
import { Dialog, Popover } from 'radix-ui'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { LoaderCircle, PhoneCall, Settings2, X } from 'lucide-react'
import { useNav } from '../../app/nav'
import { normalizarTelefonoE164, telefonoLegible } from '../../data/apiMapper'
import { apiLabFlujo2, modoApi, useBackendStatus } from '../../data/backendBridge'
import { guardarDemoConfig, useDemoConfig } from '../../data/demoConfig'
import { fechaCorta } from '../../data/format'
import { inyectarJuradoYLlamar } from '../../data/sim'
import { cn } from '../../lib/utils'
import { useToast } from '../ui'

// Lanzador del caso demo (Escenario 2: incidencia y reasignación):
// lee los datos configurados en Herramientas › Configuración, deja al paciente
// inicial en el cupo elegido y registra al reemplazo compatible; Eloísa llama
// al paciente inicial y, ante incidencia o postergación, sondea al reemplazo.

const EASE_OUT = [0.22, 1, 0.36, 1] as const
const CONSULTA_MOVIL = '(max-width: 559px)'

function useEsMovil(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(CONSULTA_MOVIL)
      mq.addEventListener('change', cb)
      return () => mq.removeEventListener('change', cb)
    },
    () => window.matchMedia(CONSULTA_MOVIL).matches,
    () => false,
  )
}

const superficie =
  'rounded-[12px] border border-[#E3ECEC] bg-[rgba(255,255,255,0.9)] shadow-[0_16px_40px_-24px_rgba(14,26,28,0.28)] backdrop-blur-[14px]'

const campo =
  // El anillo de foco lo pone :focus-visible global (base.css); aquí solo cambia el borde.
  'h-9 w-full rounded-[8px] border border-[#C5D5D7] bg-white px-2.5 text-[14px] text-[#0F1B1C] transition-[border-color] duration-150 placeholder:text-[#7D8F91] hover:border-[#7D8F91] focus:border-[#116469] aria-[invalid=true]:border-[#C93B3B]'

interface FormularioProps {
  titulo: ReactNode
  onCerrar: () => void
  onLlamado: (filaId: string, fecha?: string) => void
}

/** Nota discreta del modo de llamada: real con backend, simulada sin él. */
function NotaModo({ id }: { id?: string }) {
  const { estado } = useBackendStatus()
  const conectado = estado === 'conectado'
  const texto = conectado
    ? 'Backend conectado: llamadas telefónicas reales por Twilio + ElevenLabs.'
    : estado === 'conectando'
      ? 'Conectando con el backend local…'
      : 'Simulación local activa (sin backend).'
  return (
    <span id={id} className="flex items-center gap-1.5 text-[12px] leading-snug text-[#566B6E]">
      <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', conectado ? 'bg-[#116469]' : 'bg-[#9AAAAC]')} />
      {texto}
    </span>
  )
}

function FormularioDemo({ titulo, onCerrar, onLlamado }: FormularioProps) {
  const toast = useToast()
  const { setReglas } = useNav()
  const ids = useId()
  const telInicialRef = useRef<HTMLInputElement>(null)
  const telReemplazoRef = useRef<HTMLInputElement>(null)
  const demo = useDemoConfig()

  const [nombreInicial, setNombreInicial] = useState(demo.cupo.paciente.nombre)
  const [telInicial, setTelInicial] = useState(() => telefonoLegible(demo.cupo.paciente.telefonoE164))
  const [nombreReemplazo, setNombreReemplazo] = useState(demo.candidato.persona.nombre)
  const [telReemplazo, setTelReemplazo] = useState(() => telefonoLegible(demo.candidato.persona.telefonoE164))

  const [errorTelInicial, setErrorTelInicial] = useState<string | null>(null)
  const [errorTelReemplazo, setErrorTelReemplazo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    setNombreInicial(demo.cupo.paciente.nombre)
    setTelInicial(telefonoLegible(demo.cupo.paciente.telefonoE164))
    setNombreReemplazo(demo.candidato.persona.nombre)
    setTelReemplazo(telefonoLegible(demo.candidato.persona.telefonoE164))
  }, [demo])

  const formatearBlur = (valor: string, setter: (v: string) => void) => {
    const e164 = normalizarTelefonoE164(valor)
    if (e164) setter(telefonoLegible(e164))
  }

  const enviar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (enviando) return
    setError(null)

    const e164Inicial = normalizarTelefonoE164(telInicial)
    if (!e164Inicial) {
      setErrorTelInicial('Usa un móvil chileno válido (+56 9 XXXX XXXX).')
      telInicialRef.current?.focus()
      return
    }
    setErrorTelInicial(null)

    const e164Reemplazo = normalizarTelefonoE164(telReemplazo)
    if (!e164Reemplazo) {
      setErrorTelReemplazo('Usa un móvil chileno válido (+56 9 XXXX XXXX).')
      telReemplazoRef.current?.focus()
      return
    }
    setErrorTelReemplazo(null)

    const legibleInicial = telefonoLegible(e164Inicial)
    const legibleReemplazo = telefonoLegible(e164Reemplazo)
    setTelInicial(legibleInicial)
    setTelReemplazo(legibleReemplazo)

    const limpioInicial = nombreInicial.trim() || demo.cupo.paciente.nombre
    const limpioReemplazo = nombreReemplazo.trim() || demo.candidato.persona.nombre

    const actualizado = guardarDemoConfig({
      cupo: {
        ...demo.cupo,
        paciente: { ...demo.cupo.paciente, nombre: limpioInicial, telefonoE164: e164Inicial },
      },
      candidato: {
        ...demo.candidato,
        persona: { ...demo.candidato.persona, nombre: limpioReemplazo, telefonoE164: e164Reemplazo },
      },
    })

    setEnviando(true)
    try {
      if (modoApi()) {
        const res = await apiLabFlujo2(actualizado.cupo, actualizado.candidato)
        if (!res.ok) {
          setError(res.mensaje)
          if (res.slotId) onLlamado(res.slotId, res.fecha)
          return
        }
        toast(res.mensaje)
        if (res.slotId) onLlamado(res.slotId, res.fecha)
        onCerrar()
        return
      }

      const localRes = await inyectarJuradoYLlamar({
        nombre: limpioInicial,
        telefono: legibleInicial,
        escenario: 'riesgo_anticoagulante',
      })
      if (!localRes.ok) {
        setError(localRes.mensaje)
        if (localRes.filaId) onLlamado(localRes.filaId)
        return
      }
      toast(localRes.mensaje)
      onLlamado(localRes.filaId)
      onCerrar()
    } finally {
      setEnviando(false)
    }
  }

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-3.5 p-4">
      <div className="flex items-start justify-between gap-3">
        {titulo}
        <button
          type="button"
          onClick={onCerrar}
          aria-label="Cerrar"
          className="-mt-1 -mr-1 inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] border-0 bg-transparent text-[#4E6467]! transition-[background-color,color] duration-150 hover:bg-[#EEF4F4] hover:text-[#0F1B1C]!"
        >
          <X size={18} aria-hidden />
        </button>
      </div>

      <fieldset className="m-0 flex min-w-0 flex-col gap-2 rounded-[10px] border border-[#E3ECEC] bg-[#F7FAFA] p-3">
        <legend className="px-1 text-[12px] font-semibold tracking-[0.02em] text-[#116469] uppercase">
          1 · Paciente inicial (cupo en riesgo)
        </legend>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${ids}-nom-1`} className="text-[12px] font-medium text-[#4E6467]">
            Nombre
          </label>
          <input
            id={`${ids}-nom-1`}
            className={campo}
            value={nombreInicial}
            onChange={(e) => setNombreInicial(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${ids}-tel-1`} className="text-[12px] font-medium text-[#4E6467]">
            Teléfono móvil
          </label>
          <input
            ref={telInicialRef}
            id={`${ids}-tel-1`}
            className={cn(campo, 'tabular-nums')}
            type="tel"
            inputMode="tel"
            autoComplete="off"
            placeholder="+56 9 3733 0143"
            value={telInicial}
            onChange={(e) => {
              setTelInicial(e.target.value)
              if (errorTelInicial) setErrorTelInicial(null)
            }}
            onBlur={() => formatearBlur(telInicial, setTelInicial)}
            aria-invalid={errorTelInicial ? true : undefined}
          />
          {errorTelInicial && <span className="text-[12px] text-[#C93B3B]">{errorTelInicial}</span>}
        </div>
        <p className="m-0 text-[12px] leading-snug text-[#566B6E] tabular-nums">
          {fechaCorta(demo.cupo.paciente.nacimiento)} · {demo.cupo.paciente.codigo} · {demo.cupo.pabellon} ({demo.cupo.hora}) · {demo.cupo.procedimiento}
        </p>
      </fieldset>

      <fieldset className="m-0 flex min-w-0 flex-col gap-2 rounded-[10px] border border-[#E3ECEC] bg-[#F7FAFA] p-3">
        <legend className="px-1 text-[12px] font-semibold tracking-[0.02em] text-[#116469] uppercase">
          2 · Reemplazo preparado (100% compatible)
        </legend>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${ids}-nom-2`} className="text-[12px] font-medium text-[#4E6467]">
            Nombre
          </label>
          <input
            id={`${ids}-nom-2`}
            className={campo}
            value={nombreReemplazo}
            onChange={(e) => setNombreReemplazo(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${ids}-tel-2`} className="text-[12px] font-medium text-[#4E6467]">
            Teléfono móvil
          </label>
          <input
            ref={telReemplazoRef}
            id={`${ids}-tel-2`}
            className={cn(campo, 'tabular-nums')}
            type="tel"
            inputMode="tel"
            autoComplete="off"
            placeholder="+56 9 2647 4022"
            value={telReemplazo}
            onChange={(e) => {
              setTelReemplazo(e.target.value)
              if (errorTelReemplazo) setErrorTelReemplazo(null)
            }}
            onBlur={() => formatearBlur(telReemplazo, setTelReemplazo)}
            aria-invalid={errorTelReemplazo ? true : undefined}
          />
          {errorTelReemplazo && <span className="text-[12px] text-[#C93B3B]">{errorTelReemplazo}</span>}
        </div>
        <p className="m-0 text-[12px] leading-snug text-[#566B6E] tabular-nums">
          {fechaCorta(demo.candidato.persona.nacimiento)} · {demo.candidato.persona.codigo} · Prioridad {demo.candidato.prioridad}
        </p>
      </fieldset>

      <NotaModo id={`${ids}-modo`} />

      {error && (
        <p role="alert" className="rounded-[8px] bg-[#FDF2F2] px-3 py-2 text-[13px] leading-snug text-[#C93B3B]">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={enviando}
        aria-busy={enviando || undefined}
        className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[8px] border-0 bg-[#116469] px-4 text-[15px]! font-medium! text-[#F7FAFA]! transition-[background-color,translate] duration-150 hover:bg-[#0D5256] active:translate-y-px disabled:cursor-wait disabled:opacity-80"
      >
        {enviando ? <LoaderCircle size={16} aria-hidden className="animate-spin motion-reduce:animate-none" /> : <PhoneCall size={16} aria-hidden />}
        {enviando ? 'Iniciando llamada…' : 'Iniciar demo y llamar'}
      </button>

      <button
        type="button"
        onClick={() => {
          onCerrar()
          setReglas(true)
        }}
        className="inline-flex items-center justify-center gap-1.5 self-center rounded-[6px] border-0 bg-transparent px-2 py-1 text-[12px]! font-medium! text-[#116469]! hover:underline"
      >
        <Settings2 size={13} aria-hidden />
        Editar todos los datos en Configuración
      </button>
    </form>
  )
}

export interface JuryCallPopoverProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Recibe la fila del caso demo (y opcionalmente su fecha) para enfocarla en el escenario de Eloísa. */
  onCalled: (filaId: string, fecha?: string) => void
  /** Botón que abre el popover ("Iniciar demo"). */
  children: ReactElement
}

export function JuryCallPopover({ open, onOpenChange, onCalled, children }: JuryCallPopoverProps) {
  const movil = useEsMovil()
  const reduce = useReducedMotion()
  const tituloId = useId()
  const cerrar = () => onOpenChange(false)

  if (movil) {
    return (
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        <Dialog.Trigger asChild>{children}</Dialog.Trigger>
        <AnimatePresence>
          {open && (
            <Dialog.Portal forceMount>
              <Dialog.Overlay asChild forceMount>
                <motion.div
                  className="fixed inset-0 z-50 bg-[rgba(14,26,28,0.18)]"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18, ease: EASE_OUT }}
                />
              </Dialog.Overlay>
              <Dialog.Content asChild forceMount aria-describedby={undefined}>
                <motion.div
                  className={cn(superficie, 'fixed inset-x-3 bottom-3 z-50 max-h-[calc(100dvh-24px)] overflow-y-auto overscroll-contain bg-[rgba(255,255,255,0.96)]')}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: 24 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, y: 16, transition: { duration: 0.18, ease: EASE_OUT } }}
                  transition={{ duration: 0.28, ease: EASE_OUT }}
                >
                  <FormularioDemo titulo={<Dialog.Title className="text-[16px] font-semibold tracking-[-0.015em] text-[#0F1B1C]">Demo en vivo · Incidencia y reasignación</Dialog.Title>} onCerrar={cerrar} onLlamado={onCalled} />
                </motion.div>
              </Dialog.Content>
            </Dialog.Portal>
          )}
        </AnimatePresence>
      </Dialog.Root>
    )
  }

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <AnimatePresence>
        {open && (
          <Popover.Portal forceMount>
            <Popover.Content asChild forceMount align="end" sideOffset={8} collisionPadding={12} aria-labelledby={tituloId}>
              <motion.div
                className={cn(superficie, 'z-50 max-h-[calc(100dvh-76px)] w-[min(380px,calc(100vw-24px))] overflow-y-auto overscroll-contain')}
                style={{ transformOrigin: 'var(--radix-popover-content-transform-origin)' }}
                initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.97, transition: { duration: 0.14, ease: EASE_OUT } }}
                transition={{ duration: 0.2, ease: EASE_OUT }}
              >
                <FormularioDemo titulo={<h2 id={tituloId} className="m-0 text-[16px] font-semibold tracking-[-0.015em] text-[#0F1B1C]">Demo en vivo · Incidencia y reasignación</h2>} onCerrar={cerrar} onLlamado={onCalled} />
              </motion.div>
            </Popover.Content>
          </Popover.Portal>
        )}
      </AnimatePresence>
    </Popover.Root>
  )
}
