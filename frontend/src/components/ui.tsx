import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, CheckCircle2, X } from 'lucide-react'

// ---------- Pila de capas ----------
// Menú y diálogos se apilan. Solo la capa superior responde a Escape y atrapa el foco,
// así un Confirm abierto sobre otro diálogo se cierra sin cerrar también el de abajo.

const layerStack: number[] = []
let layerSeq = 0

function useTopLayer() {
  const id = useRef(0)
  useEffect(() => {
    const me = ++layerSeq
    id.current = me
    layerStack.push(me)
    return () => {
      const i = layerStack.indexOf(me)
      if (i >= 0) layerStack.splice(i, 1)
    }
  }, [])
  return useCallback(() => id.current !== 0 && layerStack[layerStack.length - 1] === id.current, [])
}

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

// ---------- Menú contextual ----------

export type MenuItem =
  | { sep: true }
  | {
      sep?: false
      label: string
      icon?: ReactNode
      shortcut?: string
      danger?: boolean
      disabled?: boolean
      onSelect: () => void
    }

export function Menu({ x, y, items, onClose, label = 'Acciones' }: { x: number; y: number; items: MenuItem[]; onClose: () => void; label?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })
  const isTop = useTopLayer()

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setPos({
      x: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - r.height - 8)),
    })
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [x, y])

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => {
      if (!isTop()) return
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
      if (e.key === 'Tab') {
        // Un menú no atrapa el foco: al salir con Tab se cierra.
        onClose()
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const btns = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
        const i = btns.indexOf(document.activeElement as HTMLButtonElement)
        const n = e.key === 'ArrowDown' ? (i + 1) % btns.length : (i - 1 + btns.length) % btns.length
        btns[n]?.focus()
      }
    }
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', key)
    window.addEventListener('resize', onClose)
    return () => {
      window.removeEventListener('mousedown', down)
      window.removeEventListener('keydown', key)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose, isTop])

  return createPortal(
    <div ref={ref} className="menu" role="menu" aria-label={label} style={{ left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it, i) =>
        it.sep ? (
          <div key={i} className="menu__sep" role="separator" />
        ) : (
          <button
            key={i}
            role="menuitem"
            className={`menu__item${it.danger ? ' menu__item--danger' : ''}`}
            disabled={it.disabled}
            onClick={() => {
              onClose()
              it.onSelect()
            }}
          >
            {it.icon}
            <span>{it.label}</span>
            {it.shortcut && <span className="menu__key">{it.shortcut}</span>}
          </button>
        ),
      )}
    </div>,
    document.body,
  )
}

// ---------- Avisos ----------

type Toast = { id: number; msg: string; tone: 'ok' | 'bad' | 'info'; action?: { label: string; run: () => void } }
type ToastApi = (msg: string, opts?: { tone?: Toast['tone']; action?: Toast['action']; ms?: number }) => void

const ToastCtx = createContext<ToastApi>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const seq = useRef(0)
  const push = useCallback<ToastApi>((msg, opts) => {
    const id = ++seq.current
    setToasts((t) => [...t.slice(-2), { id, msg, tone: opts?.tone ?? 'info', action: opts?.action }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), opts?.ms ?? (opts?.action ? 6000 : 3800))
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      {createPortal(
        <div className="toasts" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast${t.tone === 'bad' ? ' toast--bad' : ''}`}>
              {t.tone === 'bad' ? <AlertTriangle size={18} aria-hidden /> : <CheckCircle2 size={18} aria-hidden />}
              <span className="toast__msg">{t.msg}</span>
              {t.action && (
                <button
                  className="btn btn--sm"
                  onClick={() => {
                    t.action!.run()
                    setToasts((x) => x.filter((y) => y.id !== t.id))
                  }}
                >
                  {t.action.label}
                </button>
              )}
              <button className="btn btn--sm btn--icon btn--quiet" aria-label="Cerrar aviso" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
                <X size={16} />
              </button>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastCtx.Provider>
  )
}

export const useToast = () => useContext(ToastCtx)

// ---------- Capas: diálogo ----------

/** Escape cierra y Tab queda dentro de la capa, solo si es la capa superior. */
function useModalKeys(ref: React.RefObject<HTMLElement | null>, onClose: () => void) {
  const isTop = useTopLayer()
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!isTop()) return
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        onClose()
        return
      }
      if (e.key === 'Tab' && ref.current) {
        const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement)
        if (!items.length) return
        const first = items[0]
        const last = items[items.length - 1]
        const active = document.activeElement as HTMLElement | null
        if (!active || !ref.current.contains(active)) {
          e.preventDefault()
          first.focus()
        } else if (e.shiftKey && active === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && active === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [ref, onClose, isTop])
}

function useFocusReturn(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const el = ref.current
    const first = el?.querySelector<HTMLElement>('[data-autofocus]') ?? el?.querySelector<HTMLElement>(FOCUSABLE)
    first?.focus()
    return () => prev?.focus?.()
  }, [ref])
}

export function Dialog({ title, sub, onClose, children, foot, width }: { title: string; sub?: ReactNode; onClose: () => void; children: ReactNode; foot?: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const uid = useId()
  const titleId = `${uid}-title`
  const subId = `${uid}-sub`
  useModalKeys(ref, onClose)
  useFocusReturn(ref)
  return createPortal(
    <>
      <div className="scrim" onMouseDown={onClose} />
      <div
        ref={ref}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={sub ? subId : undefined}
        style={width ? ({ '--_w': `${width}px` } as React.CSSProperties) : undefined}
      >
        <div className="dialog__head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {sub && (
              <p id={subId} className="muted" style={{ marginTop: 4, fontSize: 'var(--t-small)' }}>
                {sub}
              </p>
            )}
          </div>
          <button className="btn btn--quiet btn--icon btn--sm" onClick={onClose} aria-label="Cerrar">
            <X size={18} />
          </button>
        </div>
        <div className="dialog__body">{children}</div>
        {foot && <div className="dialog__foot">{foot}</div>}
      </div>
    </>,
    document.body,
  )
}

export function Confirm({ title, children, confirm, danger, onConfirm, onClose }: { title: string; children: ReactNode; confirm: string; danger?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Dialog
      title={title}
      onClose={onClose}
      width={480}
      foot={
        <>
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button
            className={`btn ${danger ? 'btn--danger' : 'btn--primary'}`}
            data-autofocus
            onClick={() => {
              onConfirm()
              onClose()
            }}
          >
            {confirm}
          </button>
        </>
      }
    >
      {children}
    </Dialog>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const MOD = isMac ? '⌘' : 'Ctrl'

/** Devuelve la hora actual y se actualiza cada `ms`. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}
