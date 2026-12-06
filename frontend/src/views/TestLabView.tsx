import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { AlertTriangle, AudioLines, CalendarClock, Circle, CircleCheck, ExternalLink, LoaderCircle, PhoneCall, PhoneOutgoing, RefreshCw, RotateCcw, Unplug } from 'lucide-react'
import { useNav } from '../app/nav'
import { useToast } from '../components/ui'
import { mensajeError, type ContactAttempt } from '../data/api'
import { bloqueDesdePabellon, normalizarTelefonoE164 } from '../data/apiMapper'
import {
  apiLabAprobar,
  apiLabFlujo1,
  apiLabFlujo2,
  apiLabPasarARiesgo,
  apiLabSnapshot,
  apiLabSondear,
  enfocarCupoBackend,
  reconectarBackend,
  useBackendStatus,
  type LabCandidato,
  type LabCupo,
  type LabInicio,
  type LabPersona,
  type LabSnapshot,
  type Respuesta,
} from '../data/backendBridge'
import { PABELLONES, fechaCorta, fechaLarga, horaDe, horaSegDe } from '../data/format'
import {
  ESPECIALIDADES_LAB,
  actualizarMemoriaLab,
  capsulasExtraidas,
  derivarFlujo2,
  enLinea,
  errorCandidato,
  errorCupo,
  estadoCupo,
  estadoOferta,
  etapaIntento,
  getMemoriaLab,
  guiaFlujo1,
  guiaFlujo2,
  lineasDe,
  llamadaOriginal,
  primerNombre,
  restablecerFlujo,
  resultadoIntento,
  suscribirMemoriaLab,
  telefonoVisible,
  type EjecucionLab,
  type EstadoPaso,
  type Etiqueta,
  type Frase,
  type MemoriaLab,
  type Tono,
} from '../data/testCases'
import { cn } from '../lib/utils'

// Laboratorio de pruebas (#/pruebas): solo los dos flujos principales, 100 %
// contra el backend local (127.0.0.1:8000). El backend crea el intento, marca por
// Twilio + ElevenLabs, extrae con Mistral y decide los estados; esta vista prepara
// los datos sintéticos, dispara cada paso y muestra lo que el backend responde.

const PANEL = 'flex min-w-0 flex-col gap-4 rounded-[12px] border border-[#E3ECEC] bg-white p-4 min-[560px]:p-5'
const H2 = 'text-[17px] font-semibold tracking-[-0.015em] text-[#0F1B1C]'
const GIRO = 'shrink-0 animate-spin motion-reduce:animate-none'
const POLL_MS = 2000

const CHIP: Record<Tono, string> = { ok: 'chip--ok', warn: 'chip--warn', bad: 'chip--bad', info: 'chip--info', live: 'chip--polling', idle: '' }

// ---------- Estado compartido ----------

function useMemoria(): MemoriaLab {
  return useSyncExternalStore(suscribirMemoriaLab, getMemoriaLab)
}

function useConexion() {
  const s = useBackendStatus()
  return { s, conectado: s.estado === 'conectado' && s.modo === 'api' }
}

/** Consulta el cupo del flujo al backend cada 2 s mientras la vista está abierta. */
function useSeguimiento(ejec: EjecucionLab | null, conectado: boolean) {
  const slotId = ejec?.slotId ?? null
  const candidateId = ejec?.candidateId ?? null
  const [estado, setEstado] = useState<{ para: string | null; snap: LabSnapshot | null; error: string | null }>({ para: null, snap: null, error: null })
  const [vuelta, setVuelta] = useState(0)

  useEffect(() => {
    if (!slotId || !conectado) return
    let vivo = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const ciclo = async () => {
      try {
        const snap = await apiLabSnapshot(slotId, candidateId)
        if (vivo) setEstado({ para: slotId, snap, error: null })
      } catch (e) {
        if (vivo) setEstado((p) => ({ para: slotId, snap: p.para === slotId ? p.snap : null, error: mensajeError(e) }))
      }
      if (vivo) timer = setTimeout(ciclo, POLL_MS)
    }
    void ciclo()
    return () => {
      vivo = false
      if (timer) clearTimeout(timer)
    }
  }, [slotId, candidateId, conectado, vuelta])

  const propio = estado.para === slotId
  return { snap: propio ? estado.snap : null, error: propio ? estado.error : null, refrescar: useCallback(() => setVuelta((v) => v + 1), []) }
}

/** Lleva al escenario en vivo con el día y el cupo del flujo en foco. */
function useIrAlEscenario() {
  const { ir, setFecha } = useNav()
  return useCallback(
    (ejec: EjecucionLab) => {
      if (ejec.fecha) setFecha(ejec.fecha)
      enfocarCupoBackend(ejec.slotId)
      ir('tablero', { filaId: ejec.slotId })
    },
    [ir, setFecha],
  )
}

/** Registra el resultado de un inicio de flujo y deja el tablero en ese día. */
function useIniciarFlujo(n: 1 | 2) {
  const { setFecha } = useNav()
  const toast = useToast()
  return useCallback(
    (r: LabInicio) => {
      const slotId = r.slotId
      if (slotId) {
        const ejec: EjecucionLab = { slotId, fecha: r.fecha, hora: r.hora, candidateId: r.candidateId, iniciada: new Date().toISOString(), avisos: r.avisos }
        actualizarMemoriaLab((m) => (n === 1 ? { ...m, flujo1: ejec } : { ...m, flujo2: ejec }))
        setFecha(r.fecha)
      }
      toast(r.mensaje, { tone: r.ok ? 'ok' : 'bad', ms: r.ok ? undefined : 7000 })
    },
    [n, setFecha, toast],
  )
}

// ---------- Vista ----------

