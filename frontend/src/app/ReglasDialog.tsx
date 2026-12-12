import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeftRight, Gauge, RotateCcw, Scissors } from 'lucide-react'
import { Confirm, Dialog, useToast } from '../components/ui'
import { actualizarConfig } from '../data/actions'
import { bloqueDesdePabellon, normalizarTelefonoE164 } from '../data/apiMapper'
import { apiGuardarVelocidadVoz, apiObtenerVelocidadVoz, type LabCandidato, type LabCupo } from '../data/backendBridge'
import {
  actualizarVisualDemo,
  guardarDemoConfig,
  intercambiarParticipantesDemo,
  restablecerDemoConfig,
  useDemoConfig,
  type DemoVisualConfig,
  type IntensidadOrbe,
  type TemaOrbe,
} from '../data/demoConfig'
import { PABELLONES } from '../data/format'
import { useStore, resetDemo } from '../data/store'
import { ESPECIALIDADES_LAB, errorCandidato, errorCupo, primerNombre, telefonoVisible } from '../data/testCases'
import { useNav } from './nav'

const INTERVALOS = [
  { v: 0.5, label: '30 segundos (demo)' },
  { v: 1, label: '1 minuto' },
  { v: 2, label: '2 minutos' },
  { v: 5, label: '5 minutos' },
  { v: 15, label: '15 minutos' },
  { v: 60, label: '1 hora' },
]

const PLAZOS = [
  { v: 1, label: '1 minuto (demo)' },
  { v: 2, label: '2 minutos' },
  { v: 5, label: '5 minutos' },
  { v: 30, label: '30 minutos' },
  { v: 120, label: '2 horas' },
]

const TEMAS_ORBE: { v: TemaOrbe; label: string }[] = [
  { v: 'amanecer', label: 'Amanecer' },
  { v: 'durazno', label: 'Durazno suave' },
  { v: 'arcilla', label: 'Arcilla profunda' },
]

const INTENSIDADES_ORBE: { v: IntensidadOrbe; label: string }[] = [
  { v: 'calma', label: 'Calma' },
  { v: 'normal', label: 'Normal' },
  { v: 'alta', label: 'Alta' },
]

const PRESETS_VELOCIDAD: { v: number; label: string }[] = [
  { v: 0.88, label: '0.88× Pausada' },
  { v: 1.0, label: '1.00× Normal' },
  { v: 1.08, label: '1.08× Fluida' },
  { v: 1.18, label: '1.18× Rápida' },
]

function etiquetaVelocidad(v: number): string {
  if (v <= 0.92) return 'Pausada'
  if (v <= 1.04) return 'Normal'
  if (v <= 1.12) return 'Fluida'
  return 'Rápida'
}

type Pestana = 'demo' | 'reglas'

