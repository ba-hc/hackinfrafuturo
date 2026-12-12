import { CalendarDays, ChevronLeft, ChevronRight, Plus, Upload, ArrowLeft } from 'lucide-react'
import { addDays } from '@/data/format'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import { useNav } from '@/app/nav'
import { DecisionIsland, decisionesPendientes } from '@/components/island/DecisionIsland'
import { PabellonesStrip } from '@/components/pabellones/PabellonesStrip'
import { EloisaStage } from '@/components/stage/EloisaStage'
import { Confirm, Dialog, useToast } from '@/components/ui'
import { agregarFilasConRespuesta } from '@/data/actions'
import { enfocarCupoBackend, useBackendStatus } from '@/data/backendBridge'
import { ESPECIALIDADES, PABELLONES, fechaCorta, fechaLarga, parseDuracion, parseFecha, parseHora, parseTelefono } from '@/data/format'
import { AYUNO, nuevaFila } from '@/data/seed'
import { cancelarDemoConRespuesta, iniciarRondaConRespuesta, llamarConRespuesta } from '@/data/sim'
import { getState, useStore } from '@/data/store'
import type { Estado, Fila, Intento } from '@/data/types'
import { validarFila, type Problema } from '@/data/validation'
import { ImportDialog } from './ImportDialog'

/** Tiempo que el escenario deja leer el resultado de una llamada antes de pasar a otra. */
const PAUSA_RESULTADO = 4000
/**
 * Una llamada que empieza hasta este tiempo después de un clic o una tecla la pidió la persona.
 * Las pedidas arrancan en el mismo clic o con setTimeout(0); la ronda escalona cada 900 ms.
 */
const VENTANA_USUARIO = 300
/** Tiempo que se respeta una tarjeta elegida a mano antes de que una llamada automática la reemplace. */
const RESPETO_ELECCION = 6000

const EN_LINEA = (i: Intento) => i.estado === 'marcando' || i.estado === 'en_curso'

const ORDEN_PABELLON = new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' })
const horaOrden = (f: Fila) => (/^\d{2}:\d{2}$/.test(f.hora) ? f.hora : '99:99')
/** Mismo orden que la tira de pabellones: hora y luego pabellón. */
const cronologico = (a: Fila, b: Fila) => horaOrden(a).localeCompare(horaOrden(b)) || ORDEN_PABELLON.compare(a.pabellon, b.pabellon)

/** La llamada en vivo más reciente de la fila o, si no hay, el último intento que dejó resultado. */
function intentoDe(intentos: Intento[], filaId: string): Intento | null {
  let ultimo: Intento | null = null
  for (let k = intentos.length - 1; k >= 0; k--) {
    const i = intentos[k]
    if (i.filaId !== filaId) continue
    if (EN_LINEA(i)) return i
    if (!ultimo && (i.estado === 'completado' || i.estado === 'incierto')) ultimo = i
  }
  return ultimo
}

function hayLlamadaEn(s: Estado, filaId: string, ignorar?: ReadonlySet<string>): boolean {
  return s.intentos.some((i) => i.filaId === filaId && EN_LINEA(i) && !ignorar?.has(i.id))
}

/** Una alerta abierta o un reemplazo sin cerrar: coordinación tiene algo que decidir en esta fila. */
function esperaDecision(s: Estado, filaId: string): boolean {
  return (
    s.alertas.some((a) => a.filaId === filaId && a.estado === 'abierta') ||
    s.reemplazos.some((r) => r.filaId === filaId && r.estado !== 'ratificado' && r.estado !== 'cerrado_original')
  )
}

/**
 * El escenario no se cambia solo mientras muestra una llamada en vivo, un
 * resultado recién llegado o algo que espera una decisión de coordinación.
 */
