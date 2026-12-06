import { useSyncExternalStore } from 'react'
import type { Candidato, Estado, Fila } from './types'
import { crearEscenario } from './seed'

// Estado local del tablero. Mientras no exista la API del backend, todo vive
// en el navegador (localStorage) para que la demo persista al recargar.

const KEY = 'coordinacion-quirurgica:demo:v1'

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
  if (opts?.undo) {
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
  state = crearEscenario()
  undoStack.length = 0
  redoStack.length = 0
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    /* ignorar */
  }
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
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    undoLabel: undoStack[undoStack.length - 1]?.label ?? null,
    redoLabel: redoStack[redoStack.length - 1]?.label ?? null,
  }
}

// Sincroniza otras pestañas abiertas del tablero.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue) return
    try {
      state = JSON.parse(e.newValue)
      emit()
    } catch {
      /* ignorar */
    }
  })
}
