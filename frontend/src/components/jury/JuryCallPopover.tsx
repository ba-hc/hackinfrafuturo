import { useId, useRef, useState, useSyncExternalStore, type FormEvent, type ReactElement, type ReactNode } from 'react'
import { Dialog, Popover } from 'radix-ui'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { PhoneCall, X } from 'lucide-react'
import type { EscenarioDemo } from '../../data/types'
import { inyectarJuradoYLlamar } from '../../data/sim'
import { parseTelefono } from '../../data/format'
import { useToast } from '../ui'
import { cn } from '../../lib/utils'

// Prueba en vivo con el jurado: deja a la persona en el cupo de demostración y
// Eloísa la llama con el escenario elegido. Popover anclado al botón en
// escritorio; hoja compacta en pantallas de menos de 560px.

const EASE_OUT = [0.22, 1, 0.36, 1] as const
const CONSULTA_MOVIL = '(max-width: 559px)'

const ESCENARIOS: { value: EscenarioDemo; label: string }[] = [
  { value: 'riesgo_anticoagulante', label: 'Riesgo clínico' },
  { value: 'fiebre_desayuno', label: 'Fiebre / desayunó' },
  { value: 'confirmacion', label: 'Confirma' },
  { value: 'posterga', label: 'Posterga' },
]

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
  'rounded-[12px] border border-[#E3ECEC] bg-[rgba(255,255,255,0.84)] shadow-[0_16px_40px_-24px_rgba(14,26,28,0.28)] backdrop-blur-[14px]'

const campo =
  // El anillo de foco lo pone :focus-visible global (base.css); aquí solo cambia el borde.
  'h-10 w-full rounded-[8px] border border-[#C5D5D7] bg-white px-3 transition-[border-color] duration-150 placeholder:text-[#7D8F91] hover:border-[#7D8F91] focus:border-[#116469] aria-[invalid=true]:border-[#C93B3B]'

interface FormularioProps {
  titulo: ReactNode
  onCerrar: () => void
  onLlamado: (filaId: string) => void
}

function FormularioJurado({ titulo, onCerrar, onLlamado }: FormularioProps) {
  const toast = useToast()
  const ids = useId()
  const telRef = useRef<HTMLInputElement>(null)
  const [nombre, setNombre] = useState('Jurado Invitado')
  const [telefono, setTelefono] = useState('+56 9 0000 0148')
  const [escenario, setEscenario] = useState<EscenarioDemo>('riesgo_anticoagulante')
  const [errorTel, setErrorTel] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const enviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError(null)
    const tel = parseTelefono(telefono)
    if (!tel) {
      setErrorTel('Usa un celular de prueba de 9 dígitos que empiece con 9, por ejemplo +56 9 0000 0148.')
      telRef.current?.focus()
      return
    }
    setErrorTel(null)
    const res = inyectarJuradoYLlamar({ nombre: nombre.trim() || 'Jurado Invitado', telefono: tel, escenario })
    if (!res.ok) {
      setError(res.mensaje)
      // Si la fila alcanzó a quedar en la tabla, igual se muestra para revisarla.
      if (res.filaId) onLlamado(res.filaId)
      return
    }
    toast(res.mensaje)
    onLlamado(res.filaId)
    onCerrar()
  }

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-4 p-4">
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

      <div className="flex flex-col gap-1.5 text-[15px] text-[#0F1B1C]">
        <label htmlFor={`${ids}-nombre`} className="text-[13px] font-medium text-[#4E6467]">
          Nombre
        </label>
        <input
          id={`${ids}-nombre`}
          className={campo}
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      </div>

      <div className="flex flex-col gap-1.5 text-[15px] text-[#0F1B1C]">
        <label htmlFor={`${ids}-tel`} className="text-[13px] font-medium text-[#4E6467]">
          Teléfono de prueba
        </label>
        <input
          ref={telRef}
          id={`${ids}-tel`}
          className={cn(campo, 'tabular-nums')}
          type="tel"
          inputMode="tel"
          autoComplete="off"
          value={telefono}
          onChange={(e) => {
            setTelefono(e.target.value)
            if (errorTel) setErrorTel(null)
          }}
          aria-invalid={errorTel ? true : undefined}
          aria-describedby={`${ids}-tel-ayuda`}
        />
        <span id={`${ids}-tel-ayuda`} className={cn('text-[13px] leading-snug', errorTel ? 'text-[#C93B3B]' : 'text-[#566B6E]')}>
          {errorTel ?? 'Solo números de prueba autorizados.'}
        </span>
      </div>

      <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
        <legend className="mb-1.5 p-0 text-[13px] font-medium text-[#4E6467]">Escenario</legend>
        {/* Elegido: blanco con borde teal de 1px (6,9:1). Sin sombra: la única es la de las capas flotantes. */}
        <div className="grid grid-cols-2 gap-1 rounded-[10px] bg-[#EEF4F4] p-1">
          {ESCENARIOS.map((op) => (
            <label
              key={op.value}
              className="flex h-9 cursor-pointer items-center justify-center rounded-[6px] px-2 text-center text-[13px] leading-tight font-medium text-[#4E6467] transition-[background-color,color,box-shadow] duration-150 select-none hover:text-[#0F1B1C] has-[:checked]:bg-white has-[:checked]:text-[#116469] has-[:checked]:shadow-[inset_0_0_0_1px_#116469] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-[#116469]"
            >
              <input
                type="radio"
                name={`${ids}-escenario`}
                value={op.value}
                checked={escenario === op.value}
                onChange={() => setEscenario(op.value)}
                className="sr-only"
              />
              {op.label}
            </label>
          ))}
        </div>
      </fieldset>

      {error && (
        <p role="alert" className="rounded-[8px] bg-[#FDF2F2] px-3 py-2 text-[13px] leading-snug text-[#C93B3B]">
          {error}
        </p>
      )}

      <button
        type="submit"
        className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[8px] border-0 bg-[#116469] px-4 text-[15px]! font-medium! text-[#F7FAFA]! transition-[background-color,translate] duration-150 hover:bg-[#0D5256] active:translate-y-px"
      >
        <PhoneCall size={16} aria-hidden />
        Llamar ahora
      </button>
    </form>
  )
}

export interface JuryCallPopoverProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Recibe la fila del cupo de demostración para enfocarla en el escenario de Eloísa. */
  onCalled: (filaId: string) => void
  /** Botón que abre el popover ("Probar con jurado"). */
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
                  <FormularioJurado titulo={<Dialog.Title>Probar con jurado</Dialog.Title>} onCerrar={cerrar} onLlamado={onCalled} />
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
                className={cn(superficie, 'z-50 w-[min(340px,calc(100vw-24px))]')}
                style={{ transformOrigin: 'var(--radix-popover-content-transform-origin)' }}
                initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.97, transition: { duration: 0.14, ease: EASE_OUT } }}
                transition={{ duration: 0.2, ease: EASE_OUT }}
              >
                <FormularioJurado titulo={<h2 id={tituloId}>Probar con jurado</h2>} onCerrar={cerrar} onLlamado={onCalled} />
              </motion.div>
            </Popover.Content>
          </Popover.Portal>
        )}
      </AnimatePresence>
    </Popover.Root>
  )
}