export function TestLabView() {
  const m = useMemoria()
  const { conectado } = useConexion()
  const pestana = m.pestana

  return (
    <div className="page">
      <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5">
        <header className="flex flex-col gap-1">
          <h1 className="text-[24px] font-semibold tracking-[-0.025em] text-[#0F1B1C]">Laboratorio de pruebas</h1>
          <p className="text-[14px] leading-snug text-[#4E6467]">
            Dos flujos con llamadas reales a números de prueba autorizados. Todo pasa por el backend local: intento, llamada, transcripción, extracción y decisiones.
          </p>
        </header>

        <EstadoBackend />

        <div className="seg self-start max-[640px]:w-full max-[640px]:[&>button]:flex-1 max-[640px]:[&>button]:justify-center" role="group" aria-label="Flujo de prueba">
          <button type="button" aria-pressed={pestana === 1} onClick={() => actualizarMemoriaLab((x) => ({ ...x, pestana: 1 }))}>
            <CircleCheck size={15} aria-hidden />
            Flujo 1<span className="max-[640px]:hidden">&nbsp;· Confirmación exitosa</span>
          </button>
          <button type="button" aria-pressed={pestana === 2} onClick={() => actualizarMemoriaLab((x) => ({ ...x, pestana: 2 }))}>
            <RefreshCw size={15} aria-hidden />
            Flujo 2<span className="max-[640px]:hidden">&nbsp;· Incidencia y reasignación</span>
          </button>
        </div>

        {pestana === 1 ? <Flujo1 conectado={conectado} /> : <Flujo2 conectado={conectado} />}
      </div>
    </div>
  )
}

function EstadoBackend() {
  const { s, conectado } = useConexion()
  const conectando = s.estado === 'conectando'
  return (
    <section className={cn(PANEL, 'gap-3')} aria-label="Estado del backend y del agente">
      <div className="flex flex-wrap items-center gap-2" aria-live="polite">
        <span className={cn('chip', conectado ? 'chip--ok' : conectando ? 'chip--polling' : 'chip--warn')}>
          {conectando ? <LoaderCircle size={13} className={GIRO} aria-hidden /> : <span aria-hidden className={cn('size-2 rounded-full', conectado ? 'bg-[#116469]' : 'bg-[#B45309]')} />}
          {conectado ? `Backend ${s.host} · Conectado` : conectando ? `Conectando con ${s.host}…` : `Backend ${s.host} · Sin conexión`}
        </span>
        <span className="chip">
          <AudioLines size={13} aria-hidden />
          Agente Eloísa · Voz natural en español (es-CL)
        </span>
        {conectado && s.version && <span className="font-mono text-[12px] text-[#566B6E]">API {s.version}</span>}
      </div>
      {!conectado && (
        <div className="flex flex-col gap-3 min-[720px]:flex-row min-[720px]:items-center min-[720px]:justify-between">
          <p className="flex items-start gap-2 text-[13px] leading-snug text-[#0F1B1C]">
            <Unplug size={16} aria-hidden className="mt-px shrink-0 text-[#B45309]" />
            <span>
              {s.mensaje ?? `No hay respuesta en ${s.host}.`} Las llamadas reales quedan bloqueadas hasta conectar. Levanta el backend con{' '}
              <code className="font-mono text-[12px]">cd backend && uv run uvicorn app.main:app --host 127.0.0.1 --port 8000</code>.
            </span>
          </p>
          <button type="button" className="btn btn--primary shrink-0" disabled={conectando} onClick={() => void reconectarBackend()}>
            {conectando ? <LoaderCircle size={16} className={GIRO} aria-hidden /> : <RefreshCw size={16} aria-hidden />}
            Reconectar backend {s.host}
          </button>
        </div>
      )}
    </section>
  )
}

// ---------- Flujo 1: confirmación exitosa ----------

function Flujo1({ conectado }: { conectado: boolean }) {
  const m = useMemoria()
  const cupo = m.form1
  const ejec = m.flujo1
  const { snap, error, refrescar } = useSeguimiento(ejec, conectado)
  const registrar = useIniciarFlujo(1)
  const [enviando, setEnviando] = useState(false)
  const llamada = snap ? llamadaOriginal(snap) : null
  const enCurso = enviando || enLinea(llamada) || llamada?.technical_status === 'scheduled'
  const invalido = errorCupo(cupo)
  const motivo = !conectado ? 'Conecta el backend para llamar.' : invalido
  const nombre = primerNombre(cupo.paciente.nombre)

  const iniciar = async () => {
    setEnviando(true)
    const r = await apiLabFlujo1(cupo)
    setEnviando(false)
    registrar(r)
    refrescar()
  }

  return (
    <div className="grid gap-5 min-[1100px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="flex min-w-0 flex-col gap-5">
        <section className={PANEL} aria-labelledby="f1-titulo">
          <div className="flex flex-col gap-1">
            <h2 id="f1-titulo" className={H2}>
              Flujo 1 · Confirmación exitosa
            </h2>
            <p className="text-[13px] leading-snug text-[#566B6E]">Eloísa llama a {cupo.paciente.nombre}, confirma su identidad, repite las indicaciones y deja la cirugía confirmada.</p>
          </div>
          <ResumenCupo cupo={cupo} />
          <EditorCupo cupo={cupo} onCambio={(c) => actualizarMemoriaLab((x) => ({ ...x, form1: c }))} onRestablecer={() => restablecerFlujo(1)} />
          <div className="flex flex-col gap-2">
            <button type="button" className="btn btn--primary self-start max-[560px]:w-full max-[560px]:justify-center" disabled={!!motivo || enCurso} aria-busy={enviando} onClick={() => void iniciar()}>
              {enviando ? <LoaderCircle size={16} className={GIRO} aria-hidden /> : <PhoneOutgoing size={16} aria-hidden />}
              Iniciar Flujo 1: Llamar a {nombre} ({telefonoVisible(cupo.paciente.telefonoE164)})
            </button>
            {motivo && <span className="text-[13px] text-[#566B6E]">{motivo}</span>}
            {!motivo && enCurso && !enviando && <span className="text-[13px] text-[#566B6E]">Hay una llamada en curso para este flujo: espera a que termine.</span>}
          </div>
        </section>

        <GuiaLlamada titulo={`Qué decir al contestar (${telefonoVisible(cupo.paciente.telefonoE164)})`} frases={guiaFlujo1(cupo)} esperado="Mistral marca las cinco cápsulas en verde y el cupo queda «Confirmada»." />
      </div>

      <SeguimientoFlujo1 ejec={ejec} snap={snap} error={error} conectado={conectado} nombre={nombre} />
    </div>
  )
}

