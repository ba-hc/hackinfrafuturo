import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AlertCircle, AlertTriangle, ArrowDown, ArrowUp, Check, ClipboardPaste, Copy, CopyPlus, Lock, Plus, Rows3, Scissors, Trash2 } from 'lucide-react'
import { Menu, MOD, type MenuItem } from './ui'
import { parseTSV, toTSV } from '../data/csv'
import { normalizar } from '../data/format'
import type { Problemas } from '../data/validation'

// Grilla tipo planilla: se maneja como Excel. Flechas, Tab, Enter, escribir
// para reemplazar, F2 o doble clic para editar, Supr para borrar, Ctrl+C/V
// con Excel, Ctrl+Z para deshacer, Ctrl+D o el cuadradito para rellenar.

export type Parse<R> = (text: string, row: R) => { ok: true; patch: Partial<R> } | { ok: false; mensaje: string }

export interface GridColumn<R> {
  key: string
  title: string
  width: number
  minWidth?: number
  flex?: boolean
  align?: 'left' | 'right' | 'center'
  mono?: boolean
  options?: string[]
  get: (row: R) => string
  display?: (row: R) => ReactNode
  parse?: Parse<R>
  activate?: (row: R) => void
  placeholder?: string
  hint?: string
  sortValue?: (row: R) => string | number
}

export interface GridProps<R> {
  id: string
  rows: R[]
  columns: GridColumn<R>[]
  rowId: (r: R) => string
  ariaLabel: string
  problemas?: (r: R) => Problemas | undefined
  onCommit?: (changes: { id: string; patch: Partial<R> }[]) => void
  onCreate?: (patches: Partial<R>[], index?: number) => string[]
  onDelete?: (ids: string[]) => void
  newRow?: () => R
  newRowLabel?: string
  rowMenu?: (r: R) => MenuItem[]
  onOpenRow?: (r: R) => void
  rowClass?: (r: R, prev: R | undefined) => string | undefined
  onUndo?: () => void
  onRedo?: () => void
  onNotice?: (msg: string, tone?: 'ok' | 'bad' | 'info') => void
  footer?: ReactNode
  empty?: ReactNode
  focusRowId?: string | null
  sumLabel?: (key: string, total: number) => string | null
  /** Avisa cuando cambia la fila de la celda activa (null en la fila nueva o sin filas). */
  onActiveRowChange?: (row: R | null) => void
}

type Pos = { r: number; c: number }
type Edit = { r: number; c: number; text: string; mode: 'replace' | 'edit'; error?: string; opt: number; source: 'cell' | 'fbar' }

const RH = 52 // ancho de la columna de números
const ROW_H = 44
const HEAD_H = 40

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n))

