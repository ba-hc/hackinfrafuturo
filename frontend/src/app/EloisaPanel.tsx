import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Ban,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleCheck,
  CircleHelp,
  ClipboardList,
  FileText,
  Flag,
  FlaskConical,
  Hourglass,
  IdCard,
  Megaphone,
  Phone,
  PhoneCall,
  PhoneForwarded,
  PhoneIncoming,
  Pill,
  Repeat2,
  ShieldCheck,
  Table2,
  TriangleAlert,
  Undo2,
  UserRoundCheck,
  UtensilsCrossed,
  X,
} from 'lucide-react'
import { useNav, type PanelTab } from './nav'
import { useStore } from '../data/store'
import { Chip, EstadoFila, SONDEO, TIPO_ALERTA } from '../components/Estado'
import { Confirm, useNow, useToast } from '../components/ui'
import { elegibilidad, marcarEnRiesgo, resolverAlerta, suspenderCirugia } from '../data/actions'
import { aprobarReemplazo, avisarCambio, llamar, mantenerOriginal, ofrecerReserva, revisarIncierto, sondear } from '../data/sim'
import { guionConfirmacion } from '../data/guion'
import { fechaCorta, fechaHora, fechaLarga, horaDe, nombreCorto, plural } from '../data/format'
import { validarFila, type Problema } from '../data/validation'
import type { Alerta, Candidato, Fila, Intento, Reemplazo } from '../data/types'

type Tono = 'ok' | 'warn' | 'bad' | 'info' | 'idle' | 'severe' | 'polling'
type Paso = 'idle' | 'active' | 'done' | 'warn' | 'bad'

const ABIERTO = (r: Reemplazo) => !['ratificado', 'cerrado_original'].includes(r.estado)
const EN_LINEA = (i: Intento) => i.estado === 'marcando' || i.estado === 'en_curso'

const PROPOSITO: Record<Intento['proposito'], string> = {
  confirmacion: 'Confirmación',
  sondeo: 'Sondeo',
  citacion: 'Citación',
  aviso_cambio: 'Aviso de cambio',
}

const RESULTADO: Record<string, { label: string; tono: Tono }> = {
  confirma: { label: 'Confirma', tono: 'ok' },
  posterga: { label: 'Posterga', tono: 'warn' },
  rechaza: { label: 'Rechaza o duda', tono: 'bad' },
  ocupado: { label: 'Ocupado', tono: 'idle' },
  no_contesta: { label: 'Sin respuesta', tono: 'idle' },
  corte: { label: 'Se cortó', tono: 'idle' },
  alerta: { label: 'Requiere revisión', tono: 'warn' },
  riesgo_grave: { label: 'Revisión prioritaria', tono: 'severe' },
  disponible: { label: 'Disponible', tono: 'ok' },
  condicion: { label: 'Con condición', tono: 'warn' },
  no_disponible: { label: 'No disponible', tono: 'bad' },
  declina: { label: 'Declina', tono: 'bad' },
  informado: { label: 'Informado', tono: 'info' },
}

const DECISION: Record<NonNullable<Alerta['decision']>, string> = {
  mantener: 'Se mantiene',
  suspender: 'Suspendida',
  devolucion: 'Devolución registrada',
  resuelta: 'Resuelta',
}

const CAUSA: Record<Reemplazo['causa'], string> = {
  posterga: 'Postergó',
  suspension: 'Suspendida',
  no_confirmada: 'Sin confirmar al corte',
}

const ESTADO_CASO: Record<Reemplazo['estado'], { label: string; tono: Tono }> = {
  buscando: { label: 'Por sondear', tono: 'info' },
  sondeando: { label: 'Sondeando', tono: 'polling' },
  decidir: { label: 'Listo para decidir', tono: 'warn' },
  citando: { label: 'Citando', tono: 'info' },
  agotado: { label: 'Sin suplentes', tono: 'bad' },
  ratificado: { label: 'Reasignado', tono: 'ok' },
  cerrado_original: { label: 'Recupera el original', tono: 'info' },
}

const mmss = (seg: number) => `${String(Math.floor(seg / 60)).padStart(2, '0')}:${String(seg % 60).padStart(2, '0')}`