export function ReglasDialog() {
  const { setReglas } = useNav()
  const config = useStore((s) => s.config)
  const demo = useDemoConfig()
  const toast = useToast()

  const [pestana, setPestana] = useState<Pestana>('demo')
  const [reset, setReset] = useState(false)

  const [cupo, setCupo] = useState<LabCupo>(demo.cupo)
  const [telInicial, setTelInicial] = useState(() => telefonoVisible(demo.cupo.paciente.telefonoE164))
  const [cand, setCand] = useState<LabCandidato>(demo.candidato)
  const [telReemplazo, setTelReemplazo] = useState(() => telefonoVisible(demo.candidato.persona.telefonoE164))
  const [visual, setVisual] = useState<DemoVisualConfig>(demo.visual)
  const [errorDemo, setErrorDemo] = useState<string | null>(null)

  const [velocidadVoz, setVelocidadVoz] = useState(1.08)
  const [velocidadInicial, setVelocidadInicial] = useState<number | null>(null)
  const [rangoVoz, setRangoVoz] = useState({ min: 0.7, max: 1.2 })
  const [vozDisponible, setVozDisponible] = useState(false)
  const [cargandoVoz, setCargandoVoz] = useState(true)
  const [guardandoVoz, setGuardandoVoz] = useState(false)
  const [notaVoz, setNotaVoz] = useState<string | null>(null)

  useEffect(() => {
    let cancelado = false
    void (async () => {
      const r = await apiObtenerVelocidadVoz()
      if (cancelado) return
      setVelocidadVoz(r.speed)
      setVelocidadInicial(r.available ? r.speed : null)
      setRangoVoz({ min: r.min, max: r.max })
      setVozDisponible(r.available)
      setNotaVoz(r.mensaje)
      setCargandoVoz(false)
    })()
    return () => {
      cancelado = true
    }
  }, [])

  const close = () => setReglas(false)

  const cambiarCupo = (patch: Partial<LabCupo>) => {
    setCupo((prev) => ({ ...prev, ...patch }))
    if (errorDemo) setErrorDemo(null)
  }

  const cambiarPaciente = (patch: Partial<LabCupo['paciente']>) => {
    setCupo((prev) => ({ ...prev, paciente: { ...prev.paciente, ...patch } }))
    if (errorDemo) setErrorDemo(null)
  }

  const cambiarReemplazo = (patch: Partial<LabCandidato['persona']>) => {
    setCand((prev) => ({ ...prev, persona: { ...prev.persona, ...patch } }))
    if (errorDemo) setErrorDemo(null)
  }

  const cambiarVisual = (patch: Partial<DemoVisualConfig>) => {
    setVisual((prev) => ({ ...prev, ...patch }))
    actualizarVisualDemo(patch)
  }

  const guardarDemo = async (e?: FormEvent) => {
    e?.preventDefault()
    if (guardandoVoz) return
    const e164Inicial = normalizarTelefonoE164(telInicial)
    if (!e164Inicial) {
      setErrorDemo('El teléfono del paciente inicial debe ser un móvil chileno (+56 9 XXXX XXXX).')
      return
    }
    const e164Reemplazo = normalizarTelefonoE164(telReemplazo)
    if (!e164Reemplazo) {
      setErrorDemo('El teléfono del reemplazo debe ser un móvil chileno (+56 9 XXXX XXXX).')
      return
    }

    const cupoLimpio: LabCupo = {
      ...cupo,
      procedimiento: cupo.procedimiento.trim(),
      indicaciones: cupo.indicaciones.trim(),
      paciente: {
        ...cupo.paciente,
        nombre: cupo.paciente.nombre.trim(),
        telefonoE164: e164Inicial,
        codigo: cupo.paciente.codigo.trim().toUpperCase(),
      },
    }
    const candLimpio: LabCandidato = {
      ...cand,
      vigenciaDias: Math.max(1, Math.min(365, Math.round(cand.vigenciaDias) || 30)),
      especialidad: cupoLimpio.especialidad,
      bloques: [cupoLimpio.bloque],
      duracion: cupoLimpio.duracion,
      prioridad: 1,
      persona: {
        ...cand.persona,
        nombre: cand.persona.nombre.trim(),
        telefonoE164: e164Reemplazo,
        codigo: cand.persona.codigo.trim().toUpperCase(),
      },
    }

    const errCupo = errorCupo(cupoLimpio)
    if (errCupo) {
      setErrorDemo(errCupo)
      return
    }
    const errCand = errorCandidato(candLimpio)
    if (errCand) {
      setErrorDemo(errCand)
      return
    }

    guardarDemoConfig({ cupo: cupoLimpio, candidato: candLimpio, visual })

    if (vozDisponible && velocidadInicial !== null && Math.abs(velocidadVoz - velocidadInicial) >= 0.005) {
      setGuardandoVoz(true)
      try {
        const res = await apiGuardarVelocidadVoz(velocidadVoz)
        if (!res.ok) {
          setErrorDemo(res.mensaje)
          return
        }
        setVelocidadInicial(res.speed)
        setVelocidadVoz(res.speed)
        toast('Configuración y velocidad de voz actualizadas.', { tone: 'ok' })
      } finally {
        setGuardandoVoz(false)
      }
      close()
      return
    }

    toast('Configuración de la demo guardada.', { tone: 'ok' })
    close()
  }

  const intercambiarOrden = () => {
    const tel1 = normalizarTelefonoE164(telInicial) ?? cupo.paciente.telefonoE164
    const tel2 = normalizarTelefonoE164(telReemplazo) ?? cand.persona.telefonoE164
    const p1 = { ...cupo.paciente, telefonoE164: tel1 }
    const p2 = { ...cand.persona, telefonoE164: tel2 }
    const nextCupo = { ...cupo, paciente: p2 }
    const nextCand = { ...cand, persona: p1 }
    setCupo(nextCupo)
    setCand(nextCand)
    setTelInicial(telefonoVisible(p2.telefonoE164))
    setTelReemplazo(telefonoVisible(p1.telefonoE164))
    intercambiarParticipantesDemo()
    setErrorDemo(null)
    toast(`Orden invertido: ${primerNombre(p2.nombre)} → ${primerNombre(p1.nombre)}.`, { tone: 'info' })
  }

  const restablecerDemo = () => {
    const def = restablecerDemoConfig()
    setCupo(def.cupo)
    setTelInicial(telefonoVisible(def.cupo.paciente.telefonoE164))
    setCand(def.candidato)
    setTelReemplazo(telefonoVisible(def.candidato.persona.telefonoE164))
    setVisual(def.visual)
    setErrorDemo(null)
    toast('Valores por defecto de la demo restablecidos.', { tone: 'ok' })
  }

  return (
    <Dialog
      title="Configuración"
      sub={pestana === 'demo' ? 'Edita el escenario en vivo, la visualización del orbe 3D o las reglas de llamadas.' : 'Se aplican desde el próximo intento.'}
      onClose={close}
      width={680}
      foot={
        pestana === 'demo' ? (
          <>
            <button type="button" className="btn" onClick={restablecerDemo}>
              <RotateCcw size={15} aria-hidden />
              Restablecer valores
            </button>
            <button type="submit" form="demo-config-form" disabled={guardandoVoz} className="btn btn--primary">
              {guardandoVoz ? 'Guardando…' : 'Guardar cambios'}
            </button>
          </>
        ) : (
          <button type="button" className="btn btn--primary" onClick={close}>
            Listo
          </button>
        )
      }
    >
      <div className="seg self-start" role="tablist" aria-label="Secciones de configuración">
        <button type="button" role="tab" aria-selected={pestana === 'demo'} aria-pressed={pestana === 'demo'} onClick={() => setPestana('demo')}>
          Datos de la demo
        </button>
        <button type="button" role="tab" aria-selected={pestana === 'reglas'} aria-pressed={pestana === 'reglas'} onClick={() => setPestana('reglas')}>
          Reglas de llamadas
        </button>
      </div>

      {pestana === 'demo' ? (
        <form id="demo-config-form" onSubmit={guardarDemo} noValidate className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn--sm" onClick={intercambiarOrden}>
              <ArrowLeftRight size={14} aria-hidden />
              Intercambiar orden ({primerNombre(cand.persona.nombre)} → {primerNombre(cupo.paciente.nombre)})
            </button>
            <button type="button" className="btn btn--sm btn--quiet" onClick={restablecerDemo}>
              <RotateCcw size={14} aria-hidden />
              Restablecer (Benjamín → Jorge)
            </button>
          </div>

          {errorDemo && (
            <p role="alert" className="m-0 rounded-[8px] bg-[#FCF0F3] px-3 py-2 text-[13px] leading-snug text-[#B42345]">
              {errorDemo}
            </p>
          )}

          <section className="flex flex-col gap-3 rounded-[10px] border border-[#ECE5DD] bg-[#F7F6F4] p-3.5" aria-labelledby="demo-p1">
            <h3 id="demo-p1" className="m-0 text-[13px] font-semibold tracking-[0.02em] text-[#B0502C] uppercase">
              1 · Paciente inicial y cupo en riesgo
            </h3>
            <div className="form-grid">
              <label className="field">
                <span className="field__label">Nombre completo</span>
                <input className="input" value={cupo.paciente.nombre} onChange={(e) => cambiarPaciente({ nombre: e.target.value })} autoComplete="off" />
              </label>
              <label className="field">
                <span className="field__label">Teléfono móvil</span>
                <input
                  className="input tabular-nums"
                  type="tel"
                  value={telInicial}
                  onChange={(e) => {
                    setTelInicial(e.target.value)
                    if (errorDemo) setErrorDemo(null)
                  }}
                  onBlur={() => {
                    const e164 = normalizarTelefonoE164(telInicial)
                    if (e164) setTelInicial(telefonoVisible(e164))
                  }}
                  placeholder="+56 9 3733 0143"
                />
              </label>
              <label className="field">
                <span className="field__label">Fecha de cirugía</span>
                <input className="input tabular-nums" type="date" value={cupo.fecha} onChange={(e) => cambiarCupo({ fecha: e.target.value })} />
              </label>
              <label className="field">
                <span className="field__label">Hora</span>
                <input className="input tabular-nums" type="time" value={cupo.hora} onChange={(e) => cambiarCupo({ hora: e.target.value })} />
              </label>
              <label className="field">
                <span className="field__label">Pabellón</span>
                <select
                  className="select"
                  value={cupo.pabellon}
                  onChange={(e) => cambiarCupo({ pabellon: e.target.value, bloque: bloqueDesdePabellon(e.target.value, cupo.bloque) })}
                >
                  {PABELLONES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <span className="field__hint">Bloque asignado: {cupo.bloque}</span>
              </label>
              <label className="field">
                <span className="field__label">Especialidad</span>
                <select className="select" value={cupo.especialidad} onChange={(e) => cambiarCupo({ especialidad: e.target.value })}>
                  {ESPECIALIDADES_LAB.map((es) => (
                    <option key={es.codigo} value={es.codigo}>
                      {es.etiqueta}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field__label">Duración (minutos)</span>
                <input
                  className="input tabular-nums"
                  type="number"
                  min={15}
                  max={480}
                  step={5}
                  value={cupo.duracion}
                  onChange={(e) => cambiarCupo({ duracion: Number(e.target.value) || 0 })}
                />
              </label>
              <label className="field">
                <span className="field__label">Procedimiento</span>
                <input className="input" value={cupo.procedimiento} onChange={(e) => cambiarCupo({ procedimiento: e.target.value })} />
              </label>
            </div>
            <label className="field">
              <span className="field__label">Indicaciones preoperatorias</span>
              <textarea className="textarea" rows={2} value={cupo.indicaciones} onChange={(e) => cambiarCupo({ indicaciones: e.target.value })} />
            </label>
          </section>

          <section className="flex flex-col gap-3 rounded-[10px] border border-[#ECE5DD] bg-[#F7F6F4] p-3.5" aria-labelledby="demo-p2">
            <div>
              <h3 id="demo-p2" className="m-0 text-[13px] font-semibold tracking-[0.02em] text-[#B0502C] uppercase">
                2 · Reemplazo preparado (100% compatible)
              </h3>
              <p className="m-0 mt-0.5 text-[12px] text-[#6B6158]">
                Se mantiene compatible automáticamente con {cupo.pabellon} ({cupo.bloque}), {cupo.duracion} min y prioridad 1.
              </p>
            </div>
            <div className="form-grid">
              <label className="field">
                <span className="field__label">Nombre completo</span>
                <input className="input" value={cand.persona.nombre} onChange={(e) => cambiarReemplazo({ nombre: e.target.value })} autoComplete="off" />
              </label>
              <label className="field">
                <span className="field__label">Teléfono móvil</span>
                <input
                  className="input tabular-nums"
                  type="tel"
                  value={telReemplazo}
                  onChange={(e) => {
                    setTelReemplazo(e.target.value)
                    if (errorDemo) setErrorDemo(null)
                  }}
                  onBlur={() => {
                    const e164 = normalizarTelefonoE164(telReemplazo)
                    if (e164) setTelReemplazo(telefonoVisible(e164))
                  }}
                  placeholder="+56 9 2647 4022"
                />
              </label>
              <label className="field">
                <span className="field__label">Vigencia de preparación (días)</span>
                <input
                  className="input tabular-nums"
                  type="number"
                  min={1}
                  max={365}
                  value={cand.vigenciaDias}
                  onChange={(e) => setCand((prev) => ({ ...prev, vigenciaDias: Number(e.target.value) || 30 }))}
                />
              </label>
            </div>
          </section>

          <section className="flex flex-col gap-3 rounded-[10px] border border-[#ECE5DD] bg-[#F7F6F4] p-3.5" aria-labelledby="demo-p3">
            <div>
              <h3 id="demo-p3" className="m-0 text-[13px] font-semibold tracking-[0.02em] text-[#B0502C] uppercase">
                3 · Orbe 3D y voz de Eloísa
              </h3>
              <p className="m-0 mt-0.5 text-[12px] text-[#6B6158]">
                Ajusta el escenario en tiempo real y el ritmo con que Eloísa habla en las llamadas.
              </p>
            </div>
            <div className="form-grid">
              <label className="field">
                <span className="field__label">Paleta del orbe 3D</span>
                <select className="select" value={visual.temaOrbe} onChange={(e) => cambiarVisual({ temaOrbe: e.target.value as TemaOrbe })}>
                  {TEMAS_ORBE.map((t) => (
                    <option key={t.v} value={t.v}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field__label">Intensidad 3D</span>
                <select className="select" value={visual.intensidadOrbe} onChange={(e) => cambiarVisual({ intensidadOrbe: e.target.value as IntensidadOrbe })}>
                  {INTENSIDADES_ORBE.map((i) => (
                    <option key={i.v} value={i.v}>
                      {i.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-col gap-2 border-0 border-t border-[#ECE5DD] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#221C18]">
                  <Gauge size={14} className="text-[#B0502C]" aria-hidden="true" />
                  Velocidad de voz en llamadas
                </span>
                <span className="rounded-full border border-[#F0C3A9] bg-[#FBEDE4] px-2.5 py-0.5 font-mono text-[12px] font-medium text-[#B0502C] tabular-nums">
                  {cargandoVoz ? 'Cargando…' : `${velocidadVoz.toFixed(2)}× · ${etiquetaVelocidad(velocidadVoz)}`}
                </span>
              </div>

              <input
                type="range"
                aria-label="Velocidad de voz en llamadas"
                min={rangoVoz.min}
                max={rangoVoz.max}
                step={0.02}
                value={velocidadVoz}
                disabled={!vozDisponible || cargandoVoz || guardandoVoz}
                onChange={(e) => setVelocidadVoz(Number(e.target.value))}
                className="h-2 w-full cursor-pointer accent-[#B0502C] disabled:cursor-not-allowed disabled:opacity-50"
              />

              <div className="flex flex-wrap gap-1.5">
                {PRESETS_VELOCIDAD.map((p) => {
                  const activo = Math.abs(velocidadVoz - p.v) < 0.015
                  return (
                    <button
                      key={p.v}
                      type="button"
                      disabled={!vozDisponible || cargandoVoz || guardandoVoz}
                      onClick={() => setVelocidadVoz(p.v)}
                      className={`h-7 cursor-pointer rounded-[7px] border px-2 text-[12px] font-medium transition-[background-color,border-color,color] duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
                        activo ? 'border-[#B0502C] bg-[#FBEDE4] text-[#B0502C]' : 'border-[#DDD4CA] bg-white text-[#5E544C] hover:border-[#D97757] hover:text-[#221C18]'
                      }`}
                    >
                      {p.label}
                    </button>
                  )
                })}
              </div>

              <span className="field__hint">
                {vozDisponible ? 'Se aplica directo al agente en ElevenLabs para la próxima llamada.' : (notaVoz ?? 'Disponible cuando el backend local está conectado.')}
              </span>
            </div>
          </section>
        </form>
      ) : (
        <>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Tiempo entre intentos</span>
              <select className="select" value={config.intervaloMin} onChange={(e) => actualizarConfig({ intervaloMin: Number(e.target.value) })}>
                {INTERVALOS.map((o) => (
                  <option key={o.v} value={o.v}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field__label">Máximo de intentos por persona</span>
              <select className="select" value={config.maxIntentos} onChange={(e) => actualizarConfig({ maxIntentos: Number(e.target.value) })}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'intento' : 'intentos'}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field__label">Hora de corte de hoy</span>
              <input className="input" type="time" value={config.corte} onChange={(e) => actualizarConfig({ corte: e.target.value })} />
              <span className="field__hint">Después, quien no contestó queda no confirmado.</span>
            </label>
            <label className="field">
              <span className="field__label">Plazo para responder una citación</span>
              <select className="select" value={config.plazoCitacionMin} onChange={(e) => actualizarConfig({ plazoCitacionMin: Number(e.target.value) })}>
                {PLAZOS.map((o) => (
                  <option key={o.v} value={o.v}>
                    {o.label}
                  </option>
                ))}
              </select>
              <span className="field__hint">Si vence, pasa al siguiente suplente aprobado.</span>
            </label>
          </div>

          <label className="toggle-row">
            <input type="checkbox" className="switch" checked={config.camasDisponibles} onChange={(e) => actualizarConfig({ camasDisponibles: e.target.checked })} />
            <span>
              <strong>Hay cama disponible</strong>
              <span className="muted" style={{ display: 'block', fontSize: 'var(--t-small)' }}>
                Necesario para candidatos que requieren cama.
              </span>
            </span>
          </label>

          <section aria-labelledby="reglas-sim">
            <h3 id="reglas-sim" style={{ marginBottom: 'var(--s-1)' }}>
              Respuestas simuladas
            </h3>
            <p className="muted" style={{ fontSize: 'var(--t-small)', marginBottom: 'var(--s-3)' }}>
              Sin backend, el último dígito del teléfono de prueba decide la respuesta.
            </p>
            <table className="mini-table">
              <thead>
                <tr>
                  <th>Dígito</th>
                  <th>Confirmación</th>
                  <th>Sondeo</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="mono">1 2 3 4</td>
                  <td>Confirma</td>
                  <td>Disponible (el 4 declina al citar)</td>
                </tr>
                <tr>
                  <td className="mono">5</td>
                  <td>Ocupado y luego confirma</td>
                  <td>Disponible con condición</td>
                </tr>
                <tr>
                  <td className="mono">6</td>
                  <td>No contesta</td>
                  <td>No contesta</td>
                </tr>
                <tr>
                  <td className="mono">7</td>
                  <td>Posterga</td>
                  <td>No disponible</td>
                </tr>
                <tr>
                  <td className="mono">8</td>
                  <td>Cupo en riesgo: anticoagulante</td>
                  <td>Disponible</td>
                </tr>
                <tr>
                  <td className="mono">9</td>
                  <td>Duda: quiere hablar con su médico</td>
                  <td>Disponible con condición</td>
                </tr>
                <tr>
                  <td className="mono">0</td>
                  <td>Revisión prioritaria (texto de prueba)</td>
                  <td>No disponible</td>
                </tr>
              </tbody>
            </table>
          </section>

          <div style={{ display: 'flex', gap: 'var(--s-2)', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn"
              onClick={() => {
                const d = new Date()
                const hh = String(d.getHours()).padStart(2, '0')
                const mm = String(d.getMinutes()).padStart(2, '0')
                actualizarConfig({ corte: `${hh}:${mm}` })
                toast(`Corte fijado a las ${hh}:${mm}. Quien estaba en reintento queda no confirmado.`, { tone: 'ok' })
              }}
            >
              <Scissors size={16} aria-hidden /> Cortar ahora
            </button>
            <button type="button" className="btn btn--danger" onClick={() => setReset(true)}>
              <RotateCcw size={16} aria-hidden /> Restablecer demo
            </button>
          </div>
        </>
      )}

      {reset && (
        <Confirm
          title="¿Restablecer los datos de demostración?"
          confirm="Restablecer"
          danger
          onClose={() => setReset(false)}
          onConfirm={() => {
            resetDemo()
            close()
            toast('Escenario de demostración restablecido.', { tone: 'ok' })
          }}
        >
          <p>Se borran las tablas, llamadas, alertas e historial de este navegador y se vuelve al escenario inicial. No se puede deshacer.</p>
        </Confirm>
      )}
    </Dialog>
  )
}