function SeguimientoFlujo1({ ejec, snap, error, conectado, nombre }: { ejec: EjecucionLab | null; snap: LabSnapshot | null; error: string | null; conectado: boolean; nombre: string }) {
  const irAlEscenario = useIrAlEscenario()
  const llamada = snap ? llamadaOriginal(snap) : null
  const cupo = snap ? estadoCupo(snap.slot.status, snap.slot.active_case?.status) : null
  const confirmada = snap?.slot.status === 'confirmed'

  return (
    <section className={cn(PANEL, 'self-start')} aria-labelledby="f1-vivo">
      <CabeceraSeguimiento id="f1-vivo" titulo="Seguimiento en vivo" snap={snap} ejec={ejec} onOlvidar={() => actualizarMemoriaLab((m) => ({ ...m, flujo1: null }))} />
      {!ejec ? (
        <p className="text-[13px] leading-snug text-[#566B6E]">
          Aún no hay llamada. Inicia el Flujo 1 y contesta el teléfono: aquí verás el estado del intento, la transcripción real de ElevenLabs, lo que extrae Mistral y el estado final del cupo.
        </p>
      ) : (
        <>
          <Avisos avisos={ejec.avisos} />
          {error && <Banner tono="warn">{conectado ? `No se pudo consultar el backend: ${error}` : 'Sin conexión con el backend: el seguimiento se reanuda al reconectar.'}</Banner>}
          {!snap && !error && <Cargando texto="Consultando el cupo en el backend…" />}
          {snap && cupo && (
            <>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2 text-[13px]">
                <dt className="text-[#4E6467]">Cupo</dt>
                <dd className="flex flex-wrap items-center gap-2 text-[#0F1B1C]">
                  {fechaLarga(snap.slot.service_date)} · {snap.slot.start_time} · {snap.slot.operating_room}
                  <Chip e={cupo} />
                </dd>
                <dt className="text-[#4E6467]">Intento</dt>
                <dd className="flex flex-wrap items-center gap-2">
                  <Chip e={etapaIntento(llamada)} />
                  {llamada && <span className="text-[#566B6E]">Intento {llamada.attempt_number}</span>}
                  {resultadoIntento(llamada) && <Chip e={resultadoIntento(llamada) as Etiqueta} />}
                </dd>
              </dl>
              <LineaIntento intento={llamada} />
              <BloqueLlamada intento={llamada} nombre={nombre} abierto />
              {confirmada ? (
                <Banner tono="ok">
                  Estado final del cupo: <strong>Confirmada</strong>. {nombre} asistirá a las {snap.slot.start_time} en {snap.slot.operating_room}.
                </Banner>
              ) : (
                llamada?.conversational_outcome &&
                llamada.conversational_outcome !== 'confirmed' && (
                  <Banner tono="warn">La llamada no terminó en confirmación. Revisa la transcripción y repite el Flujo 1 diciendo las frases de la guía.</Banner>
                )
              )}
              <button type="button" className={cn('btn self-start', confirmada && 'btn--primary')} onClick={() => irAlEscenario(ejec)}>
                <ExternalLink size={15} aria-hidden />
                Ver en escenario vivo
              </button>
            </>
          )}
        </>
      )}
    </section>
  )
}

// ---------- Flujo 2: incidencia y reasignación ----------