function letra(c: number): string {
  let s = ''
  let n = c + 1
  while (n > 0) {
    const m = (n - 1) % 26
    s = String.fromCharCode(65 + m) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

export function Grid<R>(props: GridProps<R>) {
  const { columns, rowId, onCommit, onCreate, onDelete, problemas } = props
  const readOnly = !onCommit
  const canCreate = !!onCreate && !!props.newRow

  // ---------- Orden ----------
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null)
  const rows = useMemo(() => {
    if (!sort) return props.rows
    const col = columns.find((c) => c.key === sort.key)
    if (!col) return props.rows
    const val = col.sortValue ?? ((r: R) => normalizar(col.get(r)))
    return [...props.rows].sort((a, b) => {
      const va = val(a)
      const vb = val(b)
      if (va === vb) return 0
      if (va === '' || va == null) return 1
      if (vb === '' || vb == null) return -1
      return (va < vb ? -1 : 1) * sort.dir
    })
  }, [props.rows, sort, columns])

  const total = rows.length + (canCreate ? 1 : 0) // + fila nueva
  const nCols = columns.length

  // ---------- Anchos ----------
  const storageKey = `grid-anchos:${props.id}`
  const [anchos, setAnchos] = useState<Record<string, number>>(() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) || '{}')
    } catch {
      return {}
    }
  })
  const scrollRef = useRef<HTMLDivElement>(null)
  const [areaW, setAreaW] = useState(0)
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setAreaW(el.clientWidth))
    ro.observe(el)
    setAreaW(el.clientWidth)
    return () => ro.disconnect()
  }, [])

  const widths = useMemo(() => {
    const base = columns.map((c) => anchos[c.key] ?? c.width)
    const sum = base.reduce((a, b) => a + b, 0) + RH
    const extra = areaW - sum - 1
    const flexIdx = columns.map((c, i) => (c.flex && anchos[c.key] == null ? i : -1)).filter((i) => i >= 0)
    if (extra > 0 && flexIdx.length) {
      const add = Math.floor(extra / flexIdx.length)
      flexIdx.forEach((i) => (base[i] += add))
    }
    return base
  }, [columns, anchos, areaW])

  const lefts = useMemo(() => {
    const out: number[] = []
    let x = RH
    for (const w of widths) {
      out.push(x)
      x += w
    }
    return out
  }, [widths])
  const totalW = RH + widths.reduce((a, b) => a + b, 0)
  const template = `${RH}px ${widths.map((w) => `${w}px`).join(' ')}`

  // ---------- Selección ----------
  const [active, setActive] = useState<Pos>({ r: 0, c: 0 })
  const [anchor, setAnchor] = useState<Pos>({ r: 0, c: 0 })
  const [edit, setEdit] = useState<Edit | null>(null)
  const [copied, setCopied] = useState<{ r0: number; r1: number; c0: number; c1: number } | null>(null)
  const [fillTo, setFillTo] = useState<number | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; r: number } | null>(null)
  const drag = useRef<null | 'select' | 'rows' | 'fill'>(null)

  const sel = useMemo(
    () => ({
      r0: Math.min(anchor.r, active.r),
      r1: Math.max(anchor.r, active.r),
      c0: Math.min(anchor.c, active.c),
      c1: Math.max(anchor.c, active.c),
    }),
    [anchor, active],
  )

  // Mantener la selección dentro de la grilla cuando cambian las filas.
  useEffect(() => {
    const maxR = Math.max(0, total - 1)
    if (active.r > maxR || anchor.r > maxR) {
      setActive((a) => ({ ...a, r: clamp(a.r, 0, maxR) }))
      setAnchor((a) => ({ ...a, r: clamp(a.r, 0, maxR) }))
    }
  }, [total, active.r, anchor.r])

  // Saltar a una fila pedida desde afuera (por ejemplo, desde una alerta).
  useEffect(() => {
    if (!props.focusRowId) return
    const i = rows.findIndex((r) => rowId(r) === props.focusRowId)
    if (i >= 0) {
      setActive({ r: i, c: 0 })
      setAnchor({ r: i, c: 0 })
      scrollRef.current?.focus({ preventScroll: true })
    }
  }, [props.focusRowId, rows, rowId])

  const rowAt = (r: number): R | null => (r < rows.length ? rows[r] : null)

  // Notificar la fila activa solo cuando cambia su id (o pasa a null), sin renders extra.
  const lastActiveId = useRef<string | null | undefined>(undefined)
  const onActiveRowChange = props.onActiveRowChange
  useEffect(() => {
    if (!onActiveRowChange) return
    const row = active.r < rows.length ? rows[active.r] : null
    const id = row ? rowId(row) : null
    if (id === lastActiveId.current) return
    lastActiveId.current = id
    onActiveRowChange(row)
  }, [active.r, rows, rowId, onActiveRowChange])

  const isGhost = (r: number) => canCreate && r === rows.length

  const editable = (_r: number, c: number) => {
    if (readOnly) return false
    const col = columns[c]
    if (!col?.parse) return false
    return true
  }

  // Desplazar la celda activa a la vista.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const top = HEAD_H + active.r * ROW_H
    const bottom = top + ROW_H
    const left = lefts[active.c] ?? RH
    const right = left + (widths[active.c] ?? 0)
    if (top - HEAD_H < el.scrollTop) el.scrollTop = top - HEAD_H
    else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight
    if (left - RH < el.scrollLeft) el.scrollLeft = left - RH
    else if (right > el.scrollLeft + el.clientWidth) el.scrollLeft = right - el.clientWidth
  }, [active, lefts, widths])

  const focusSheet = () => scrollRef.current?.focus({ preventScroll: true })

  const moveTo = (p: Pos, extend = false) => {
    const np = { r: clamp(p.r, 0, Math.max(0, total - 1)), c: clamp(p.c, 0, nCols - 1) }
    setActive(np)
    if (!extend) setAnchor(np)
  }

  // ---------- Edición ----------
  const startEdit = (mode: Edit['mode'], text?: string, pos: Pos = active, source: Edit['source'] = 'cell') => {
    if (!editable(pos.r, pos.c)) {
      const row = rowAt(pos.r)
      const col = columns[pos.c]
      if (row && col.activate) col.activate(row)
      else if (row && !readOnly && !col.parse) props.onNotice?.(`La columna “${col.title}” se actualiza sola con las llamadas.`, 'info')
      return
    }
    const row = rowAt(pos.r)
    const current = row ? columns[pos.c].get(row) : ''
    const initial = text ?? current
    const opts = columns[pos.c].options
    setEdit({ r: pos.r, c: pos.c, text: initial, mode, opt: opts ? Math.max(0, opts.indexOf(current)) : -1, source })
  }

  const filteredOptions = (e: Edit | null) => {
    if (!e) return [] as string[]
    const opts = columns[e.c].options
    if (!opts) return []
    if (e.mode === 'edit' && opts.includes(e.text)) return opts
    const n = normalizar(e.text)
    if (!n) return opts
    return opts.filter((o) => normalizar(o).includes(n) || normalizar(o).replace(/\D/g, '') === n)
  }

  const commitEdit = (move: 'down' | 'right' | 'left' | 'up' | 'none', viaBlur = false) => {
    if (!edit) return
    const col = columns[edit.c]
    const row = rowAt(edit.r)
    let text = edit.text
    const opts = filteredOptions(edit)
    if (col.options && opts.length && edit.opt >= 0 && opts[edit.opt] != null && text.trim() !== '') text = opts[edit.opt]
    const target = row ?? props.newRow!()
    const before = row ? col.get(row) : ''
    if (text === before && !isGhost(edit.r)) {
      setEdit(null)
      afterCommit(move)
      return
    }
    const res = col.parse!(text, target)
    if (!res.ok) {
      if (viaBlur) {
        props.onNotice?.(`${col.title}: ${res.mensaje}`, 'bad')
        setEdit(null)
      } else setEdit({ ...edit, error: res.mensaje })
      return
    }
    if (isGhost(edit.r)) {
      if (text.trim() !== '') onCreate?.([{ ...res.patch }], undefined)
    } else if (row) {
      onCommit?.([{ id: rowId(row), patch: res.patch }])
    }
    setEdit(null)
    afterCommit(move)
  }

  const afterCommit = (move: 'down' | 'right' | 'left' | 'up' | 'none') => {
    const d = { down: [1, 0], up: [-1, 0], right: [0, 1], left: [0, -1], none: [0, 0] }[move]
    if (move === 'right' && active.c === nCols - 1) moveTo({ r: active.r + 1, c: 0 })
    else moveTo({ r: active.r + d[0], c: active.c + d[1] })
    requestAnimationFrame(focusSheet)
  }

  // ---------- Operaciones sobre la selección ----------
  const selectionText = () => {
    const out: string[][] = []
    for (let r = sel.r0; r <= sel.r1; r++) {
      const row = rowAt(r)
      if (!row) continue
      const line: string[] = []
      for (let c = sel.c0; c <= sel.c1; c++) line.push(columns[c].get(row))
      out.push(line)
    }
    return out
  }

  const copy = async (cut = false) => {
    const data = selectionText()
    if (!data.length) return
    const text = toTSV(data)
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      /* el evento copy de abajo lo cubre */
    }
    setCopied({ ...sel, r1: Math.min(sel.r1, rows.length - 1) })
    if (cut) clear()
    props.onNotice?.(cut ? 'Celdas cortadas. Pégalas con Ctrl+V.' : `Copiado: ${data.length * data[0].length === 1 ? '1 celda' : `${data.length} × ${data[0].length} celdas`}. Pégalo aquí o en Excel.`, 'ok')
  }

  const clear = () => {
    if (readOnly) return
    const changes: { id: string; patch: Partial<R> }[] = []
    for (let r = sel.r0; r <= sel.r1; r++) {
      const row = rowAt(r)
      if (!row) continue
      let patch: Partial<R> = {}
      for (let c = sel.c0; c <= sel.c1; c++) {
        const col = columns[c]
        if (!col.parse || col.get(row) === '') continue
        const res = col.parse('', { ...row, ...patch })
        if (res.ok) patch = { ...patch, ...res.patch }
      }
      if (Object.keys(patch).length) changes.push({ id: rowId(row), patch })
    }
    if (changes.length) onCommit?.(changes)
  }

  const pasteText = (text: string) => {
    if (readOnly) return
    const data = parseTSV(text)
    if (!data.length) return
    let fallidas = 0
    const changes: { id: string; patch: Partial<R> }[] = []
    const nuevas: Partial<R>[] = []
    // Un solo valor sobre un rango: rellena todo el rango, como Excel.
    const single = data.length === 1 && data[0].length === 1
    const r0 = sel.r0
    const c0 = sel.c0
    const rowsN = single ? sel.r1 - sel.r0 + 1 : data.length
    const colsN = single ? sel.c1 - sel.c0 + 1 : data[0].length
    for (let i = 0; i < rowsN; i++) {
      const r = r0 + i
      const existing = rowAt(r)
      if (!existing && !canCreate) break
      let obj: R = existing ?? props.newRow!()
      let patch: Partial<R> = {}
      for (let j = 0; j < colsN; j++) {
        const c = c0 + j
        if (c >= nCols) break
        const col = columns[c]
        if (!col.parse) continue
        const v = single ? data[0][0] : (data[i]?.[j] ?? '')
        const res = col.parse(v.trim(), obj)
        if (res.ok) {
          patch = { ...patch, ...res.patch }
          obj = { ...obj, ...res.patch }
        } else fallidas++
      }
      if (existing) {
        if (Object.keys(patch).length) changes.push({ id: rowId(existing), patch })
      } else if (Object.keys(patch).length) nuevas.push(patch)
    }
    if (changes.length) onCommit?.(changes)
    if (nuevas.length) onCreate?.(nuevas)
    setActive({ r: r0 + rowsN - 1, c: Math.min(nCols - 1, c0 + colsN - 1) })
    setAnchor({ r: r0, c: c0 })
    setCopied(null)
    const pegadas = changes.length + nuevas.length
    if (fallidas) props.onNotice?.(`${fallidas} ${fallidas === 1 ? 'celda no se pegó' : 'celdas no se pegaron'}: el formato no corresponde a la columna.`, 'bad')
    else if (pegadas) props.onNotice?.(`Pegado en ${pegadas} ${pegadas === 1 ? 'fila' : 'filas'}${nuevas.length ? `; ${nuevas.length} nuevas` : ''}.`, 'ok')
  }

  const fillDown = (from: number, to: number) => {
    if (readOnly || to <= from) return
    const srcRows: R[] = []
    for (let r = sel.r0; r <= Math.min(sel.r1, rows.length - 1); r++) srcRows.push(rows[r])
    if (!srcRows.length) return
    const changes: { id: string; patch: Partial<R> }[] = []
    for (let r = from + 1; r <= Math.min(to, rows.length - 1); r++) {
      const target = rows[r]
      const src = srcRows[(r - from - 1) % srcRows.length]
      let patch: Partial<R> = {}
      for (let c = sel.c0; c <= sel.c1; c++) {
        const col = columns[c]
        if (!col.parse) continue
        const res = col.parse(col.get(src), { ...target, ...patch })
        if (res.ok) patch = { ...patch, ...res.patch }
      }
      if (Object.keys(patch).length) changes.push({ id: rowId(target), patch })
    }
    if (changes.length) {
      onCommit?.(changes)
      props.onNotice?.(`Relleno hacia abajo en ${changes.length} ${changes.length === 1 ? 'fila' : 'filas'}.`, 'ok')
    }
  }

  const selectedRowIds = () => {
    const ids: string[] = []
    for (let r = sel.r0; r <= sel.r1; r++) {
      const row = rowAt(r)
      if (row) ids.push(rowId(row))
    }
    return ids
  }

  const deleteRows = () => {
    const ids = selectedRowIds()
    if (ids.length && onDelete) onDelete(ids)
  }

  const insertRow = (offset: 0 | 1) => {
    if (!onCreate || !props.newRow) return
    const row = rowAt(sel.r0)
    // La fila nueva hereda fecha, pabellón y especialidad de la vecina si existen.
    const heredado: Partial<R> = {}
    if (row) {
      for (const k of ['fecha', 'pabellon', 'especialidad'] as const) {
        if (k in (row as object)) (heredado as Record<string, unknown>)[k] = (row as Record<string, unknown>)[k]
      }
    }
    const idxInSource = row ? props.rows.indexOf(row) : props.rows.length
    onCreate([heredado], idxInSource + offset)
    if (offset === 1) moveTo({ r: sel.r0 + 1, c: active.c })
  }

  // ---------- Teclado ----------
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (edit) return // el editor maneja sus teclas
    const mod = e.metaKey || e.ctrlKey
    const k = e.key
    const pageRows = Math.max(1, Math.floor(((scrollRef.current?.clientHeight ?? 400) - HEAD_H) / ROW_H) - 1)
    const lastR = Math.max(0, total - 1)
    const handled = () => {
      e.preventDefault()
      e.stopPropagation()
    }
    if (mod && k.toLowerCase() === 'z') {
      handled()
      if (e.shiftKey) props.onRedo?.()
      else props.onUndo?.()
      return
    }
    if (mod && k.toLowerCase() === 'y') {
      handled()
      props.onRedo?.()
      return
    }
    if (mod && k.toLowerCase() === 'c') {
      handled()
      void copy(false)
      return
    }
    if (mod && k.toLowerCase() === 'x') {
      handled()
      void copy(true)
      return
    }
    if (mod && k.toLowerCase() === 'a') {
      handled()
      setAnchor({ r: 0, c: 0 })
      setActive({ r: Math.max(0, rows.length - 1), c: nCols - 1 })
      return
    }
    if (mod && k.toLowerCase() === 'd') {
      handled()
      if (sel.r1 > sel.r0) {
        const top = sel.r0
        const savedR1 = sel.r1
        // Excel: Ctrl+D copia la primera fila del rango en las de abajo.
        const srcRow = rows[top]
        if (!srcRow) return
        const changes: { id: string; patch: Partial<R> }[] = []
        for (let r = top + 1; r <= Math.min(savedR1, rows.length - 1); r++) {
          let patch: Partial<R> = {}
          for (let c = sel.c0; c <= sel.c1; c++) {
            const col = columns[c]
            if (!col.parse) continue
            const res = col.parse(col.get(srcRow), { ...rows[r], ...patch })
            if (res.ok) patch = { ...patch, ...res.patch }
          }
          if (Object.keys(patch).length) changes.push({ id: rowId(rows[r]), patch })
        }
        if (changes.length) onCommit?.(changes)
      }
      return
    }
    switch (k) {
      case 'ArrowUp':
        handled()
        moveTo({ r: mod ? 0 : active.r - 1, c: active.c }, e.shiftKey)
        return
      case 'ArrowDown':
        handled()
        moveTo({ r: mod ? lastR : active.r + 1, c: active.c }, e.shiftKey)
        return
      case 'ArrowLeft':
        handled()
        moveTo({ r: active.r, c: mod ? 0 : active.c - 1 }, e.shiftKey)
        return
      case 'ArrowRight':
        handled()
        moveTo({ r: active.r, c: mod ? nCols - 1 : active.c + 1 }, e.shiftKey)
        return
      case 'PageDown':
        handled()
        moveTo({ r: active.r + pageRows, c: active.c }, e.shiftKey)
        return
      case 'PageUp':
        handled()
        moveTo({ r: active.r - pageRows, c: active.c }, e.shiftKey)
        return
      case 'Home':
        handled()
        moveTo({ r: mod ? 0 : active.r, c: 0 }, e.shiftKey)
        return
      case 'End':
        handled()
        moveTo({ r: mod ? lastR : active.r, c: nCols - 1 }, e.shiftKey)
        return
      case 'Tab':
        handled()
        if (e.shiftKey) {
          if (active.c === 0) moveTo({ r: active.r - 1, c: nCols - 1 })
          else moveTo({ r: active.r, c: active.c - 1 })
        } else if (active.c === nCols - 1) moveTo({ r: active.r + 1, c: 0 })
        else moveTo({ r: active.r, c: active.c + 1 })
        return
      case 'Enter':
        handled()
        if (e.shiftKey) moveTo({ r: active.r - 1, c: active.c })
        else startEdit('edit')
        return
      case 'F2':
        handled()
        startEdit('edit')
        return
      case 'Escape':
        if (copied || sel.r0 !== sel.r1 || sel.c0 !== sel.c1) {
          handled()
          setCopied(null)
          setAnchor(active)
        }
        return
      case 'Delete':
      case 'Backspace':
        handled()
        clear()
        return
      case 'ContextMenu': {
        handled()
        const el = scrollRef.current!.getBoundingClientRect()
        setMenu({ x: el.left + (lefts[active.c] ?? 0) - scrollRef.current!.scrollLeft + 24, y: el.top + HEAD_H + (active.r + 1) * ROW_H - scrollRef.current!.scrollTop, r: active.r })
        return
      }
      case ' ':
        if (!editable(active.r, active.c)) {
          handled()
          const row = rowAt(active.r)
          if (row && columns[active.c].activate) columns[active.c].activate!(row)
          return
        }
    }
    if (k === 'F10' && e.shiftKey) {
      handled()
      const el = scrollRef.current!.getBoundingClientRect()
      setMenu({ x: el.left + (lefts[active.c] ?? 0) + 24, y: el.top + HEAD_H + (active.r + 1) * ROW_H - scrollRef.current!.scrollTop, r: active.r })
      return
    }
    // Teclas que escriben: también Option en Mac y AltGr en Windows (ej. @ en teclado español).
    const escribe = k.length === 1 && !e.metaKey && !(e.ctrlKey && !e.altKey)
    if (escribe) {
      if (editable(active.r, active.c)) {
        handled()
        setAnchor(active)
        startEdit('replace', k)
      }
      return
    }
    // Tilde con tecla muerta (á, é, ñ en algunos teclados) o IME: abre el editor vacío
    // y deja que el sistema escriba el carácter compuesto ahí.
    if ((k === 'Dead' || k === 'Process') && editable(active.r, active.c)) {
      setAnchor(active)
      startEdit('replace', '')
    }
  }

  const onPaste = (e: React.ClipboardEvent) => {
    if (edit) return
    e.preventDefault()
    pasteText(e.clipboardData.getData('text/plain'))
  }

  const onCopyEvt = (e: React.ClipboardEvent) => {
    if (edit) return
    e.preventDefault()
    e.clipboardData.setData('text/plain', toTSV(selectionText()))
    setCopied({ ...sel })
  }

  // ---------- Mouse ----------
  const posFromEvent = (e: React.MouseEvent | MouseEvent): Pos | null => {
    const el = scrollRef.current
    if (!el) return null
    const rect = el.getBoundingClientRect()
    const x = e.clientX - rect.left + el.scrollLeft
    const y = e.clientY - rect.top + el.scrollTop - HEAD_H
    const r = Math.floor(y / ROW_H)
    let c = -1
    for (let i = 0; i < lefts.length; i++) if (x >= lefts[i]) c = i
    return { r: clamp(r, 0, Math.max(0, total - 1)), c }
  }

  useEffect(() => {
    const move = (e: MouseEvent) => {
      if (!drag.current) return
      const p = posFromEvent(e)
      if (!p) return
      if (drag.current === 'select') setActive({ r: p.r, c: Math.max(0, p.c) })
      else if (drag.current === 'rows') setActive({ r: p.r, c: nCols - 1 })
      else if (drag.current === 'fill') setFillTo(Math.max(sel.r1, Math.min(p.r, rows.length - 1)))
      // Autodesplazamiento al arrastrar cerca del borde
      const el = scrollRef.current!
      const rect = el.getBoundingClientRect()
      if (e.clientY > rect.bottom - 24) el.scrollTop += 16
      else if (e.clientY < rect.top + HEAD_H + 8) el.scrollTop -= 16
    }
    const up = () => {
      if (drag.current === 'fill' && fillTo != null) fillDown(sel.r1, fillTo)
      drag.current = null
      setFillTo(null)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
    return () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
  })

  const onCellMouseDown = (e: React.MouseEvent, r: number, c: number) => {
    if (e.button === 2) {
      if (r < sel.r0 || r > sel.r1 || c < sel.c0 || c > sel.c1) moveTo({ r, c })
      return
    }
    if ((e.target as HTMLElement).closest('button, a')) return
    e.preventDefault()
    if (edit) commitEdit('none', true)
    focusSheet()
    if (e.shiftKey) setActive({ r, c })
    else moveTo({ r, c })
    drag.current = 'select'
  }

  const onRowHeaderMouseDown = (e: React.MouseEvent, r: number) => {
    e.preventDefault()
    if (edit) commitEdit('none', true)
    focusSheet()
    if (e.shiftKey) setActive({ r, c: nCols - 1 })
    else {
      setAnchor({ r, c: 0 })
      setActive({ r, c: nCols - 1 })
    }
    drag.current = 'rows'
  }

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault()
    const p = posFromEvent(e)
    if (!p) return
    setMenu({ x: e.clientX, y: e.clientY, r: p.r })
  }

  // ---------- Redimensionar columnas ----------
  const resizing = useRef<{ key: string; x: number; w: number } | null>(null)
  const [resizeKey, setResizeKey] = useState<string | null>(null)
  const onResizeDown = (e: React.MouseEvent, i: number) => {
    e.preventDefault()
    e.stopPropagation()
    resizing.current = { key: columns[i].key, x: e.clientX, w: widths[i] }
    setResizeKey(columns[i].key)
    const move = (ev: MouseEvent) => {
      const s = resizing.current
      if (!s) return
      const col = columns.find((c) => c.key === s.key)!
      const w = Math.max(col.minWidth ?? 64, s.w + ev.clientX - s.x)
      setAnchos((a) => ({ ...a, [s.key]: w }))
    }
    const up = () => {
      resizing.current = null
      setResizeKey(null)
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      setAnchos((a) => {
        localStorage.setItem(storageKey, JSON.stringify(a))
        return a
      })
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  // ---------- Menú contextual ----------
  const menuItems = (r: number): MenuItem[] => {
    const row = rowAt(r)
    const n = sel.r1 - sel.r0 + 1
    const items: MenuItem[] = []
    if (row && props.rowMenu) {
      items.push(...props.rowMenu(row))
      items.push({ sep: true })
    }
    items.push(
      { label: 'Copiar', icon: <Copy size={16} />, shortcut: `${MOD}+C`, onSelect: () => void copy(false), disabled: !row },
      { label: 'Cortar', icon: <Scissors size={16} />, shortcut: `${MOD}+X`, onSelect: () => void copy(true), disabled: !row || readOnly },
      {
        label: 'Pegar',
        icon: <ClipboardPaste size={16} />,
        shortcut: `${MOD}+V`,
        disabled: readOnly,
        onSelect: async () => {
          try {
            pasteText(await navigator.clipboard.readText())
          } catch {
            props.onNotice?.(`Usa ${MOD}+V para pegar: el navegador no deja leer el portapapeles desde el menú.`, 'info')
          }
        },
      },
    )
    if (onCreate && props.newRow && !readOnly) {
      items.push(
        { sep: true },
        { label: 'Insertar fila arriba', icon: <ArrowUp size={16} />, onSelect: () => insertRow(0), disabled: !row },
        { label: 'Insertar fila abajo', icon: <ArrowDown size={16} />, onSelect: () => insertRow(1) },
        {
          label: n > 1 ? `Duplicar ${n} filas` : 'Duplicar fila',
          icon: <CopyPlus size={16} />,
          disabled: !row,
          onSelect: () => {
            const copias: Partial<R>[] = []
            for (let i = sel.r0; i <= sel.r1; i++) {
              const rr = rowAt(i)
              if (!rr) continue
              const p: Partial<R> = {}
              for (const col of columns) {
                if (!col.parse) continue
                const res = col.parse(col.get(rr), props.newRow!())
                if (res.ok) Object.assign(p, res.patch)
              }
              copias.push(p)
            }
            const last = rowAt(sel.r1)
            onCreate(copias, last ? props.rows.indexOf(last) + 1 : undefined)
          },
        },
      )
    }
    if (onDelete && !readOnly) {
      items.push({ sep: true }, { label: n > 1 ? `Eliminar ${n} filas` : 'Eliminar fila', icon: <Trash2 size={16} />, danger: true, onSelect: deleteRows, disabled: !row })
    }
    return items
  }

  // ---------- Barra de fórmulas ----------
  const activeRow = rowAt(active.r)
  const activeCol = columns[active.c]
  const activeProblem = activeRow && problemas ? problemas(activeRow)?.[activeCol.key] : undefined
  const fbarValue = edit && edit.r === active.r && edit.c === active.c ? edit.text : activeRow ? activeCol.get(activeRow) : ''
  const fbarRef = useRef<HTMLInputElement>(null)

  // ---------- Resumen de la selección ----------
  const resumen = useMemo(() => {
    const cells = (sel.r1 - sel.r0 + 1) * (sel.c1 - sel.c0 + 1)
    const rowsSel = Math.min(sel.r1, rows.length - 1) - sel.r0 + 1
    let suma: string | null = null
    if (props.sumLabel && sel.c0 === sel.c1 && rowsSel > 1) {
      const col = columns[sel.c0]
      let t = 0
      let any = false
      for (let r = sel.r0; r <= sel.r1; r++) {
        const row = rowAt(r)
        if (!row) continue
        const v = parseFloat(col.get(row))
        if (!isNaN(v)) {
          t += v
          any = true
        }
      }
      if (any) suma = props.sumLabel(col.key, t)
    }
    return { cells, rowsSel: Math.max(0, rowsSel), suma }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, rows, columns])

  // ---------- Render ----------
  const overlay = (r0: number, r1: number, c0: number, c1: number) => ({
    left: lefts[c0],
    top: HEAD_H + r0 * ROW_H,
    width: lefts[c1] + widths[c1] - lefts[c0],
    height: (r1 - r0 + 1) * ROW_H,
  })

  const showRange = sel.r0 !== sel.r1 || sel.c0 !== sel.c1
  const fillVisible = !readOnly && !edit && sel.r1 < rows.length
  const activeBox = overlay(active.r, active.r, active.c, active.c)
  const rangeBox = overlay(sel.r0, sel.r1, sel.c0, sel.c1)
  const options = filteredOptions(edit)

  const onEditorKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!edit) return
    const hasList = !!columns[edit.c].options && options.length > 0
    const k = e.key
    if (k === 'Enter') {
      e.preventDefault()
      commitEdit(e.shiftKey ? 'up' : 'down')
    } else if (k === 'Tab') {
      e.preventDefault()
      commitEdit(e.shiftKey ? 'left' : 'right')
    } else if (k === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setEdit(null)
      requestAnimationFrame(focusSheet)
    } else if (hasList && (k === 'ArrowDown' || k === 'ArrowUp')) {
      e.preventDefault()
      const n = options.length
      setEdit({ ...edit, opt: k === 'ArrowDown' ? (edit.opt + 1) % n : (edit.opt - 1 + n) % n })
    } else if (edit.mode === 'replace' && (k === 'ArrowDown' || k === 'ArrowUp' || k === 'ArrowLeft' || k === 'ArrowRight')) {
      e.preventDefault()
      commitEdit(({ ArrowDown: 'down', ArrowUp: 'up', ArrowLeft: 'left', ArrowRight: 'right' } as const)[k])
    }
  }

  const resaltar = (o: string, q: string) => {
    const n = normalizar(q)
    if (!n) return o
    const i = normalizar(o).indexOf(n)
    if (i < 0) return o
    return (
      <>
        {o.slice(0, i)}
        <mark>{o.slice(i, i + n.length)}</mark>
        {o.slice(i + n.length)}
      </>
    )
  }

  const statusLabel = readOnly ? null : (
    <span className="statusbar__hint">
      <Rows3 size={14} aria-hidden /> Funciona como Excel: escribe sobre una celda, usa las flechas y pega con {MOD}+V
    </span>
  )

  return (
    <div className="sheet-wrap">
      <div className="fbar">
        <div className="fbar__ref" title={activeCol?.title}>
          <span className="fbar__cell">
            {letra(active.c)}
            {active.r + 1}
          </span>
          <span className="fbar__col">{activeCol?.title}</span>
          {!editable(active.r, active.c) && !readOnly && <Lock size={13} className="scell__lock" aria-label="Columna automática" />}
        </div>
        <div className="fbar__fx" aria-hidden>
          fx
        </div>
        <input
          ref={fbarRef}
          className="fbar__input"
          aria-label={`Contenido de ${activeCol?.title ?? 'la celda'}`}
          value={fbarValue}
          disabled={!editable(active.r, active.c)}
          placeholder={editable(active.r, active.c) ? (activeCol?.hint ?? activeCol?.placeholder ?? 'Escribe aquí o directamente en la celda') : ''}
          onFocus={() => {
            if (!edit) startEdit('edit', undefined, active, 'fbar')
            else setEdit((ed) => (ed ? { ...ed, source: 'fbar' } : ed))
          }}
          onChange={(e) => setEdit((ed) => (ed ? { ...ed, text: e.target.value, error: undefined } : { r: active.r, c: active.c, text: e.target.value, mode: 'edit', opt: -1, source: 'fbar' }))}
          onKeyDown={onEditorKey}
          onBlur={() => edit && commitEdit('none', true)}
        />
        {activeProblem && (
          <div className={`fbar__msg fbar__msg--${activeProblem.nivel}`} role="note">
            {activeProblem.nivel === 'error' ? <AlertCircle size={16} aria-hidden /> : <AlertTriangle size={16} aria-hidden />}
            <span title={activeProblem.mensaje}>{activeProblem.mensaje}</span>
          </div>
        )}
      </div>

      <div
        ref={scrollRef}
        className="sheet"
        role="grid"
        tabIndex={0}
        aria-label={props.ariaLabel}
        aria-rowcount={total + 1}
        aria-colcount={nCols}
        aria-multiselectable="true"
        aria-activedescendant={`${props.id}-c-${active.r}-${active.c}`}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onCopy={onCopyEvt}
        onContextMenu={onContextMenu}
        style={{ '--cols': template } as React.CSSProperties}
      >
        <div className="sheet__inner" style={{ width: Math.max(totalW, areaW), height: HEAD_H + total * ROW_H }}>
          <div className="srow srow--head" role="row" aria-rowindex={1}>
            <div
              className="scell scell--rh scell--head"
              role="columnheader"
              title="Seleccionar todo"
              onMouseDown={(e) => {
                e.preventDefault()
                focusSheet()
                setAnchor({ r: 0, c: 0 })
                setActive({ r: Math.max(0, rows.length - 1), c: nCols - 1 })
              }}
            >
              <span className="sr-only">Número de fila</span>
            </div>
            {columns.map((col, i) => {
              const s = sort?.key === col.key ? sort.dir : 0
              return (
                <div
                  key={col.key}
                  className={`scell scell--head${i >= sel.c0 && i <= sel.c1 ? ' is-sel' : ''}${col.align === 'right' ? ' scell--right' : ''}`}
                  role="columnheader"
                  aria-colindex={i + 1}
                  aria-sort={s === 1 ? 'ascending' : s === -1 ? 'descending' : 'none'}
                  title={`Ordenar por ${col.title.toLowerCase()}`}
                  onClick={() => setSort((p) => (p?.key !== col.key ? { key: col.key, dir: 1 } : p.dir === 1 ? { key: col.key, dir: -1 } : null))}
                >
                  <span className="scell__text">{col.title}</span>
                  {s === 1 && <ArrowUp size={13} aria-hidden />}
                  {s === -1 && <ArrowDown size={13} aria-hidden />}
                  {!col.parse && !readOnly && <Lock size={12} className="scell__lock" aria-hidden />}
                  <span className={`resizer${resizeKey === col.key ? ' is-active' : ''}`} onMouseDown={(e) => onResizeDown(e, i)} onClick={(e) => e.stopPropagation()} aria-hidden />
                </div>
              )
            })}
          </div>

          {rows.map((row, r) => {
            const prob = problemas?.(row)
            const flags = prob ? Object.values(prob) : []
            const flag = flags.some((p) => p?.nivel === 'error') ? 'error' : flags.length ? 'aviso' : null
            const rc = props.rowClass?.(row, rows[r - 1])
            const rowSel = r >= sel.r0 && r <= sel.r1
            return (
              <div key={rowId(row)} className={`srow srow--data${rc ? ` ${rc}` : ''}`} role="row" aria-rowindex={r + 2}>
                <div
                  className={`scell scell--rh${rowSel ? ' is-sel' : ''}`}
                  role="rowheader"
                  onMouseDown={(e) => onRowHeaderMouseDown(e, r)}
                  onDoubleClick={() => props.onOpenRow?.(row)}
                  aria-label={`Fila ${r + 1}${flag === 'error' ? ', con error' : flag ? ', con aviso' : ''}`}
                  title={props.onOpenRow ? 'Doble clic para ver el detalle' : undefined}
                >
                  {flag && <AlertCircle size={12} className={`rh__flag rh__flag--${flag}`} aria-label={flag === 'error' ? 'Fila con error' : 'Fila con aviso'} />}
                  {r + 1}
                </div>
                {columns.map((col, c) => {
                  const p = prob?.[col.key]
                  const isSel = rowSel && c >= sel.c0 && c <= sel.c1
                  const value = col.get(row)
                  const content = col.display ? col.display(row) : value
                  const empty = value === '' && !col.display
                  return (
                    <div
                      key={col.key}
                      id={`${props.id}-c-${r}-${c}`}
                      role="gridcell"
                      aria-colindex={c + 1}
                      aria-selected={isSel}
                      aria-readonly={!col.parse || readOnly}
                      aria-invalid={p?.nivel === 'error' || undefined}
                      title={p?.mensaje}
                      className={`scell${col.align === 'right' ? ' scell--right' : col.align === 'center' ? ' scell--center' : ''}${col.mono ? ' scell--mono' : ''}${!col.parse && !readOnly ? ' scell--ro' : ''}${p ? ` scell--${p.nivel}` : ''}${empty && col.placeholder ? ' scell--placeholder' : ''}`}
                      onMouseDown={(e) => onCellMouseDown(e, r, c)}
                      onDoubleClick={() => (col.parse ? startEdit('edit', undefined, { r, c }) : col.activate ? col.activate(row) : props.onOpenRow?.(row))}
                    >
                      {empty && col.placeholder ? <span className="scell__text">{col.placeholder}</span> : typeof content === 'string' ? <span className="scell__text">{content}</span> : content}
                    </div>
                  )
                })}
              </div>
            )
          })}

          {canCreate && (
            <div className="srow srow--ghost" role="row" aria-rowindex={rows.length + 2}>
              <div className={`scell scell--rh${sel.r1 >= rows.length && sel.r0 <= rows.length ? ' is-sel' : ''}`} role="rowheader" onMouseDown={(e) => onCellMouseDown(e, rows.length, 0)}>
                <Plus size={14} aria-hidden />
              </div>
              {columns.map((col, c) => (
                <div key={col.key} id={`${props.id}-c-${rows.length}-${c}`} role="gridcell" aria-colindex={c + 1} className="scell" onMouseDown={(e) => onCellMouseDown(e, rows.length, c)} onDoubleClick={() => startEdit('edit', '', { r: rows.length, c })}>
                  {c === 0 && <span className="ghost-hint">{props.newRowLabel ?? 'Escribe aquí para agregar una fila'}</span>}
                </div>
              ))}
            </div>
          )}

          {/* Capas de selección */}
          {copied && copied.r1 >= copied.r0 && <div className="sel-copy" style={overlay(copied.r0, copied.r1, copied.c0, copied.c1)} aria-hidden />}
          {showRange && <div className="sel-range" style={rangeBox} aria-hidden />}
          {fillTo != null && fillTo > sel.r1 && <div className="sel-fill" style={overlay(sel.r1 + 1, fillTo, sel.c0, sel.c1)} aria-hidden />}
          <div className="sel-active" style={activeBox} aria-hidden />
          {fillVisible && (
            <div
              className="fill-handle"
              title="Arrastra hacia abajo para rellenar"
              style={{ left: rangeBox.left + rangeBox.width - 6, top: rangeBox.top + rangeBox.height - 6 }}
              onMouseDown={(e) => {
                e.preventDefault()
                e.stopPropagation()
                drag.current = 'fill'
                setFillTo(sel.r1)
              }}
            />
          )}

          {edit && edit.source === 'fbar' && (
            <div className={`cell-editor${edit.error ? ' cell-editor--error' : ''}`} style={{ left: lefts[edit.c], top: HEAD_H + edit.r * ROW_H, width: widths[edit.c] }}>
              <div className="cell-editor__input" style={{ display: 'flex', alignItems: 'center', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                {edit.text}
              </div>
              {edit.error && (
                <div className="cell-editor__msg" role="alert">
                  {edit.error}
                </div>
              )}
            </div>
          )}
          {edit && edit.source === 'cell' && (
            <div
              className={`cell-editor${edit.error ? ' cell-editor--error' : ''}`}
              style={{
                left: lefts[edit.c],
                top: HEAD_H + edit.r * ROW_H,
                width: Math.max(widths[edit.c], columns[edit.c].flex ? 360 : columns[edit.c].options ? 220 : widths[edit.c]),
              }}
            >
              <input
                className="cell-editor__input"
                autoFocus
                value={edit.text}
                aria-label={`Editar ${columns[edit.c].title}`}
                aria-invalid={!!edit.error}
                aria-autocomplete={columns[edit.c].options ? 'list' : undefined}
                placeholder={columns[edit.c].hint}
                onChange={(e) => setEdit({ ...edit, text: e.target.value, error: undefined, opt: 0, mode: edit.mode })}
                onKeyDown={onEditorKey}
                onBlur={(e) => {
                  if (e.relatedTarget === fbarRef.current) return
                  commitEdit('none', true)
                }}
                onFocus={(e) => {
                  if (edit.mode === 'replace') {
                    const v = e.currentTarget.value
                    e.currentTarget.setSelectionRange(v.length, v.length)
                  } else e.currentTarget.select()
                }}
              />
              {edit.error && (
                <div className="cell-editor__msg" role="alert">
                  {edit.error}
                </div>
              )}
              {!edit.error && columns[edit.c].options && options.length > 0 && (
                <div className="cell-editor__list" role="listbox" aria-label={`Opciones de ${columns[edit.c].title}`}>
                  {options.map((o, i) => (
                    <div
                      key={o}
                      role="option"
                      aria-selected={i === edit.opt}
                      className="cell-editor__opt"
                      onMouseDown={(e) => {
                        e.preventDefault()
                        const col = columns[edit.c]
                        const row = rowAt(edit.r)
                        const res = col.parse!(o, row ?? props.newRow!())
                        if (res.ok) {
                          if (isGhost(edit.r)) onCreate?.([res.patch])
                          else if (row) onCommit?.([{ id: rowId(row), patch: res.patch }])
                        }
                        setEdit(null)
                        afterCommit('down')
                      }}
                      onMouseEnter={() => setEdit({ ...edit, opt: i })}
                    >
                      {resaltar(o, edit.mode === 'replace' ? edit.text : '')}
                      {marcaActual(o)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        {props.rows.length === 0 && props.empty}
      </div>

      <div className="statusbar" aria-live="polite">
        {resumen.cells > 1 ? (
          <span className="statusbar__sel">
            <span>
              Selección: <strong>{resumen.rowsSel === 1 ? `${resumen.cells} celdas` : `${resumen.rowsSel} filas`}</strong>
            </span>
            {resumen.suma && (
              <span>
                Suma: <strong>{resumen.suma}</strong>
              </span>
            )}
          </span>
        ) : (
          statusLabel
        )}
        <span className="statusbar__spacer" />
        {props.footer}
      </div>

      {menu && <Menu x={menu.x} y={menu.y} items={menuItems(menu.r)} onClose={() => setMenu(null)} label="Acciones de la fila" />}
    </div>
  )

  function marcaActual(o: string) {
    if (!edit) return null
    const row = rowAt(edit.r)
    return row && columns[edit.c].get(row) === o ? <Check size={15} aria-hidden /> : null
  }
}

export const useStableCallback = <T extends (...args: never[]) => unknown>(fn: T) => {
  const ref = useRef(fn)
  ref.current = fn
  return useCallback((...args: Parameters<T>) => ref.current(...args), []) as T
}