function escenarioOcupado(s: Estado, filaId: string | null, ignorar: ReadonlySet<string>): boolean {
  if (!filaId) return false
  if (hayLlamadaEn(s, filaId, ignorar) || esperaDecision(s, filaId)) return true
  const fin = s.intentos.reduce((max, i) => (i.filaId === filaId && i.fin ? Math.max(max, Date.parse(i.fin)) : max), 0)
  return Date.now() - fin < PAUSA_RESULTADO
}

export function AutopilotView({ onAbrirDemo }: { onAbrirDemo?: () => void }) {
  const { fecha, setFecha, filaActiva, seleccionarFila, foco } = useNav()
  const filas = useStore((s) => s.filas)
  const intentos = useStore((s) => s.intentos)
  const eventos = useStore((s) => s.eventos)
  const conDecision = useStore((s) => decisionesPendientes(s).length > 0)
  const toast = useToast()
  const [dialogo, setDialogo] = useState<'nueva' | 'importar' | null>(null)
  const [detalle, setDetalle] = useState(Boolean(foco.fila))
  useEffect(() => {
    if (foco.fila) setDetalle(true)
  }, [foco])
  const [confirmarReset, setConfirmarReset] = useState(false)
  const [cancelandoDemo, setCancelandoDemo] = useState(false)

  const filasDia = useMemo(() => filas.filter((f) => f.fecha === fecha).sort(cronologico), [filas, fecha])
  // Si la fila activa es de otro día (o no hay), el escenario muestra la primera del día visible.
  const filaEnFoco = filasDia.find((f) => f.id === filaActiva) ?? filasDia[0] ?? null
  const focoId = filaEnFoco?.id ?? null
  const intento = useMemo(() => (focoId ? intentoDe(intentos, focoId) : null), [intentos, focoId])
  const pendientesCount = filasDia.filter((f) => f.estadoContacto === 'pendiente' && f.estadoCirugia === 'programada').length

  // Con backend, el cupo en escena se refresca en cada ciclo (detalle, elegibilidad y ofertas).
  useEffect(() => {
    enfocarCupoBackend(focoId)
  }, [focoId])

  /** Lleva una cirugía al escenario; si es de otro día, cambia también la fecha visible. */
  const enfocar = useCallback(
    (filaId: string) => {
      const f = getState().filas.find((x) => x.id === filaId)
      if (!f) return
      if (f.fecha && f.fecha !== fecha) setFecha(f.fecha)
      seleccionarFila(filaId)
    },
    [fecha, setFecha, seleccionarFila],
  )

  /** Elección manual (tarjeta de la tira o texto de la isla): el auto-foco la respeta un rato. */
  const eleccion = useRef<{ filaId: string; at: number } | null>(null)
  const elegir = useCallback(
    (filaId: string) => {
      setDetalle(true)
      eleccion.current = { filaId, at: Date.now() }
      enfocar(filaId)
    },
    [enfocar],
  )

  // Valores vigentes para los temporizadores y efectos que no deben reiniciarse con cada render.
  const enfocarRef = useRef(enfocar)
  const focoRef = useRef(focoId)
  const fechaRef = useRef(fecha)
  useEffect(() => {
    enfocarRef.current = enfocar
    focoRef.current = focoId
    fechaRef.current = fecha
  }, [enfocar, focoId, fecha])

  // Última interacción de la persona, para distinguir una llamada pedida de una automática.
  const ultimaInteraccion = useRef(0)
  useEffect(() => {
    const marcar = () => {
      ultimaInteraccion.current = Date.now()
    }
    const tipos = ['click', 'keydown', 'pointerup'] as const
    tipos.forEach((t) => window.addEventListener(t, marcar, true))
    return () => tipos.forEach((t) => window.removeEventListener(t, marcar, true))
  }, [])

  // ---------- Auto-foco: el escenario sigue la llamada en vivo ----------

  // 1. Empieza una llamada nueva (jurado, ronda, Llamar ahora, Aprobar y citar, reintento).
  //    Si la pidió la persona, pasa al escenario de inmediato, aunque sea de otro día.
  //    Si es automática, entra solo cuando el escenario está libre, es del día visible
  //    y la persona no acaba de elegir a mano la tarjeta que está mirando.
  const vistos = useRef<Set<string> | null>(null)
  useEffect(() => {
    const vivos = intentos.filter(EN_LINEA)
    const previos = vistos.current
    vistos.current = new Set(vivos.map((i) => i.id))
    // Al montar no se salta: se respeta la fila con la que se llegó al tablero.
    if (!previos) return
    const nuevos = vivos.filter((i) => i.filaId && !previos.has(i.id))
    if (!nuevos.length) return

    const s = getState()
    const ahora = Date.now()
    const el = eleccion.current
    // Un clic que solo eligió una tarjeta no pidió una llamada en otra fila.
    const soloEligio = !!el && ahora - el.at < VENTANA_USUARIO && !nuevos.some((i) => i.filaId === el.filaId)
    const pedida = ahora - ultimaInteraccion.current < VENTANA_USUARIO && !soloEligio
    const candidatas = pedida ? nuevos : nuevos.filter((i) => s.filas.find((f) => f.id === i.filaId)?.fecha === fechaRef.current)
    const objetivo = candidatas[candidatas.length - 1]
    if (!objetivo?.filaId) return
    if (!pedida) {
      const respetada = !!el && ahora - el.at < RESPETO_ELECCION && el.filaId === focoRef.current
      if (respetada || escenarioOcupado(s, focoRef.current, new Set(nuevos.map((i) => i.id)))) return
    }
    if (pedida) setDetalle(true)
    enfocarRef.current(objetivo.filaId)
  }, [intentos])

  // 2. Termina la llamada que está en escena. Tras dejar leer el resultado, si nadie
  //    tocó nada y no queda una decisión pendiente, pasa a la llamada en vivo más
  //    antigua del día visible (en una ronda, la siguiente en orden de hora).
  const vivoEnFoco = !!intento && EN_LINEA(intento)
  const anterior = useRef({ id: focoId, vivo: vivoEnFoco })
  useEffect(() => {
    const prev = anterior.current
    anterior.current = { id: focoId, vivo: vivoEnFoco }
    if (!focoId || prev.id !== focoId || !prev.vivo || vivoEnFoco) return
    const termino = Date.now()
    const t = setTimeout(() => {
      if (focoRef.current !== focoId || ultimaInteraccion.current > termino) return
      const s = getState()
      if (hayLlamadaEn(s, focoId) || esperaDecision(s, focoId)) return
      const delDia = new Set(s.filas.filter((f) => f.fecha === fechaRef.current).map((f) => f.id))
      const siguiente = s.intentos
        .filter((i) => EN_LINEA(i) && i.filaId && delDia.has(i.filaId))
        .sort((a, b) => (a.inicio ?? a.previsto).localeCompare(b.inicio ?? b.previsto))[0]
      if (siguiente?.filaId) enfocarRef.current(siguiente.filaId)
    }, PAUSA_RESULTADO)
    return () => clearTimeout(t)
  }, [focoId, vivoEnFoco])

  // ---------- Acciones del escenario ----------

  // En modo backend se espera la respuesta real (202 o error 409/422) antes de avisar.
  const onLlamarFila = useCallback(
    async (id: string) => {
      const r = await llamarConRespuesta(id)
      if (!r.ok) toast(r.mensaje, { tone: 'bad' })
    },
    [toast],
  )

  const onIniciarRonda = useCallback(async () => {
    const r = await iniciarRondaConRespuesta(fecha)
    toast(r.mensaje, { tone: r.ok ? 'ok' : 'bad' })
  }, [fecha, toast])

  const onCancelarDemo = useCallback(
    async (slotId?: string | null) => {
      if (cancelandoDemo) return
      setCancelandoDemo(true)
      try {
        const r = await cancelarDemoConRespuesta(slotId)
        toast(r.mensaje, { tone: r.ok ? 'ok' : 'bad' })
      } finally {
        setConfirmarReset(false)
        setCancelandoDemo(false)
      }
    },
    [cancelandoDemo, toast],
  )

  const cerrarDialogo = useCallback(() => setDialogo(null), [])

  return (
    <div className="desk" data-decision={conDecision} data-detail={detalle}>
      <header className="desk-head">
        <h1>Agenda de pabellones</h1>
        <div className="datenav" role="group" aria-label="Elegir fecha">
          <button onClick={() => setFecha(addDays(fecha, -1))} aria-label="Día anterior">
            <ChevronLeft size={17} aria-hidden />
          </button>
          <label className="datenav__label">
            <CalendarDays size={16} aria-hidden />
            <span>{fechaLarga(fecha)}</span>
            <input type="date" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} aria-label="Ir a una fecha" />
          </label>
          <button onClick={() => setFecha(addDays(fecha, 1))} aria-label="Día siguiente">
            <ChevronRight size={17} aria-hidden />
          </button>
        </div>
        <div className="desk-tools">
          <button className="btn" onClick={() => setDialogo('importar')}>
            <Upload size={16} aria-hidden />
            Importar CSV
          </button>
          <button className="btn btn--primary" onClick={() => setDialogo('nueva')}>
            <Plus size={18} aria-hidden />
            Nueva cirugía
          </button>
        </div>
      </header>
      <div className="desk-body">
        <PabellonesStrip key={fecha} fecha={fecha} filaActiva={focoId} onSelectFila={elegir} />
        <div className="call-column">
          <button
            className="back-agenda"
            onClick={() => {
              setDetalle(false)
              requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.slot-main[aria-current="true"]')?.focus())
            }}
          >
            <ArrowLeft size={18} aria-hidden /> Volver a la agenda
          </button>
          <EloisaStage
            filaEnFoco={filaEnFoco}
            intento={intento}
            eventos={eventos}
            onLlamarFila={onLlamarFila}
            onIniciarRonda={onIniciarRonda}
            onAbrirDemo={onAbrirDemo}
            onCancelarDemo={() => setConfirmarReset(true)}
            cancelandoDemo={cancelandoDemo}
            pendientesCount={pendientesCount}
          />
        </div>
      </div>
      {confirmarReset && (
        <Confirm
          title="¿Cancelar la demo y reiniciar los datos?"
          confirm={cancelandoDemo ? 'Reiniciando…' : 'Cancelar demo'}
          danger
          onClose={() => setConfirmarReset(false)}
          onConfirm={() => void onCancelarDemo(focoId)}
        >
          Se detendrán las llamadas de la demo y se perderán los cambios de esta sesión.
        </Confirm>
      )}
      <DecisionIsland onFocusFila={elegir} />

      {dialogo === 'nueva' && <NuevaCirugiaDialog fecha={fecha} onClose={cerrarDialogo} onCreada={elegir} />}
      {dialogo === 'importar' && (
        <ImportDialog
          tipo="tabla"
          onClose={cerrarDialogo}
          onImported={(fechas) => {
            if (fechas.length && !fechas.includes(fecha)) setFecha(fechas[0])
          }}
        />
      )}
    </div>
  )
}

