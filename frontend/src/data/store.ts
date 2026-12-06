import { useSyncExternalStore } from 'react'
import type { Candidato, Estado, Fila } from './types'
import { crearEscenario } from './seed'

// Estado del tablero. En modo local (simulador) todo vive en el navegador
// (localStorage) para que la demo persista al recargar. En modo backend el
// estado se reemplaza con lo que responde la API y no se persiste: la demo
// local queda guardada aparte y vuelve intacta si el backend se desconecta.

const KEY = 'coordinacion-quirurgica:demo:v2'

/** true mientras el tablero muestra datos del backend (lo controla backendBridge). */
let remoto = false
/** Estado local guardado al entrar en modo backend. */
let respaldoLocal: Estado | null = null

function load(): Estado {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Estado
      if (parsed && parsed.version === 1 && Array.isArray(parsed.filas)) return parsed
    }
  } catch {
    /* estado corrupto: se vuelve al escenario */
  }
  return crearEscenario()
}

let state: Estado = load()
const listeners = new Set<() => void>()

type Snapshot = { filas: Fila[]; candidatos: Candidato[]; label: string }
const undoStack: Snapshot[] = []
const redoStack: Snapshot[] = []
let historyVersion = 0
const historyListeners = new Set<() => void>()

let persistTimer: ReturnType<typeof setTimeout> | null = null
function persist() {
  if (remoto) return
  if (persistTimer) clearTimeout(persistTimer)
  persistTimer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      /* sin espacio: la demo sigue en memoria */
    }
  }, 150)
}

function emit() {
  listeners.forEach((l) => l())
}
function emitHistory() {
  historyVersion++
  historyListeners.forEach((l) => l())
}

export function getState(): Estado {
  return state
}

export function setState(next: Estado | ((s: Estado) => Estado), opts?: { undo?: string }) {
  const prev = state
  const n = typeof next === 'function' ? next(prev) : next
  if (n === prev) return
  // En modo backend no hay deshacer local: el backend es la fuente de verdad.
  if (opts?.undo && !remoto) {
    undoStack.push({ filas: prev.filas, candidatos: prev.candidatos, label: opts.undo })
    if (undoStack.length > 100) undoStack.shift()
    redoStack.length = 0
    emitHistory()
  }
  state = n
  persist()
  emit()
}

export function undo(): string | null {
  if (remoto) return null
  const s = undoStack.pop()
  if (!s) return null
  redoStack.push({ filas: state.filas, candidatos: state.candidatos, label: s.label })
  state = { ...state, filas: s.filas, candidatos: s.candidatos }
  persist()
  emit()
  emitHistory()
  return s.label
}

export function redo(): string | null {
  if (remoto) return null
  const s = redoStack.pop()
  if (!s) return null
  undoStack.push({ filas: state.filas, candidatos: state.candidatos, label: s.label })
  state = { ...state, filas: s.filas, candidatos: s.candidatos }
  persist()
  emit()
  emitHistory()
  return s.label
}

export function resetDemo() {
  const escenario = crearEscenario()
  try {
    localStorage.setItem(KEY, JSON.stringify(escenario))
  } catch {
    /* ignorar */
  }
  // En modo backend se reinicia solo la demo local guardada; el tablero sigue mostrando el backend.
  if (remoto) {
    respaldoLocal = escenario
    return
  }
  state = escenario
  undoStack.length = 0
  redoStack.length = 0
  emit()
  emitHistory()
}

// ---------- Modo backend ----------

export function esRemoto(): boolean {
  return remoto
}

/** Entra en modo backend: guarda la demo local y muestra el estado que llega de la API. */
export function activarModoRemoto(inicial: Estado) {
  if (persistTimer) {
    clearTimeout(persistTimer)
    persistTimer = null
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      /* sin espacio: la demo sigue en memoria */
    }
  }
  if (!remoto) respaldoLocal = state
  remoto = true
  state = inicial
  undoStack.length = 0
  redoStack.length = 0
  emit()
  emitHistory()
}

/** Vuelve al simulador local con la demo tal como estaba antes de conectar. */
export function desactivarModoRemoto() {
  if (!remoto) return
  remoto = false
  state = respaldoLocal ?? load()
  respaldoLocal = null
  undoStack.length = 0
  redoStack.length = 0
  emit()
  emitHistory()
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** El selector debe devolver una referencia existente del estado (no objetos nuevos). */
export function useStore<T>(selector: (s: Estado) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state))
}

export function useHistory() {
  useSyncExternalStore(
    (l) => {
      historyListeners.add(l)
      return () => historyListeners.delete(l)
    },
    () => historyVersion,
  )
  return {
    canUndo: !remoto && undoStack.length > 0,
    canRedo: !remoto && redoStack.length > 0,
    undoLabel: remoto ? null : (undoStack[undoStack.length - 1]?.label ?? null),
    redoLabel: remoto ? null : (redoStack[redoStack.length - 1]?.label ?? null),
  }
}

// Sincroniza otras pestañas abiertas del tablero (solo la demo local).
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue) return
    try {
      const otro = JSON.parse(e.newValue) as Estado
      if (remoto) respaldoLocal = otro
      else {
        state = otro
        emit()
      }
    } catch {
      /* ignorar */
    }
  })
}