function Flujo2({ conectado }: { conectado: boolean }) {
  const m = useMemoria()
  const cupo = m.form2
  const cand = m.cand2
  const ejec = m.flujo2
  const { snap, error, refrescar } = useSeguimiento(ejec, conectado)
  const registrar = useIniciarFlujo(2)
  const [enviando, setEnviando] = useState(false)
  const llamada = snap ? llamadaOriginal(snap) : null
  const enCurso = enviando || enLinea(llamada) || llamada?.technical_status === 'scheduled'
  const invalido = errorCupo(cupo) ?? errorCandidato(cand)
  const mismoTelefono = cupo.paciente.telefonoE164 === cand.persona.telefonoE164 ? 'El preparado debe tener otro teléfono que el paciente original.' : null
  const motivo = !conectado ? 'Conecta el backend para llamar.' : (invalido ?? mismoTelefono)
  const nombre = primerNombre(cupo.paciente.nombre)

  const iniciar = async () => {
    setEnviando(true)
    const r = await apiLabFlujo2(cupo, cand)
    setEnviando(false)
    registrar(r)
    refrescar()
  }

  return (
    <div className="grid gap-5 min-[1100px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="flex min-w-0 flex-col gap-5">
        <section className={PANEL} aria-labelledby="f2-titulo">
          <div className="flex flex-col gap-1">
            <h2 id="f2-titulo" className={H2}>
              Flujo 2 · Incidencia y reasignación
            </h2>
            <p className="text-[13px] leading-snug text-[#566B6E]">
              {cupo.paciente.nombre} no podrá operarse. Coordinación pasa el cupo a riesgo, el backend sondea a {cand.persona.nombre}, coordinación lo aprueba y Eloísa lo cita.
            </p>
          </div>
          <ResumenCupo cupo={cupo} />
          <ResumenCandidato cand={cand} bloque={cupo.bloque} />
          <EditorCupo cupo={cupo} onCambio={(c) => actualizarMemoriaLab((x) => ({ ...x, form2: c }))} onRestablecer={() => restablecerFlujo(2)}>
            <fieldset className="col-span-full flex flex-col gap-3 border-t border-[#E3ECEC] pt-3">
              <legend className="pb-2 text-[13px] font-medium text-[#0F1B1C]">Preparado (candidato #1, prioridad {cand.prioridad})</legend>
              <EditorPersona persona={cand.persona} onCambio={(p) => actualizarMemoriaLab((x) => ({ ...x, cand2: { ...x.cand2, persona: p } }))} />
            </fieldset>
          </EditorCupo>
          <div className="flex flex-col gap-2">
            <button type="button" className="btn btn--primary self-start max-[560px]:w-full max-[560px]:justify-center" disabled={!!motivo || enCurso} aria-busy={enviando} onClick={() => void iniciar()}>
              {enviando ? <LoaderCircle size={16} className={GIRO} aria-hidden /> : <PhoneOutgoing size={16} aria-hidden />}
              Iniciar Flujo 2: Llamar a {nombre} ({telefonoVisible(cupo.paciente.telefonoE164)})
            </button>
            {motivo && <span className="text-[13px] text-[#566B6E]">{motivo}</span>}
            {!motivo && enCurso && !enviando && <span className="text-[13px] text-[#566B6E]">Hay una llamada en curso con {nombre}: espera a que termine.</span>}
          </div>
        </section>

        <section className={PANEL} aria-labelledby="f2-guia">
          <h2 id="f2-guia" className={H2}>
            Qué decir en las 3 llamadas
          </h2>
          <ol className="m-0 flex list-none flex-col gap-4 p-0">
            {guiaFlujo2(cupo, cand).map((g, i) => (
              <li key={g.titulo} className="flex flex-col gap-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[15px] font-medium text-[#0F1B1C]">
                    {i + 1}. {g.titulo}
                  </span>
                  <span className="font-mono text-[12px] text-[#4E6467]">{g.telefono}</span>
                </div>
                <Frases frases={g.frases} />
                <p className="text-[12px] leading-snug text-[#566B6E]">{g.esperado}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <PasosFlujo2 ejec={ejec} snap={snap} error={error} conectado={conectado} cupo={cupo} cand={cand} onAccion={refrescar} />
    </div>
  )
}

function PasosFlujo2({
  ejec,
  snap,
  error,
  conectado,
  cupo,
  cand,
  onAccion,
}: {
  ejec: EjecucionLab | null
  snap: LabSnapshot | null
  error: string | null
  conectado: boolean
  cupo: LabCupo
  cand: LabCandidato
  onAccion: () => void
}) {
  const toast = useToast()
  const irAlEscenario = useIrAlEscenario()
  const [ocupado, setOcupado] = useState<string | null>(null)
  const nombre = primerNombre(snap?.slot.original_case?.patient.full_name ?? cupo.paciente.nombre)
  const jorge = primerNombre(snap?.candidato?.patient.full_name ?? cand.persona.nombre)
  const telJorge = telefonoVisible(snap?.candidato?.patient.phone_e164 ?? cand.persona.telefonoE164)
  const f = snap && ejec ? derivarFlujo2(snap, ejec.candidateId) : null

  const ejecutar = async (clave: string, fn: () => Promise<Respuesta>) => {
    setOcupado(clave)
    const r = await fn()
    setOcupado(null)
    toast(r.mensaje, { tone: r.ok ? 'ok' : 'bad', ms: r.ok ? undefined : 7000 })
    onAccion()
  }

  const pasarARiesgo = () => {
    if (!f?.alertaAbierta) return
    void ejecutar('riesgo', () => apiLabPasarARiesgo(f.alertaAbierta!.id, `Coordinación revisa la alerta de ${nombre}: pasa el cupo a riesgo y busca reemplazo (${jorge} es el preparado #1).`))
  }
  const sondear = () => {
    if (!ejec?.candidateId) return
    void ejecutar('sondeo', () => apiLabSondear(ejec.slotId, ejec.candidateId!, jorge))
  }
  const aprobar = () => {
    if (!ejec?.candidateId) return
    void ejecutar('aprobar', () => apiLabAprobar(ejec.slotId, ejec.candidateId!, jorge))
  }
  const bloqueado = !conectado || !!ocupado

  return (
    <section className={cn(PANEL, 'self-start')} aria-labelledby="f2-vivo">
      <CabeceraSeguimiento id="f2-vivo" titulo="Pasos en vivo" snap={snap} ejec={ejec} onOlvidar={() => actualizarMemoriaLab((m) => ({ ...m, flujo2: null }))} />
      {!ejec ? (
        <p className="text-[13px] leading-snug text-[#566B6E]">
          Aún no hay llamada. Inicia el Flujo 2: el backend prepara la tabla, el cupo de {nombre} y a {jorge} como preparado #1, y llama a {nombre}.
        </p>
      ) : (
        <>
          <Avisos avisos={ejec.avisos} />
          {error && <Banner tono="warn">{conectado ? `No se pudo consultar el backend: ${error}` : 'Sin conexión con el backend: el seguimiento se reanuda al reconectar.'}</Banner>}
          {!snap && !error && <Cargando texto="Consultando el cupo en el backend…" />}
          {snap && f && (
            <>
              <p className="flex flex-wrap items-center gap-2 text-[13px] text-[#0F1B1C]">
                {fechaLarga(snap.slot.service_date)} · {snap.slot.start_time} · {snap.slot.operating_room} ({snap.slot.block_code})
                <Chip e={estadoCupo(snap.slot.status, snap.slot.active_case?.status)} />
              </p>

              {f.originalConfirmo && (
                <Banner tono="warn">
                  {nombre} confirmó, así que el cupo no quedó en riesgo y no hay reemplazo que buscar. Para probar la reasignación, inicia otra vez el Flujo 2 y responde con la opción A o B de la guía.
                </Banner>
              )}

              <ol className="m-0 flex list-none flex-col p-0">
                <Paso n={1} titulo={`Llamada a ${nombre} (${telefonoVisible(cupo.paciente.telefonoE164)})`} estado={f.pasos[0]}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip e={etapaIntento(f.original)} />
                    {resultadoIntento(f.original) && <Chip e={resultadoIntento(f.original) as Etiqueta} />}
                  </div>
                  {(f.alertaAbierta ?? f.alertaResuelta) && (
                    <p className="text-[13px] leading-snug text-[#0F1B1C]">
                      <span className="font-medium">Detectado por Mistral:</span> {(f.alertaAbierta ?? f.alertaResuelta)!.reason}
                      {(f.alertaAbierta ?? f.alertaResuelta)!.verbatim_quote && <span className="text-[#4E6467]"> «{(f.alertaAbierta ?? f.alertaResuelta)!.verbatim_quote}»</span>}
                    </p>
                  )}
                  {f.original?.extracted_payload?.alternative_availability && (
                    <p className="text-[13px] leading-snug text-[#0F1B1C]">
                      <span className="font-medium">Postergación:</span> {f.original.extracted_payload.alternative_availability}
                    </p>
                  )}
                  <BloqueLlamada intento={f.original} nombre={nombre} abierto={f.pasos[0] !== 'hecho'} />
                </Paso>

                <Paso n={2} titulo="Decisión de coordinación: pasar a riesgo y sondear" estado={f.pasos[1]}>
                  {f.acciones.pasarARiesgo && (
                    <>
                      <p className="text-[13px] leading-snug text-[#4E6467]">
                        {f.oferta
                          ? `Queda una alerta abierta. El backend ya dejó el cupo en riesgo y empezó a sondear a ${jorge} por su cuenta; resuélvela para registrar la decisión de coordinación («mark_at_risk»).`
                          : `Queda una alerta abierta. Al pasar el cupo a riesgo, el backend la resuelve con «mark_at_risk» y sondea solo a los preparados compatibles; ${jorge} es el #1.`}
                      </p>
                      <BotonAccion onClick={pasarARiesgo} disabled={bloqueado} cargando={ocupado === 'riesgo'}>
                        Pasar a riesgo y sondear a {jorge} ({telJorge})
                      </BotonAccion>
                    </>
                  )}
                  {f.acciones.iniciarSondeo && !f.oferta && (
                    <>
                      <p className="text-[13px] leading-snug text-[#4E6467]">El cupo ya está en riesgo y no hay un sondeo abierto para {jorge}.</p>
                      <BotonAccion onClick={sondear} disabled={bloqueado} cargando={ocupado === 'sondeo'}>
                        Iniciar sondeo a {jorge}
                      </BotonAccion>
                    </>
                  )}
                  {f.alertaResuelta && !f.alertaAbierta && (
                    <p className="text-[13px] leading-snug text-[#0F1B1C]">
                      Alerta resuelta{f.alertaResuelta.resolved_at ? ` a las ${horaDe(f.alertaResuelta.resolved_at)}` : ''}:{' '}
                      {f.alertaResuelta.resolution_action === 'mark_at_risk' ? 'cupo en riesgo y búsqueda de reemplazo.' : (f.alertaResuelta.resolution_notes ?? 'sin nota.')}
                    </p>
                  )}
                  {!f.alertaAbierta && !f.alertaResuelta && f.pasos[1] === 'hecho' && (
                    <p className="text-[13px] leading-snug text-[#0F1B1C]">El backend dejó el cupo en riesgo por la postergación y sondeó automáticamente.</p>
                  )}
                  {snap.elegibilidad && snap.elegibilidad.eligible.length > 0 && (
                    <p className="text-[12px] leading-snug text-[#4E6467]">
                      Elegibles según el backend, en orden:{' '}
                      {snap.elegibilidad.eligible.map((c, i) => `${i + 1}. ${c.patient.full_name}${c.candidate_id === ejec.candidateId ? ' (laboratorio)' : ''}`).join(' · ')}
                    </p>
                  )}
                </Paso>

                <Paso n={3} titulo={`Sondeo a ${jorge} (${telJorge})`} estado={f.pasos[2]}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip e={f.oferta && f.oferta.stage === 'citation' ? { texto: 'Disponible', tono: 'ok' } : estadoOferta(f.oferta)} />
                    {snap.candidato && <span className="text-[12px] text-[#566B6E]">Preparado: {snap.candidato.status} · prioridad {snap.candidato.priority}</span>}
                  </div>
                  {f.oferta?.conditional_availability_notes && <p className="text-[13px] leading-snug text-[#0F1B1C]">Condición: {f.oferta.conditional_availability_notes}</p>}
                  {f.otrasOfertas.length > 0 && (
                    <p className="text-[12px] leading-snug text-[#92400E]">
                      El backend también está sondeando a: {f.otrasOfertas.map((o) => `${o.candidate.patient.full_name} (${estadoOferta(o).texto.toLowerCase()})`).join(', ')}.
                    </p>
                  )}
                  {f.acciones.iniciarSondeo && f.oferta && (
                    <BotonAccion onClick={sondear} disabled={bloqueado} cargando={ocupado === 'sondeo'}>
                      Volver a sondear a {jorge}
                    </BotonAccion>
                  )}
                  <BloqueLlamada intento={f.intentoSondeo} nombre={jorge} abierto={f.pasos[2] === 'activo'} />
                </Paso>

                <Paso n={4} titulo={`Aprobación de ${jorge}`} estado={f.pasos[3]}>
                  {f.acciones.aprobar && (
                    <>
                      <p className="text-[13px] leading-snug text-[#4E6467]">
                        {jorge} confirmó disponibilidad. La decisión es tuya: al aprobar, el backend lo cita por teléfono.
                        {f.alertaAbierta ? ` La alerta de ${nombre} sigue abierta en el paso 2.` : ''}
                      </p>
                      <BotonAccion onClick={aprobar} disabled={bloqueado} cargando={ocupado === 'aprobar'}>
                        Aprobar y citar a {jorge} ({telJorge})
                      </BotonAccion>
                    </>
                  )}
                  {f.pasos[3] === 'hecho' && (
                    <p className="text-[13px] leading-snug text-[#0F1B1C]">
                      Aprobado{f.oferta?.approved_at ? ` a las ${horaDe(f.oferta.approved_at)}` : ''}{f.oferta?.approved_by ? ` por ${f.oferta.approved_by}` : ''}.
                    </p>
                  )}
                  {f.pasos[3] === 'pendiente' && <p className="text-[13px] leading-snug text-[#566B6E]">Se habilita cuando la oferta de {jorge} queda «Disponible».</p>}
                </Paso>

                <Paso n={5} titulo={`Citación y ratificación (${telJorge})`} estado={f.pasos[4]} ultimo>
                  {f.oferta?.stage === 'citation' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Chip e={estadoOferta(f.oferta)} />
                      {f.oferta.status === 'citation_in_progress' && f.oferta.citation_deadline_at && (
                        <span className="inline-flex items-center gap-1 text-[12px] text-[#566B6E]">
                          <CalendarClock size={13} aria-hidden />
                          Responde antes de las {horaDe(f.oferta.citation_deadline_at)}
                        </span>
                      )}
                    </div>
                  )}
                  <BloqueLlamada intento={f.intentoCitacion} nombre={jorge} abierto={f.pasos[4] === 'activo'} />
                  {f.reasignado && (
                    <Banner tono="ok">
                      Cupo <strong>reasignado</strong> a {snap.slot.active_case?.patient.full_name ?? cand.persona.nombre}: {snap.slot.start_time} en {snap.slot.operating_room}.
                    </Banner>
                  )}
                </Paso>
              </ol>

              <button type="button" className={cn('btn self-start', f.reasignado && 'btn--primary')} onClick={() => irAlEscenario(ejec)}>
                <ExternalLink size={15} aria-hidden />
                Ver en escenario vivo
              </button>
            </>
          )}
        </>
      )}
    </section>
  )
}

// ---------- Piezas ----------

function Chip({ e }: { e: Etiqueta }) {
  return (
    <span className={cn('chip', CHIP[e.tono])}>
      {e.tono === 'live' && <LoaderCircle size={12} className={GIRO} aria-hidden />}
      {e.texto}
    </span>
  )
}

function Banner({ tono, children }: { tono: 'ok' | 'warn'; children: ReactNode }) {
  return (
    <div className={cn('banner', tono === 'warn' && 'banner--warn')} role={tono === 'warn' ? 'alert' : 'status'}>
      {tono === 'ok' ? <CircleCheck size={16} aria-hidden /> : <AlertTriangle size={16} aria-hidden />}
      <span className="banner__text">{children}</span>
    </div>
  )
}

function Cargando({ texto }: { texto: string }) {
  return (
    <p className="flex items-center gap-2 text-[13px] text-[#566B6E]">
      <LoaderCircle size={14} className={GIRO} aria-hidden />
      {texto}
    </p>
  )
}

function Avisos({ avisos }: { avisos: string[] }) {
  if (!avisos.length) return null
  return (
    <ul className="m-0 flex list-none flex-col gap-1 rounded-[8px] bg-[#F4F8F8] p-3 text-[12px] leading-snug text-[#4E6467]">
      {avisos.map((a) => (
        <li key={a}>{a}</li>
      ))}
    </ul>
  )
}

function BotonAccion({ onClick, disabled, cargando, children }: { onClick: () => void; disabled: boolean; cargando: boolean; children: ReactNode }) {
  return (
    <button type="button" className="btn btn--primary self-start max-[560px]:w-full max-[560px]:justify-center" disabled={disabled} aria-busy={cargando} onClick={onClick}>
      {cargando ? <LoaderCircle size={16} className={GIRO} aria-hidden /> : <PhoneCall size={16} aria-hidden />}
      {children}
    </button>
  )
}

function CabeceraSeguimiento({ id, titulo, snap, ejec, onOlvidar }: { id: string; titulo: string; snap: LabSnapshot | null; ejec: EjecucionLab | null; onOlvidar: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-col">
        <h2 id={id} className={H2}>
          {titulo}
        </h2>
        {snap && <span className="text-[12px] text-[#566B6E] tabular-nums">Backend consultado a las {horaSegDe(snap.at)}</span>}
      </div>
      {ejec && (
        <button type="button" className="btn btn--sm btn--quiet" onClick={onOlvidar}>
          <RotateCcw size={13} aria-hidden />
          Dejar de seguir
        </button>
      )}
    </div>
  )
}

const ETAPAS = ['Marcando', 'En curso', 'Completado'] as const

/** Marcando → En curso → Completado, según el estado técnico del intento en el backend. */
function LineaIntento({ intento }: { intento: ContactAttempt | null }) {
  if (!intento) return null
  const t = intento.technical_status
  const indice = t === 'dispatching' || t === 'initiated' ? 0 : t === 'in_progress' ? 1 : t === 'scheduled' ? -1 : 2
  const fallo = indice === 2 && t !== 'completed' && t !== 'recorded_manually'
  return (
    <ol className="m-0 grid list-none grid-cols-3 gap-2 p-0" aria-label="Avance del intento">
      {ETAPAS.map((e, i) => {
        const hecho = i < indice || (i === indice && i === 2 && !fallo)
        const actual = i === indice && i < 2
        return (
          <li
            key={e}
            className={cn(
              'flex items-center gap-1.5 rounded-[8px] border px-2 py-1.5 text-[12px]',
              hecho ? 'border-[#B9DCDD] bg-[#E6F6F7] text-[#116469]' : actual ? 'border-[#116469] text-[#116469]' : i === 2 && fallo ? 'border-[#F2D7A6] bg-[#FFF7E8] text-[#92400E]' : 'border-[#E3ECEC] text-[#566B6E]',
            )}
            aria-current={actual ? 'step' : undefined}
          >
            {hecho ? <CircleCheck size={13} aria-hidden /> : actual ? <LoaderCircle size={13} className={GIRO} aria-hidden /> : <Circle size={13} aria-hidden />}
            {i === 2 && fallo ? etapaIntento(intento).texto : e}
          </li>
        )
      })}
    </ol>
  )
}

/** Transcripción real de ElevenLabs y datos que extrajo Mistral, para un intento. */
function BloqueLlamada({ intento, nombre, abierto }: { intento: ContactAttempt | null; nombre: string; abierto: boolean }) {
  if (!intento) return null
  const lineas = lineasDe(intento)
  const capsulas = capsulasExtraidas(intento)
  const conDatos = !!intento.extracted_payload
  return (
    <details className="group flex flex-col gap-3 rounded-[10px] border border-[#E3ECEC] p-3" open={abierto}>
      <summary className="cursor-pointer text-[13px] font-medium text-[#116469] select-none">
        Transcripción y datos extraídos {lineas.length ? `(${lineas.length} turnos)` : ''}
      </summary>
      <div className="mt-3 flex flex-col gap-3">
        {lineas.length ? (
          <ol className="m-0 flex max-h-[320px] list-none flex-col gap-2 overflow-y-auto p-0" aria-label="Transcripción de la llamada">
            {lineas.map((l, i) => (
              <li key={i} className={cn('max-w-[92%] rounded-[10px] px-3 py-2 text-[13px] leading-snug', l.quien === 'agente' ? 'self-start bg-[#EEF4F4] text-[#0F1B1C]' : 'self-end bg-[#E6F6F7] text-[#0F1B1C]')}>
                <span className="block text-[11px] font-medium text-[#4E6467]">{l.quien === 'agente' ? 'Eloísa' : nombre}</span>
                {l.texto}
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-[13px] leading-snug text-[#566B6E]">
            {enLinea(intento)
              ? 'Llamada en curso. ElevenLabs entrega la transcripción cuando termina la conversación.'
              : intento.technical_status === 'scheduled'
                ? 'El intento está registrado y en cola para marcar.'
                : 'El backend no recibió transcripción para este intento.'}
          </p>
        )}
        {intento.transcript_summary && <p className="text-[12px] leading-snug text-[#4E6467]">Resumen: {intento.transcript_summary}</p>}
        <div className="flex flex-col gap-2">
          <span className="text-[12px] font-medium text-[#4E6467]">Datos extraídos por Mistral</span>
          {conDatos ? (
            <ul className="m-0 grid list-none grid-cols-1 gap-1.5 p-0 min-[480px]:grid-cols-2">
              {capsulas.map((c) => (
                <li key={c.campo} className="flex min-w-0 items-center justify-between gap-2 rounded-[8px] border border-[#E3ECEC] px-2.5 py-1.5 text-[12px]">
                  <span className="shrink-0 text-[#4E6467]">{c.campo}</span>
                  <span className={cn('chip truncate', CHIP[c.tono])} title={c.valor}>
                    {c.valor}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12px] text-[#566B6E]">{resultadoIntento(intento)?.texto ?? 'Aún sin extracción.'}</p>
          )}
        </div>
        {intento.error_detail && <p className="text-[12px] leading-snug text-[#92400E]">Detalle del proveedor: {intento.error_detail}</p>}
      </div>
    </details>
  )
}

function Paso({ n, titulo, estado, ultimo, children }: { n: number; titulo: string; estado: EstadoPaso; ultimo?: boolean; children: ReactNode }) {
  const icono =
    estado === 'hecho' ? (
      <CircleCheck size={18} aria-hidden className="text-[#116469]" />
    ) : estado === 'activo' ? (
      <LoaderCircle size={18} aria-hidden className={cn(GIRO, 'text-[#116469]')} />
    ) : estado === 'error' ? (
      <AlertTriangle size={18} aria-hidden className="text-[#B45309]" />
    ) : (
      <Circle size={18} aria-hidden className="text-[#9AAAAC]" />
    )
  const textoEstado = { hecho: 'listo', activo: 'en curso', error: 'requiere atención', pendiente: 'pendiente' }[estado]
  return (
    <li className="grid grid-cols-[18px_minmax(0,1fr)] gap-x-3" aria-current={estado === 'activo' ? 'step' : undefined}>
      <div className="flex flex-col items-center">
        <span className="mt-0.5">{icono}</span>
        {!ultimo && <span aria-hidden className="mt-1 w-px flex-1 bg-[#E3ECEC]" />}
      </div>
      <div className={cn('flex min-w-0 flex-col gap-2', !ultimo && 'pb-5')}>
        <h3 className={cn('text-[14px] font-medium', estado === 'pendiente' ? 'text-[#566B6E]' : 'text-[#0F1B1C]')}>
          Paso {n} · {titulo}
          <span className="sr-only"> ({textoEstado})</span>
        </h3>
        {estado !== 'pendiente' || n === 4 ? children : null}
      </div>
    </li>
  )
}

function Frases({ frases }: { frases: Frase[] }) {
  return (
    <ul className="m-0 flex list-none flex-col divide-y divide-[#E3ECEC] rounded-[10px] border border-[#E3ECEC] p-0">
      {frases.map((f) => (
        <li key={f.momento} className="flex flex-col gap-0.5 px-3 py-2">
          <span className="text-[12px] font-medium text-[#4E6467]">{f.momento}</span>
          <span className="text-[13px] leading-snug text-[#0F1B1C]">{f.decir}</span>
        </li>
      ))}
    </ul>
  )
}

function GuiaLlamada({ titulo, frases, esperado }: { titulo: string; frases: Frase[]; esperado: string }) {
  return (
    <section className={PANEL} aria-label={titulo}>
      <h2 className={H2}>{titulo}</h2>
      <Frases frases={frases} />
      <p className="text-[12px] leading-snug text-[#566B6E]">{esperado}</p>
    </section>
  )
}

function etiquetaEspecialidad(codigo: string): string {
  return ESPECIALIDADES_LAB.find((e) => e.codigo === codigo)?.etiqueta ?? codigo
}

function ResumenCupo({ cupo }: { cupo: LabCupo }) {
  const p = cupo.paciente
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-[10px] bg-[#F4F8F8] p-3 text-[13px]">
      <dt className="text-[#4E6467]">Paciente</dt>
      <dd className="text-[#0F1B1C]">
        {p.nombre} · <span className="font-mono text-[12px]">{telefonoVisible(p.telefonoE164)}</span> · nac. {fechaCorta(p.nacimiento)} · <span className="font-mono text-[12px]">{p.codigo}</span>
      </dd>
      <dt className="text-[#4E6467]">Cupo</dt>
      <dd className="text-[#0F1B1C]">
        {/^\d{4}-\d{2}-\d{2}$/.test(cupo.fecha) ? fechaLarga(cupo.fecha) : cupo.fecha} · {cupo.hora} · {cupo.pabellon} ({cupo.bloque}) · {etiquetaEspecialidad(cupo.especialidad)} · {cupo.duracion} min
      </dd>
      <dt className="text-[#4E6467]">Indicaciones</dt>
      <dd className="text-[#0F1B1C]">{cupo.indicaciones}</dd>
    </dl>
  )
}

function ResumenCandidato({ cand, bloque }: { cand: LabCandidato; bloque: string }) {
  const p = cand.persona
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-[10px] bg-[#F4F8F8] p-3 text-[13px]">
      <dt className="text-[#4E6467]">Preparado #1</dt>
      <dd className="text-[#0F1B1C]">
        {p.nombre} · <span className="font-mono text-[12px]">{telefonoVisible(p.telefonoE164)}</span> · nac. {fechaCorta(p.nacimiento)} · <span className="font-mono text-[12px]">{p.codigo}</span>
      </dd>
      <dt className="text-[#4E6467]">Compatibilidad</dt>
      <dd className="text-[#0F1B1C]">
        {etiquetaEspecialidad(cand.especialidad)} · bloque {[...new Set([bloque, ...cand.bloques])].join(', ')} · {cand.duracion} min · preparación vigente {cand.vigenciaDias} días · aviso mínimo 0 min ·
        sin cama · prioridad {cand.prioridad} · no es reserva
      </dd>
    </dl>
  )
}

function Campo({ etiqueta, ancho, children }: { etiqueta: string; ancho?: boolean; children: ReactNode }) {
  return (
    <label className={cn('field min-w-0', ancho && 'col-span-full')}>
      <span className="field__label">{etiqueta}</span>
      {children}
    </label>
  )
}

function EditorPersona({ persona, onCambio }: { persona: LabPersona; onCambio: (p: LabPersona) => void }) {
  const poner = (patch: Partial<LabPersona>) => onCambio({ ...persona, ...patch })
  return (
    <div className="grid grid-cols-1 gap-3 min-[560px]:grid-cols-2">
      <Campo etiqueta="Nombre (sintético)">
        <input className="input" autoComplete="off" value={persona.nombre} onChange={(e) => poner({ nombre: e.target.value })} />
      </Campo>
      <Campo etiqueta="Teléfono de prueba autorizado">
        <input
          className="input font-mono"
          inputMode="tel"
          autoComplete="off"
          spellCheck={false}
          value={persona.telefonoE164}
          onChange={(e) => poner({ telefonoE164: e.target.value.trim() })}
          onBlur={(e) => {
            const n = normalizarTelefonoE164(e.target.value)
            if (n) poner({ telefonoE164: n })
          }}
        />
      </Campo>
      <Campo etiqueta="Fecha de nacimiento (ficticia)">
        <input className="input font-mono" type="date" value={persona.nacimiento} onChange={(e) => poner({ nacimiento: e.target.value })} />
      </Campo>
      <Campo etiqueta="Código ficticio">
        <input className="input font-mono" autoComplete="off" spellCheck={false} value={persona.codigo} onChange={(e) => poner({ codigo: e.target.value.trim().toUpperCase() })} />
      </Campo>
    </div>
  )
}

function EditorCupo({ cupo, onCambio, onRestablecer, children }: { cupo: LabCupo; onCambio: (c: LabCupo) => void; onRestablecer: () => void; children?: ReactNode }) {
  const poner = (patch: Partial<LabCupo>) => onCambio({ ...cupo, ...patch })
  return (
    <details className="rounded-[10px] border border-[#E3ECEC] p-3">
      <summary className="cursor-pointer text-[13px] font-medium text-[#116469] select-none">Editar datos sintéticos</summary>
      <div className="mt-3 flex flex-col gap-3">
        <EditorPersona persona={cupo.paciente} onCambio={(p) => poner({ paciente: p })} />
        <div className="grid grid-cols-1 gap-3 border-t border-[#E3ECEC] pt-3 min-[560px]:grid-cols-2">
          <Campo etiqueta="Fecha de servicio">
            <input className="input font-mono" type="date" value={cupo.fecha} onChange={(e) => poner({ fecha: e.target.value })} />
          </Campo>
          <Campo etiqueta="Hora">
            <input className="input font-mono" type="time" value={cupo.hora} onChange={(e) => poner({ hora: e.target.value })} />
          </Campo>
          <Campo etiqueta="Pabellón">
            <select className="select" value={cupo.pabellon} onChange={(e) => poner({ pabellon: e.target.value, bloque: bloqueDesdePabellon(e.target.value, cupo.bloque) })}>
              {[...new Set([...PABELLONES, cupo.pabellon])].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Bloque">
            <input className="input font-mono" autoComplete="off" spellCheck={false} value={cupo.bloque} onChange={(e) => poner({ bloque: e.target.value.trim().toUpperCase() })} />
          </Campo>
          <Campo etiqueta="Especialidad">
            <select className="select" value={cupo.especialidad} onChange={(e) => poner({ especialidad: e.target.value })}>
              {ESPECIALIDADES_LAB.map((e) => (
                <option key={e.codigo} value={e.codigo}>
                  {e.etiqueta}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Duración (min)">
            <input className="input font-mono" type="number" min={1} step={5} value={cupo.duracion} onChange={(e) => poner({ duracion: Math.max(1, Math.round(Number(e.target.value) || 0)) })} />
          </Campo>
          <Campo etiqueta="Procedimiento" ancho>
            <input className="input" autoComplete="off" value={cupo.procedimiento} onChange={(e) => poner({ procedimiento: e.target.value })} />
          </Campo>
          <Campo etiqueta="Indicaciones del guion" ancho>
            <textarea className="textarea" rows={2} value={cupo.indicaciones} onChange={(e) => poner({ indicaciones: e.target.value })} />
          </Campo>
          {children}
        </div>
        <button type="button" className="btn btn--sm btn--quiet self-start" onClick={onRestablecer}>
          <RotateCcw size={13} aria-hidden />
          Volver a los valores por defecto
        </button>
      </div>
    </details>
  )
}