// ---------- Nueva cirugía rápida ----------

interface Borrador {
  hora: string
  pabellon: string
  especialidad: string
  duracion: string
  paciente: string
  nacimiento: string
  comuna: string
  telefono: string
  indicaciones: string
}

type Campo = keyof Borrador
type Problemas = Partial<Record<Campo, Problema>>

const BORRADOR: Borrador = {
  hora: '',
  pabellon: PABELLONES[0],
  especialidad: ESPECIALIDADES[0],
  duracion: '60',
  paciente: '',
  nacimiento: '',
  comuna: '',
  telefono: '',
  indicaciones: AYUNO,
}

const ORDEN_CAMPOS: Campo[] = ['hora', 'duracion', 'pabellon', 'especialidad', 'paciente', 'nacimiento', 'comuna', 'telefono', 'indicaciones']

const esError = (p: Problema | undefined) => p?.nivel === 'error'

function NuevaCirugiaDialog({ fecha, onClose, onCreada }: { fecha: string; onClose: () => void; onCreada: (filaId: string) => void }) {
  const toast = useToast()
  const uid = useId()
  const formId = `${uid}-form`
  const idDe = (c: Campo) => `${uid}-${c}`
  const [b, setB] = useState<Borrador>(BORRADOR)
  const [problemas, setProblemas] = useState<Problemas>({})
  const [guardando, setGuardando] = useState(false)
  const conBackend = useBackendStatus().estado === 'conectado'

  const cambiar = (c: Campo) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const valor = e.target.value
    setB((prev) => ({ ...prev, [c]: valor }))
    // Al corregir un campo se retira su mensaje; el resto espera al próximo intento.
    if (problemas[c]) setProblemas((prev) => ({ ...prev, [c]: undefined }))
  }

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    if (guardando) return
    const p: Problemas = {}
    const hora = parseHora(b.hora)
    const duracion = parseDuracion(b.duracion)
    const nacimiento = b.nacimiento.trim() ? parseFecha(b.nacimiento) : ''
    const telefono = parseTelefono(b.telefono)
    if (b.hora.trim() && !hora) p.hora = { nivel: 'error', mensaje: 'Escribe la hora como 08:30.' }
    if (b.duracion.trim() && duracion == null) p.duracion = { nivel: 'error', mensaje: 'Escribe los minutos, por ejemplo 90.' }
    if (nacimiento === null) p.nacimiento = { nivel: 'error', mensaje: 'Escribe la fecha como día-mes-año, por ejemplo 14-03-1968.' }

    const datos: Partial<Fila> = {
      fecha,
      hora: hora ?? '',
      pabellon: b.pabellon,
      especialidad: b.especialidad,
      duracion,
      paciente: b.paciente.trim().replace(/\s+/g, ' '),
      nacimiento: nacimiento ? fechaCorta(nacimiento) : '',
      comuna: b.comuna.trim(),
      telefono: telefono ?? b.telefono.trim(),
      indicaciones: b.indicaciones.trim(),
    }
    // La misma validación que la grilla y la importación CSV.
    const v = validarFila(nuevaFila(datos), getState().filas)
    for (const c of ORDEN_CAMPOS) if (!p[c] && v[c]) p[c] = v[c]
    setProblemas(p)

    const primero = ORDEN_CAMPOS.find((c) => esError(p[c]))
    if (primero) {
      document.getElementById(idDe(primero))?.focus()
      return
    }

    // Con backend se espera el cupo creado (y su id real); si el backend lo rechaza, el diálogo sigue abierto.
    setGuardando(true)
    try {
      const r = await agregarFilasConRespuesta([datos])
      if (!r.ok) {
        toast(r.mensaje, { tone: 'bad', ms: 6500 })
        return
      }
      const [id] = r.ids
      const aviso = ORDEN_CAMPOS.map((c) => p[c]).find((x) => x?.nivel === 'aviso')
      toast(`Cirugía de ${datos.paciente} agregada a las ${datos.hora} en ${datos.pabellon}.${aviso ? ` ${aviso.mensaje}` : ''}`, {
        tone: 'ok',
        ms: aviso ? 6000 : undefined,
      })
      onClose()
      if (id) onCreada(id)
    } finally {
      setGuardando(false)
    }
  }

  const campo = (
    c: Campo,
    label: string,
    control: (aria: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode,
    opts: { ancho?: boolean; ayuda?: string } = {},
  ) => {
    const pr = problemas[c]
    const msgId = `${idDe(c)}-msg`
    return (
      <div className={`field${opts.ancho ? ' col-span-full' : ''}`}>
        <label className="field__label" htmlFor={idDe(c)}>
          {label}
        </label>
        {control({ id: idDe(c), 'aria-invalid': esError(pr) || undefined, 'aria-describedby': pr || opts.ayuda ? msgId : undefined })}
        {pr ? (
          <span id={msgId} className={`text-[13px] leading-snug ${pr.nivel === 'error' ? 'text-[#B42345]' : 'text-[#7A5506]'}`}>
            {pr.mensaje}
          </span>
        ) : (
          opts.ayuda && (
            <span id={msgId} className="text-[13px] leading-snug text-[#5E544C]">
              {opts.ayuda}
            </span>
          )
        )}
      </div>
    )
  }

  return (
    <Dialog
      title="Nueva cirugía"
      sub={`Se agrega a la tabla del ${fechaLarga(fecha).toLowerCase()}.`}
      onClose={onClose}
      width={560}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form={formId} className="btn btn--primary" disabled={guardando} aria-busy={guardando || undefined}>
            {guardando ? 'Guardando…' : 'Agregar cirugía'}
          </button>
        </>
      }
    >
      <form id={formId} className="form-grid" onSubmit={enviar} noValidate>
        {campo('hora', 'Hora', (a) => (
          <input
            {...a}
            className="input tnum"
            inputMode="numeric"
            autoComplete="off"
            placeholder="08:30"
            value={b.hora}
            onChange={cambiar('hora')}
            data-autofocus
          />
        ))}
        {campo('duracion', 'Duración (min)', (a) => (
          <input
            {...a}
            className="input tnum"
            inputMode="numeric"
            autoComplete="off"
            placeholder="90"
            value={b.duracion}
            onChange={cambiar('duracion')}
          />
        ))}
        {campo('pabellon', 'Pabellón', (a) => (
          <select {...a} className="select" value={b.pabellon} onChange={cambiar('pabellon')}>
            {PABELLONES.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        ))}
        {campo('especialidad', 'Especialidad', (a) => (
          <select {...a} className="select" value={b.especialidad} onChange={cambiar('especialidad')}>
            {ESPECIALIDADES.map((e) => (
              <option key={e}>{e}</option>
            ))}
          </select>
        ))}
        {campo(
          'paciente',
          'Paciente',
          (a) => (
            <input {...a} className="input" autoComplete="off" placeholder="Nombre y apellidos" value={b.paciente} onChange={cambiar('paciente')} />
          ),
          { ancho: true },
        )}
        {campo('nacimiento', 'Nacimiento', (a) => (
          <input
            {...a}
            className="input tnum"
            inputMode="numeric"
            autoComplete="off"
            placeholder="dd-mm-aaaa"
            value={b.nacimiento}
            onChange={cambiar('nacimiento')}
          />
        ))}
        {/* El backend no guarda comuna; el nacimiento solo se usa para registrar al paciente. */}
        {!conBackend &&
          campo('comuna', 'Comuna', (a) => <input {...a} className="input" autoComplete="off" value={b.comuna} onChange={cambiar('comuna')} />)}
        {campo(
          'telefono',
          'Teléfono móvil',
          (a) => (
            <input
              {...a}
              className="input tnum"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              placeholder="+56 9 1234 5678"
              value={b.telefono}
              onChange={cambiar('telefono')}
            />
          ),
          {
            ancho: true,
            ayuda: conBackend
              ? 'Móvil chileno (+56 9 XXXX XXXX). Con el backend conectado la llamada es real. Nacimiento ficticio, obligatorio para registrar al paciente.'
              : 'Móvil chileno (+56 9 XXXX XXXX); en la simulación usa números de prueba. Nacimiento y comuna son ficticios y opcionales.',
          },
        )}
        {campo(
          'indicaciones',
          'Indicaciones del guion',
          (a) => (
            <textarea {...a} className="textarea" rows={2} value={b.indicaciones} onChange={cambiar('indicaciones')} />
          ),
          { ancho: true },
        )}
      </form>
    </Dialog>
  )
}