function hace(iso: string, now: number) {
  const s = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'recién'
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} h`
  return fechaHora(iso)
}

const porPrioridad = (a: Alerta, b: Alerta) => (a.prioridad !== b.prioridad ? (a.prioridad === 'urgente' ? -1 : 1) : b.creada.localeCompare(a.creada))

// ---------- Piezas pequeñas ----------

function Disclosure({ titulo, children }: { titulo: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <section>
      <button className="disclosure" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
        <span style={{ fontWeight: 500 }}>{titulo}</span>
        <ChevronDown size={18} aria-hidden style={{ transform: open ? 'rotate(180deg)' : undefined }} />
      </button>
      {open && <div id={id}>{children}</div>}
    </section>
  )
}

function Transcripcion({ intento }: { intento: Intento }) {
  const nombre = intento.destinatario.split(' ')[0]
  return (
    <div className="transcript">
      {intento.transcripcion.map((l, k) => (
        <div key={k} className={`bubble bubble--${l.quien}`} style={{ animation: 'none' }}>
          <span className="bubble__who">{l.quien === 'agente' ? 'Eloísa' : nombre}</span>
          {l.texto}
        </div>
      ))}
    </div>
  )
}

function VerTranscripcion({ intento }: { intento: Intento }) {
  const [open, setOpen] = useState(false)
  if (!intento.transcripcion.length) return null
  return (
    <div>
      <button className="link-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? 'Ocultar transcripción' : 'Ver transcripción'}
      </button>
      {open && <Transcripcion intento={intento} />}
    </div>
  )
}

/** Llamada en curso: barras de voz, cronómetro y la conversación mientras ocurre. */
function LlamadaEnVivo({ intento }: { intento: Intento }) {
  const now = useNow(1000)
  const seg = Math.max(0, Math.floor((now - new Date(intento.inicio ?? intento.previsto).getTime()) / 1000))
  const nombre = intento.destinatario.split(' ')[0]
  return (
    <section className="eloisa-evidence" aria-label="Llamada en curso">
      <div className="live__head">
        <span className="voice-bars" data-active="true" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
        <strong style={{ flex: 1, minWidth: 0 }}>{intento.estado === 'marcando' ? 'Marcando…' : 'Eloísa en llamada'}</strong>
        <span className="live__time mono tnum" aria-hidden="true">
          {mmss(seg)}
        </span>
      </div>
      <div className="panel-subject__meta" style={{ marginTop: 0 }}>
        {PROPOSITO[intento.proposito]} · {intento.destinatario} · intento <span className="mono">{intento.numero}</span>
      </div>
      <div className="transcript" aria-live="polite">
        {intento.transcripcion.map((l, i) => (
          <div key={i} className={`bubble bubble--${l.quien}`}>
            <span className="bubble__who">{l.quien === 'agente' ? 'Eloísa' : nombre}</span>
            {l.texto}
          </div>
        ))}
        <div className="typing" aria-hidden>
          <i />
          <i />
          <i />
        </div>
      </div>
    </section>
  )
}

const ICONO_PASO = [Table2, FileText, Phone, ClipboardList, Flag]
const NOMBRE_PASO = ['Tabla', 'Guion', 'Llamada', 'Captura', 'Cierre']
const TEXTO_PASO: Record<Paso, string> = { idle: 'pendiente', active: 'en curso', done: 'listo', warn: 'requiere atención', bad: 'suspendida' }

function Pipeline({ pasos }: { pasos: Paso[] }) {
  return (
    <ol className="pipeline" aria-label="Avance de Eloísa">
      {pasos.map((p, i) => {
        const Icon = p === 'done' ? Check : p === 'warn' ? TriangleAlert : p === 'bad' ? X : ICONO_PASO[i]
        return (
          <li key={i} className="pipeline__step" data-state={p} aria-current={p === 'active' ? 'step' : undefined} aria-label={`${NOMBRE_PASO[i]}: ${TEXTO_PASO[p]}`}>
            <span className="pipeline__node" aria-hidden>
              <Icon />
            </span>
            <span className="pipeline__label" aria-hidden>
              {NOMBRE_PASO[i]}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function Captura({ ultima }: { ultima: Intento }) {
  const d = ultima.datos!
  const items: { label: string; icon: ReactNode; value: string; state: 'ok' | 'warn' | 'pending'; wide?: boolean }[] = [
    { label: 'Identidad', icon: <IdCard aria-hidden />, value: d.identidad ? 'OK (2 datos)' : 'Sin verificar', state: d.identidad ? 'ok' : 'warn' },
  ]
  if (d.asistencia) items.push({ label: 'Asistencia', icon: <CalendarCheck aria-hidden />, value: d.asistencia, state: /^asistir/i.test(d.asistencia) ? 'ok' : 'warn' })
  if (d.ayuno) items.push({ label: 'Ayuno', icon: <UtensilsCrossed aria-hidden />, value: d.ayuno, state: /repite/i.test(d.ayuno) ? 'ok' : 'warn' })
  if (d.examenes) items.push({ label: 'Exámenes', icon: <FlaskConical aria-hidden />, value: d.examenes, state: /no consultado/i.test(d.examenes) ? 'pending' : 'ok' })
  if (d.medicamentos) items.push({ label: 'Fármacos', icon: <Pill aria-hidden />, value: d.medicamentos, state: ultima.resultado === 'alerta' ? 'warn' : 'ok', wide: true })
  return (
    <section aria-label="Lo que registró Eloísa" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s-2)' }}>
      <div className="section-title">
        <h3>Captura</h3>
        <span className="muted" style={{ fontSize: 'var(--t-small)' }} title="Datos reportados por la persona. No reemplazan una validación clínica.">
          Reportado · <span className="mono">{horaDe(ultima.fin ?? ultima.previsto)}</span>
        </span>
      </div>
      <div className="capture-grid">
        {items.map((it) => (
          <div key={it.label} className={`capture-item${it.wide && items.length % 2 === 1 ? ' capture-item--wide' : ''}`} data-state={it.state}>
            <span className="capture-item__label">
              {it.icon}
              {it.label}
            </span>
            <span className="capture-item__value">{it.value}</span>
          </div>
        ))}
      </div>
      <VerTranscripcion intento={ultima} />
    </section>
  )
}

// ---------- Decisión sobre una alerta ----------

function DecisionAlerta({ a, f, caso, intento, onBuscarReemplazo }: { a: Alerta; f: Fila; caso: Reemplazo | undefined; intento: Intento | undefined; onBuscarReemplazo: () => void }) {
  const toast = useToast()
  const tituloId = useId()
  const [nota, setNota] = useState('')
  const [confirmar, setConfirmar] = useState(false)
  const t = TIPO_ALERTA[a.tipo]
  const conCaso = (a.tipo === 'posterga' || a.tipo === 'no_confirmada') && !!caso
  const puedeSuspender = a.tipo !== 'original_reaparece' && f.estadoCirugia === 'programada'

  const decidir = (d: NonNullable<Alerta['decision']>) => {
    resolverAlerta(a.id, d, nota.trim())
    const msg: Record<string, string> = {
      mantener: 'Se mantiene la cirugía.',
      suspender: 'Cirugía suspendida. Se abrió la búsqueda de reemplazo.',
      devolucion: 'Devolución de llamada registrada.',
      resuelta: 'Alerta resuelta.',
    }
    toast(msg[d], { tone: 'ok' })
  }

  return (
    <>
      <section className="eloisa-evidence" aria-label="Lo que detectó Eloísa">
        <div className="section-title">
          <Chip tono={t.tono} icon={t.icon}>
            {t.label}
            {a.prioridad === 'urgente' ? ' · urgente' : ''}
          </Chip>
          <span className="mono muted" style={{ fontSize: 'var(--t-small)' }}>
            {horaDe(a.creada)}
          </span>
        </div>
        <p style={{ fontWeight: 500 }}>{a.motivo}</p>
        {a.cita && (
          <blockquote className={`quote${a.prioridad === 'urgente' || a.tipo === 'alerta' ? ' quote--bad' : ''}`}>
            “{a.cita}”<cite>Cita textual</cite>
          </blockquote>
        )}
        {intento && <VerTranscripcion intento={intento} />}
      </section>

      <section className="decision-box" aria-labelledby={tituloId}>
        <div className="decision-box__head">
          <h3 className="decision-box__title" id={tituloId}>
            Decisión de coordinación
          </h3>
        </div>
        {a.tipo === 'incierto' ? (
          <div className="decision-box__actions">
            <button
              className="btn btn--primary"
              title="Comprueba que la llamada no salió antes de volver a marcar"
              onClick={() => {
                if (!a.intentoId) return
                revisarIncierto(a.intentoId)
                toast('Intento revisado. Ya se puede volver a llamar.', { tone: 'ok' })
              }}
            >
              <CircleCheck size={16} aria-hidden /> Marcar revisado
            </button>
          </div>
        ) : (
          <>
            <input className="input" value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Nota (opcional)" aria-label="Nota para el historial" />
            <div className="decision-box__actions">
              {a.tipo === 'original_reaparece' && (
                <button className="btn btn--primary" onClick={() => decidir('resuelta')}>
                  <CircleCheck size={16} aria-hidden /> Marcar resuelta
                </button>
              )}
              {conCaso && (
                <button className="btn btn--primary" onClick={onBuscarReemplazo}>
                  <Repeat2 size={16} aria-hidden /> Buscar reemplazo
                </button>
              )}
              {conCaso && caso && !caso.aprobado ? (
                <button
                  className="btn"
                  onClick={() => {
                    const r = mantenerOriginal(caso.id)
                    toast(r.mensaje, { tone: r.ok ? 'ok' : 'bad' })
                  }}
                >
                  <Undo2 size={16} aria-hidden /> Recupera su hora
                </button>
              ) : (
                a.tipo !== 'original_reaparece' && (
                  <button className={`btn${conCaso ? '' : ' btn--primary'}`} onClick={() => decidir('mantener')}>
                    <CheckCircle2 size={16} aria-hidden /> Mantener
                  </button>
                )
              )}
              {puedeSuspender && (
                <button className="btn btn--danger" onClick={() => setConfirmar(true)}>
                  <Ban size={16} aria-hidden /> Suspender
                </button>
              )}
              <button className="btn" onClick={() => decidir('devolucion')} title="Registrar devolución de llamada">
                <PhoneIncoming size={16} aria-hidden /> Devolución
              </button>
            </div>
          </>
        )}
      </section>

      {confirmar && (
        <Confirm title={`¿Suspender la cirugía de ${f.paciente}?`} confirm="Suspender cirugía" danger onClose={() => setConfirmar(false)} onConfirm={() => decidir('suspender')}>
          <p>
            El cupo de las {f.hora} en {f.pabellon} queda en riesgo y se abre la búsqueda de reemplazo. {nombreCorto(f.paciente)} queda para reagendar.
          </p>
        </Confirm>
      )}
    </>
  )
}

// ---------- Reemplazo del cupo, en línea ----------

function ReemplazoInline({ r, f, llamada }: { r: Reemplazo; f: Fila; llamada: Intento | undefined }) {
  const state = useStore((s) => s)
  const toast = useToast()
  const now = useNow(1000)
  const minuto = now - (now % 60000)
  const tituloId = useId()
  const [elegido, setElegido] = useState<string | null>(null)
  const [suplentes, setSuplentes] = useState<string[]>([])
  const [confirmar, setConfirmar] = useState(false)

  const eleg = useMemo(() => elegibilidad(f, state, minuto), [f, state, minuto])
  const respuestaDe = (c: Candidato) => r.respuestas[c.id] ?? 'pendiente'
  const disponibles = eleg.elegibles.filter((c) => ['disponible', 'condicion'].includes(respuestaDe(c)))
  const porConsultar = eleg.elegibles.filter((c) => ['pendiente', 'sin_contacto'].includes(respuestaDe(c))).length
  const nombre = (id: string | null) => state.candidatos.find((c) => c.id === id)?.nombre ?? '—'
  const est = ESTADO_CASO[r.estado]

  const toggleSuplente = (id: string) => setSuplentes((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  const moverSuplente = (id: string, d: -1 | 1) =>
    setSuplentes((s) => {
      const i = s.indexOf(id)
      const j = i + d
      if (i < 0 || j < 0 || j >= s.length) return s
      const c = [...s]
      ;[c[i], c[j]] = [c[j], c[i]]
      return c
    })

  const cadena = [r.aprobado, ...r.suplentes].filter((v, i, arr): v is string => !!v && arr.indexOf(v) === i)
  const quedan = r.citacionVence ? Math.max(0, Math.ceil((new Date(r.citacionVence).getTime() - now) / 1000)) : null

  return (
    <section aria-labelledby={tituloId} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s-3)' }}>
      <div className="section-title">
        <h3 id={tituloId}>Reemplazo</h3>
        <Chip tono={est.tono}>{est.label}</Chip>
      </div>

      <div className="original">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600 }}>{r.original.paciente}</div>
          <div className="muted" style={{ fontSize: 'var(--t-small)' }}>
            Original · {CAUSA[r.causa]}
          </div>
        </div>
        <button
          className="btn btn--sm"
          title={r.aprobado ? 'Tras aprobar, el original no desplaza al reemplazo: se deriva a coordinación' : 'Si el paciente confirma o revierte su postergación'}
          onClick={() => {
            const res = mantenerOriginal(r.id)
            toast(res.mensaje, { tone: res.ok ? 'ok' : 'bad' })
          }}
        >
          <Undo2 size={15} aria-hidden /> {r.aprobado ? 'El original volvió a llamar' : 'Original recupera hora'}
        </button>
      </div>

      {llamada && <LlamadaEnVivo intento={llamada} />}

      {(r.estado === 'citando' || r.estado === 'ratificado' || r.estado === 'agotado') && (
        <section className="eloisa-evidence" aria-label="Citación">
          <div className="live__head">
            <span style={{ flex: 'none', color: r.estado === 'agotado' ? 'var(--eloisa-status-dropped)' : 'var(--eloisa-action)' }}>
              {r.estado === 'ratificado' ? <CircleCheck size={18} aria-hidden /> : r.estado === 'agotado' ? <X size={18} aria-hidden /> : <Hourglass size={18} aria-hidden />}
            </span>
            <strong style={{ flex: 1, minWidth: 0 }}>
              {r.estado === 'ratificado' ? `${nombre(r.ofertaActual)} confirmó` : r.estado === 'agotado' ? 'Suplentes agotados' : `Citando a ${nombre(r.ofertaActual)}`}
            </strong>
            {r.estado === 'citando' && quedan != null && (
              <span className="live__time mono tnum" title={`Plazo hasta las ${horaDe(r.citacionVence)}`}>
                {quedan} s
              </span>
            )}
          </div>
          {cadena.length > 0 && (
            <ol className="cadena" aria-label="Orden de citación" style={{ marginTop: 0 }}>
              {cadena.map((id) => (
                <li key={id} className={r.ofertasCerradas.includes(id) ? 'is-closed' : id === r.ofertaActual ? 'is-now' : ''}>
                  {nombre(id)}
                  {r.ofertasCerradas.includes(id) ? ' · cerrada' : id === r.ofertaActual ? (r.estado === 'ratificado' ? ' · confirmó' : ' · citando') : ' · en espera'}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {r.estado === 'agotado' && eleg.reserva.length > 0 && (
        <section className="decision-box" aria-label="Decisión de coordinación: reserva compatible">
          <div className="decision-box__head">
            <h3 className="decision-box__title">Decisión de coordinación</h3>
            <span className="muted" style={{ fontSize: 'var(--t-small)' }}>
              Reserva
            </span>
          </div>
          <ul className="cands">
            {eleg.reserva.map((c) => (
              <li key={c.id} className="cand" style={{ minHeight: 0 }}>
                <span className="cand__prio tnum">{c.prioridad}</span>
                <span className="cand__main">
                  <strong>{c.nombre}</strong>
                  <span className="muted mono">{c.duracion} min</span>
                </span>
                <button
                  className="btn btn--sm"
                  onClick={() => {
                    const res = ofrecerReserva(r.id, c.id)
                    toast(res.mensaje, { tone: res.ok ? 'ok' : 'bad' })
                  }}
                >
                  <PhoneForwarded size={15} aria-hidden /> Ofrecer cupo
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!r.aprobado && (
        <>
          <div className="section-title">
            <span className="muted" style={{ fontSize: 'var(--t-small)' }} title={`Misma especialidad y pabellón, caben en ${f.duracion} min, preparación vigente y aviso suficiente.`}>
              {plural(eleg.elegibles.length, 'elegible', 'elegibles')} por prioridad
            </span>
            <button
              className={`btn btn--sm${disponibles.length ? '' : ' btn--primary'}`}
              disabled={r.estado === 'sondeando' || porConsultar === 0}
              onClick={() => {
                const res = sondear(r.id)
                toast(res.mensaje, { tone: res.ok ? 'ok' : 'bad' })
              }}
            >
              <PhoneCall size={15} aria-hidden />
              {r.estado === 'sondeando' ? 'Sondeando…' : porConsultar ? `Sondear (${porConsultar})` : 'Todos consultados'}
            </button>
          </div>

          {eleg.elegibles.length === 0 ? (
            <p className="muted" style={{ fontSize: 'var(--t-small)' }}>
              Sin candidatos elegibles. Revisa los descartados o la lista de preparados.
            </p>
          ) : (
            <ul className="cands">
              {eleg.elegibles.map((c) => {
                const resp = respuestaDe(c)
                const s = SONDEO[resp]
                const puede = ['disponible', 'condicion'].includes(resp)
                const esElegido = elegido === c.id
                const esSuplente = suplentes.includes(c.id)
                return (
                  <li
                    key={c.id}
                    className={`cand${esElegido ? ' is-chosen' : ''}${esSuplente ? ' is-backup' : ''}`}
                    style={{ flexWrap: 'wrap', minHeight: 0, padding: 'var(--s-2) var(--s-3)' }}
                    title={`Preparación hasta ${fechaCorta(c.preparacionHasta)}${c.insumos ? ` · ${c.insumos}` : ''}`}
                  >
                    <span className="cand__prio tnum" aria-label={`Prioridad ${c.prioridad}`}>
                      {c.prioridad}
                    </span>
                    <span className="cand__main">
                      <strong>{c.nombre}</strong>
                      <span className="muted">
                        <span className="mono">{c.duracion ?? '—'}m</span>
                        {r.condiciones[c.id] && <span className="cand__cond"> · {r.condiciones[c.id]}</span>}
                      </span>
                    </span>
                    <Chip tono={s.tono} icon={s.icon}>
                      {s.label}
                    </Chip>
                    {puede && (
                      <span className="cand__actions">
                        <button className="btn btn--sm" aria-pressed={esElegido} onClick={() => (setElegido(esElegido ? null : c.id), setSuplentes((x) => x.filter((y) => y !== c.id)))}>
                          <UserRoundCheck size={15} aria-hidden /> {esElegido ? 'Elegido' : 'Elegir'}
                        </button>
                        <button className="btn btn--sm" disabled={esElegido} aria-pressed={esSuplente} onClick={() => toggleSuplente(c.id)}>
                          {esSuplente ? `Suplente ${suplentes.indexOf(c.id) + 1}` : 'Suplente'}
                        </button>
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          )}

          {(disponibles.length > 0 || elegido) && (
            <section className="decision-box" aria-label="Decisión de coordinación: aprobar reemplazo">
              <div className="decision-box__head">
                <h3 className="decision-box__title">Decisión de coordinación</h3>
                <span className="muted" style={{ fontSize: 'var(--t-small)' }}>
                  {plural(disponibles.length, 'disponible', 'disponibles')}
                </span>
              </div>
              <div>
                <span className="muted" style={{ fontSize: 'var(--t-small)' }}>
                  Reemplazo
                </span>
                <div style={{ fontWeight: 600 }}>{elegido ? nombre(elegido) : 'Elige uno de los disponibles'}</div>
              </div>
              {suplentes.length > 0 && (
                <div>
                  <span className="muted" style={{ fontSize: 'var(--t-small)' }}>
                    Suplentes, en orden
                  </span>
                  <ol className="sup-list">
                    {suplentes.map((id, i) => (
                      <li key={id}>
                        <span>
                          {i + 1}. {nombre(id)}
                        </span>
                        <span className="sup-list__btns">
                          <button className="btn btn--quiet btn--icon btn--sm" aria-label={`Subir a ${nombre(id)}`} disabled={i === 0} onClick={() => moverSuplente(id, -1)}>
                            <ArrowUp size={14} />
                          </button>
                          <button className="btn btn--quiet btn--icon btn--sm" aria-label={`Bajar a ${nombre(id)}`} disabled={i === suplentes.length - 1} onClick={() => moverSuplente(id, 1)}>
                            <ArrowDown size={14} />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
              <div className="decision-box__actions">
                <button className="btn btn--primary" disabled={!elegido} onClick={() => setConfirmar(true)}>
                  <CheckCircle2 size={16} aria-hidden /> Aprobar y citar
                </button>
              </div>
            </section>
          )}

          {eleg.reserva.length > 0 && (
            <p className="muted" style={{ fontSize: 'var(--t-small)' }}>
              <span className="mono">{eleg.reserva.length}</span> de reserva: se ofrecen si se agotan los suplentes.
            </p>
          )}
        </>
      )}

      {eleg.descartados.length > 0 && (
        <Disclosure titulo={`Descartados (${eleg.descartados.length})`}>
          <ul className="cands cands--off">
            {eleg.descartados.map(({ candidato: c, motivo }) => (
              <li key={c.id} className="cand" style={{ minHeight: 0, padding: 'var(--s-2) var(--s-3)' }}>
                <span className="cand__prio tnum">{c.prioridad}</span>
                <span className="cand__main">
                  <strong>{c.nombre}</strong>
                  <span className="cand__why">{motivo}</span>
                </span>
              </li>
            ))}
          </ul>
        </Disclosure>
      )}

      {confirmar && elegido && (
        <Confirm
          title="¿Aprobar el reemplazo?"
          confirm="Aprobar y citar"
          onClose={() => setConfirmar(false)}
          onConfirm={() => {
            const res = aprobarReemplazo(r.id, elegido, suplentes)
            toast(res.mensaje, { tone: res.ok ? 'ok' : 'bad' })
          }}
        >
          <p>
            Eloísa citará a <strong>{nombre(elegido)}</strong> el {fechaLarga(f.fecha).toLowerCase()} a las {f.hora} en {f.pabellon}.
            {suplentes.length > 0 && <> Si no confirma a tiempo, pasa a {suplentes.map(nombre).join(', luego a ')}.</>}
          </p>
          <p className="muted" style={{ fontSize: 'var(--t-small)' }}>
            Al confirmar, {r.original.paciente} recibe el aviso del cambio, sin datos clínicos, y queda para reagendar.
          </p>
        </Confirm>
      )}
    </section>
  )
}

// ---------- Ficha de la fila activa ----------

function FichaFila({ f }: { f: Fila }) {
  const state = useStore((s) => s)
  const toast = useToast()
  const [confirmSusp, setConfirmSusp] = useState(false)
  const reemplazoRef = useRef<HTMLDivElement>(null)

  const intentos = useMemo(() => state.intentos.filter((i) => i.filaId === f.id).reverse(), [state.intentos, f.id])
  const eventos = useMemo(() => state.eventos.filter((e) => e.filaId === f.id).reverse(), [state.eventos, f.id])
  const errores = useMemo(() => Object.values(validarFila(f, state.filas)).filter((p): p is Problema => p?.nivel === 'error'), [f, state.filas])
  const guion = useMemo(() => guionConfirmacion(f), [f])
  const alerta = state.alertas.filter((a) => a.filaId === f.id && a.estado === 'abierta').sort(porPrioridad)[0]
  const caso = state.reemplazos.find((r) => r.filaId === f.id && ABIERTO(r))
  const activo = intentos.find(EN_LINEA)
  const incierto = intentos.find((i) => i.estado === 'incierto')
  const ultima = intentos.find((i) => i.proposito === 'confirmacion' && i.estado === 'completado' && i.datos)
  const conErrores = errores.length > 0
  const cerrada = f.estadoCirugia !== 'programada'
  const puedeRiesgo = f.estadoCupo !== 'en_riesgo' && !cerrada && f.estadoCupo !== 'reasignado'
  const llamadaEnCaso = activo && activo.candidatoId && caso ? activo : undefined

  const pasos: Paso[] = [
    conErrores ? 'warn' : 'done',
    f.indicaciones && f.fecha && f.hora ? 'done' : activo ? 'active' : 'idle',
    activo ? 'active' : incierto || ['reintento', 'no_confirmada', 'revision'].includes(f.estadoContacto) ? 'warn' : intentos.some((i) => i.estado === 'completado' && !i.candidatoId) ? 'done' : 'idle',
    ['alerta', 'riesgo_grave', 'posterga', 'rechaza'].includes(f.estadoContacto) ? 'warn' : ultima?.datos ? 'done' : 'idle',
    f.estadoCirugia === 'suspendida' ? 'bad' : alerta || caso ? 'warn' : f.estadoContacto === 'confirmada' || f.estadoCupo === 'reasignado' || f.estadoCirugia === 'realizada' ? 'done' : 'idle',
  ]

  const onLlamar = () => {
    const r = f.avisoCambio === 'pendiente' ? avisarCambio(f.id) : llamar(f.id)
    toast(r.mensaje, { tone: r.ok ? 'ok' : 'bad' })
  }

  return (
    <>
      <header className="panel-subject">
        <div style={{ minWidth: 0 }}>
          <h2 className="panel-subject__name" style={{ overflowWrap: 'anywhere' }}>
            {f.paciente || 'Sin paciente'}
          </h2>
          <p className="panel-subject__meta mono tnum">
            {f.hora || '--:--'} · {f.pabellon || 'Sin pabellón'} · {f.duracion ? `${f.duracion} min` : '—'} · {f.especialidad || '—'} · {f.telefono || 'Sin teléfono'}
          </p>
          {f.indicaciones && (
            <p className="panel-subject__meta" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={f.indicaciones}>
              Indicaciones: {f.indicaciones}
            </p>
          )}
          {f.original && <p className="panel-subject__meta">Reemplaza a {f.original.paciente}</p>}
        </div>
        <EstadoFila f={f} />
      </header>

      {conErrores && (
        <div className="banner banner--warn">
          <TriangleAlert size={18} aria-hidden />
          <span className="banner__text">
            {errores[0].mensaje}
            {errores.length > 1 && <span className="mono"> +{errores.length - 1}</span>}
          </span>
        </div>
      )}

      <Pipeline pasos={pasos} />

      {activo && !llamadaEnCaso && <LlamadaEnVivo intento={activo} />}

      {ultima && !activo && <Captura ultima={ultima} />}

      {incierto && alerta?.tipo !== 'incierto' && (
        <div className="banner banner--warn">
          <CircleHelp size={18} aria-hidden />
          <span className="banner__text">Llamada incierta: revisa antes de volver a marcar.</span>
          <button className="btn btn--sm" onClick={() => revisarIncierto(incierto.id)}>
            Marcar revisado
          </button>
        </div>
      )}

      {alerta && (
        <DecisionAlerta
          key={alerta.id}
          a={alerta}
          f={f}
          caso={caso}
          intento={alerta.intentoId ? intentos.find((i) => i.id === alerta.intentoId) : undefined}
          onBuscarReemplazo={() => {
            const el = reemplazoRef.current
            el?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
            el?.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true })
          }}
        />
      )}

      {caso && (
        <div ref={reemplazoRef}>
          <ReemplazoInline key={caso.id} r={caso} f={f} llamada={llamadaEnCaso} />
        </div>
      )}

      {!alerta && !caso && (
        <div className="decision-box__actions">
          <button
            className="btn btn--primary"
            disabled={!!activo || (f.avisoCambio !== 'pendiente' && (!!incierto || cerrada || conErrores))}
            title={conErrores ? 'Corrige los datos con error en la tabla' : undefined}
            onClick={onLlamar}
          >
            {f.avisoCambio === 'pendiente' ? <Megaphone size={16} aria-hidden /> : <Phone size={16} aria-hidden />}
            {f.avisoCambio === 'pendiente' ? 'Avisar cambio' : f.intentos > 0 ? 'Llamar de nuevo' : 'Llamar ahora'}
          </button>
          {puedeRiesgo && (
            <button className="btn btn--quiet" onClick={() => marcarEnRiesgo(f.id)}>
              <TriangleAlert size={16} aria-hidden /> En riesgo
            </button>
          )}
          {!cerrada && (
            <button className="btn btn--quiet" onClick={() => setConfirmSusp(true)}>
              <Ban size={16} aria-hidden /> Suspender
            </button>
          )}
        </div>
      )}

      <div>
        <Disclosure titulo={`Guion (${guion.length} pasos)`}>
          <ol className="script">
            {guion.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ol>
        </Disclosure>

        {intentos.length > 0 && (
          <Disclosure titulo={`Llamadas (${intentos.length})`}>
            <ol className="timeline timeline--mono">
              {intentos.map((i) => {
                const res = i.resultado ? RESULTADO[i.resultado] : null
                return (
                  <li key={i.id} className="timeline__item">
                    <span className="timeline__time">{horaDe(i.inicio ?? i.previsto)}</span>
                    <div className="timeline__body">
                      <div className="timeline__title">
                        <span>
                          {PROPOSITO[i.proposito]} · {i.proposito === 'confirmacion' ? `intento ${i.numero}` : nombreCorto(i.destinatario)}
                        </span>
                        {res && <Chip tono={res.tono}>{res.label}</Chip>}
                        {i.estado === 'incierto' && <Chip tono="warn">Incierto</Chip>}
                        {EN_LINEA(i) && <Chip tono="info">En línea</Chip>}
                      </div>
                      {i.estado === 'completado' && i !== ultima && <VerTranscripcion intento={i} />}
                    </div>
                  </li>
                )
              })}
            </ol>
            {f.estadoContacto === 'reintento' && f.proximoIntento && (
              <p className="muted" style={{ fontSize: 'var(--t-small)' }}>
                Próximo <span className="mono">{horaDe(f.proximoIntento)}</span> · corte <span className="mono">{state.config.corte}</span> · máx. <span className="mono">{state.config.maxIntentos}</span>
              </p>
            )}
          </Disclosure>
        )}

        <Disclosure titulo={`Actividad (${eventos.length})`}>
          {eventos.length === 0 ? (
            <p className="muted" style={{ fontSize: 'var(--t-small)' }}>
              Sin actividad.
            </p>
          ) : (
            <ol className="timeline timeline--mono">
              {eventos.map((e) => (
                <li key={e.id} className="timeline__item">
                  <span className="timeline__time">{horaDe(e.at)}</span>
                  <div className="timeline__body">
                    <div className="timeline__text" style={{ marginTop: 0 }}>
                      <span style={{ color: 'var(--ink)' }}>{e.actor}</span> {e.texto}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Disclosure>
      </div>

      {confirmSusp && (
        <Confirm
          title={`¿Suspender la cirugía de ${f.paciente}?`}
          confirm="Suspender cirugía"
          danger
          onClose={() => setConfirmSusp(false)}
          onConfirm={() => {
            suspenderCirugia(f.id, 'Decisión de coordinación')
            toast('Cirugía suspendida. Se abrió la búsqueda de reemplazo.', { tone: 'ok' })
          }}
        >
          <p>El cupo de las {f.hora} en {f.pabellon} queda en riesgo y se abre la búsqueda de reemplazo. El paciente queda para reagendar.</p>
        </Confirm>
      )}
    </>
  )
}

// ---------- Pestañas ----------

function TabVivo({ irAFila }: { irAFila: (id: string) => void }) {
  const { filaActiva, seleccionarFila } = useNav()
  const filas = useStore((s) => s.filas)
  const intentos = useStore((s) => s.intentos)
  const enLinea = useMemo(() => intentos.find((i) => i.filaId && EN_LINEA(i)), [intentos])
  const enLineaFila = enLinea?.filaId ?? null

  // En una ronda de llamadas, el panel pasa solo a la llamada siguiente mientras la persona siga
  // mirando la que el panel venía mostrando. Antes deja ver la captura de la que terminó.
  // Si eligió otra fila, no se la quitamos: queda el chip "En curso".
  const filaActivaRef = useRef(filaActiva)
  filaActivaRef.current = filaActiva
  const seguida = useRef<string | null>(null)
  useEffect(() => {
    if (!enLineaFila) return
    if (filaActivaRef.current === enLineaFila) {
      seguida.current = enLineaFila
      return
    }
    if (seguida.current === null || filaActivaRef.current !== seguida.current) return
    const t = setTimeout(() => {
      if (filaActivaRef.current !== seguida.current) return
      seguida.current = enLineaFila
      seleccionarFila(enLineaFila)
    }, 2500)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enLineaFila])

  const filaId = filaActiva ?? enLineaFila
  const f = filas.find((x) => x.id === filaId)
  const otra = enLinea && enLinea.filaId !== filaId ? filas.find((x) => x.id === enLinea.filaId) : undefined

  return (
    <>
      {otra && (
        <button className="chip chip--info" style={{ alignSelf: 'flex-start', cursor: 'pointer' }} onClick={() => irAFila(otra.id)}>
          <span className="eloisa-presence-dot" data-active="true" aria-hidden="true" />
          En curso: {nombreCorto(otra.paciente) || 'sin nombre'}
        </button>
      )}
      {f ? (
        <FichaFila key={f.id} f={f} />
      ) : (
        <div className="empty">
          <span className="empty__icon">
            <Phone size={26} aria-hidden />
          </span>
          <h3>Selecciona una fila para ver a Eloísa en vivo</h3>
        </div>
      )}
    </>
  )
}

function TabDecisiones({ irAFila }: { irAFila: (id: string) => void }) {
  const { filaActiva } = useNav()
  const alertas = useStore((s) => s.alertas)
  const filas = useStore((s) => s.filas)
  const now = useNow(15000)
  const [tab, setTab] = useState<'abiertas' | 'resueltas'>('abiertas')

  const vivas = useMemo(() => alertas.filter((a) => filas.some((f) => f.id === a.filaId)), [alertas, filas])
  const abiertas = vivas.filter((a) => a.estado === 'abierta').sort(porPrioridad)
  const resueltas = vivas.filter((a) => a.estado === 'resuelta').sort((a, b) => (b.resuelta ?? '').localeCompare(a.resuelta ?? ''))
  const lista = tab === 'abiertas' ? abiertas : resueltas

  return (
    <>
      <div className="seg" role="group" aria-label="Estado de las decisiones" style={{ alignSelf: 'flex-start' }}>
        <button aria-pressed={tab === 'abiertas'} onClick={() => setTab('abiertas')}>
          Abiertas <span className="mono">{abiertas.length}</span>
        </button>
        <button aria-pressed={tab === 'resueltas'} onClick={() => setTab('resueltas')}>
          Resueltas <span className="mono">{resueltas.length}</span>
        </button>
      </div>
      {lista.length === 0 ? (
        <div className="empty">
          <span className="empty__icon">
            <ShieldCheck size={26} aria-hidden />
          </span>
          <h3>{tab === 'abiertas' ? 'Nada pendiente' : 'Sin decisiones registradas'}</h3>
        </div>
      ) : (
        <ul className="inbox__items" style={{ padding: 0 }}>
          {lista.map((a) => {
            const fx = filas.find((y) => y.id === a.filaId)
            const t = TIPO_ALERTA[a.tipo]
            const activa = a.filaId === filaActiva
            return (
              <li key={a.id}>
                <button className={`inbox__item${activa ? ' is-active' : ''}${a.prioridad === 'urgente' && a.estado === 'abierta' ? ' is-urgent' : ''}`} aria-current={activa ? 'true' : undefined} onClick={() => irAFila(a.filaId)}>
                  <span className="inbox__row">
                    <Chip tono={t.tono} icon={t.icon}>
                      {t.label}
                    </Chip>
                    <span className="inbox__time">{hace(a.estado === 'resuelta' && a.resuelta ? a.resuelta : a.creada, now)}</span>
                  </span>
                  <span className="inbox__name">{fx?.paciente}</span>
                  <span className="inbox__meta mono tnum">
                    {fx?.hora} · {fx?.pabellon}
                  </span>
                  <span className="inbox__motivo">{a.estado === 'resuelta' && a.decision ? `${DECISION[a.decision]}${a.nota ? ` · ${a.nota}` : ''}` : a.motivo}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

function TabReemplazos({ irAFila }: { irAFila: (id: string) => void }) {
  const { filaActiva } = useNav()
  const reemplazos = useStore((s) => s.reemplazos)
  const filas = useStore((s) => s.filas)

  const { abiertos, cerrados } = useMemo(() => {
    const vivos = reemplazos.filter((r) => filas.some((f) => f.id === r.filaId))
    return { abiertos: vivos.filter(ABIERTO).reverse(), cerrados: vivos.filter((r) => !ABIERTO(r)).reverse() }
  }, [reemplazos, filas])

  const item = (r: Reemplazo) => {
    const fx = filas.find((y) => y.id === r.filaId)!
    const e = ESTADO_CASO[r.estado]
    const activa = r.filaId === filaActiva
    return (
      <li key={r.id}>
        <button className={`case${activa ? ' is-active' : ''}`} aria-current={activa ? 'true' : undefined} onClick={() => irAFila(r.filaId)}>
          <span className="case__time tnum">
            <strong>{fx.hora}</strong>
            <span>{fechaCorta(fx.fecha).slice(0, 5)}</span>
          </span>
          <span className="case__body">
            <span className="case__title">
              {fx.pabellon} · {fx.especialidad}
            </span>
            <span className="case__sub">
              {CAUSA[r.causa]} · {r.original.paciente}
            </span>
            <span className="case__foot">
              <Chip tono={e.tono}>{e.label}</Chip>
            </span>
          </span>
        </button>
      </li>
    )
  }

  return (
    <>
      {abiertos.length === 0 ? (
        <div className="empty">
          <span className="empty__icon">
            <ShieldCheck size={26} aria-hidden />
          </span>
          <h3>Ningún cupo en riesgo</h3>
        </div>
      ) : (
        <ul className="inbox__items" style={{ padding: 0 }}>
          {abiertos.map(item)}
        </ul>
      )}
      {cerrados.length > 0 && (
        <Disclosure titulo={`Resueltos (${cerrados.length})`}>
          <ul className="inbox__items" style={{ padding: 0 }}>
            {cerrados.map(item)}
          </ul>
        </Disclosure>
      )}
    </>
  )
}

// ---------- Panel ----------

const TABS: { k: PanelTab; label: string }[] = [
  { k: 'vivo', label: 'En vivo' },
  { k: 'decisiones', label: 'Decisiones' },
  { k: 'reemplazos', label: 'Reemplazos' },
]

/** Consola de Eloísa: mitad derecha del tablero. Muestra la fila activa y permite decidir sin cambiar de pantalla. */
export function EloisaPanel() {
  const { panelTab, setPanelTab, seleccionarFila, foco, fecha, setFecha } = useNav()
  const filas = useStore((s) => s.filas)
  const alertas = useStore((s) => s.alertas)
  const reemplazos = useStore((s) => s.reemplazos)
  const intentos = useStore((s) => s.intentos)
  const tabsRef = useRef<HTMLDivElement>(null)
  const uid = useId()

  const existe = (id: string) => filas.some((f) => f.id === id)
  const abiertas = alertas.filter((a) => a.estado === 'abierta' && existe(a.filaId))
  const urgentes = abiertas.some((a) => a.prioridad === 'urgente')
  const enRiesgo = reemplazos.filter((r) => ABIERTO(r) && existe(r.filaId)).length
  const enLinea = intentos.some((i) => i.filaId && EN_LINEA(i))

  /** Selecciona la fila en la tabla (cambiando de día si hace falta) y muestra su ficha. */
  const irAFila = (filaId: string) => {
    const fx = filas.find((f) => f.id === filaId)
    if (fx?.fecha && fx.fecha !== fecha) setFecha(fx.fecha)
    seleccionarFila(filaId)
    setPanelTab('vivo')
  }

  // Enlaces con foco (desde Jornada, avisos o rutas antiguas): abre la fila de esa alerta o reemplazo.
  useEffect(() => {
    const filaId = foco.alerta ? alertas.find((a) => a.id === foco.alerta)?.filaId : foco.reemplazo ? reemplazos.find((r) => r.id === foco.reemplazo)?.filaId : undefined
    if (filaId) irAFila(filaId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foco])

  const onKeyTabs = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const i = TABS.findIndex((t) => t.k === panelTab)
    const n = e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length
    setPanelTab(TABS[n].k)
    tabsRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[n]?.focus()
  }

  return (
    <aside className="eloisa-panel" aria-label="Consola de Eloísa">
      <div ref={tabsRef} className="panel-tabs" role="tablist" aria-label="Consola de Eloísa" onKeyDown={onKeyTabs}>
        {TABS.map((t) => (
          <button
            key={t.k}
            id={`${uid}-tab-${t.k}`}
            className="panel-tabs__tab"
            role="tab"
            aria-selected={panelTab === t.k}
            aria-controls={`${uid}-body`}
            tabIndex={panelTab === t.k ? 0 : -1}
            onClick={() => setPanelTab(t.k)}
          >
            {t.k === 'vivo' && enLinea && <span className="eloisa-presence-dot" data-active="true" aria-hidden="true" />}
            {t.label}
            {t.k === 'decisiones' && abiertas.length > 0 && <span className={`badge${urgentes ? ' badge--alert' : ''}`}>{abiertas.length}</span>}
            {t.k === 'reemplazos' && enRiesgo > 0 && <span className="badge">{enRiesgo}</span>}
          </button>
        ))}
      </div>
      <div className="panel-scroll" role="tabpanel" id={`${uid}-body`} aria-labelledby={`${uid}-tab-${panelTab}`}>
        {panelTab === 'vivo' && <TabVivo irAFila={irAFila} />}
        {panelTab === 'decisiones' && <TabDecisiones irAFila={irAFila} />}
        {panelTab === 'reemplazos' && <TabReemplazos irAFila={irAFila} />}
      </div>
    </aside>
  )
}
