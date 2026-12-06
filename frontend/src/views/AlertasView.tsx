import { useEffect, useMemo, useState } from 'react'
import { BellRing, CheckCircle2, PanelRightOpen, PhoneIncoming, Repeat2, ShieldAlert, Ban, ShieldCheck, CircleCheck } from 'lucide-react'
import { useNav } from '../app/nav'
import { useStore } from '../data/store'
import { Chip, TIPO_ALERTA } from '../components/Estado'
import { Confirm, useNow, useToast } from '../components/ui'
import { resolverAlerta } from '../data/actions'
import { mantenerOriginal, revisarIncierto } from '../data/sim'
import { fechaHora, fechaLarga, horaDe } from '../data/format'
import type { Alerta } from '../data/types'

function hace(iso: string, now: number) {
  const s = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'recién'
  const m = Math.floor(s / 60)
  if (m < 60) return `hace ${m} min`
  const h = Math.floor(m / 60)
  if (h < 24) return `hace ${h} h`
  return fechaHora(iso)
}

const DECISION: Record<NonNullable<Alerta['decision']>, string> = {
  mantener: 'Mantener la cirugía',
  suspender: 'Suspender la cirugía',
  devolucion: 'Devolución de llamada registrada',
  resuelta: 'Resuelta',
}

export function AlertasView() {
  const { foco, abrirFila, ir } = useNav()
  const alertas = useStore((s) => s.alertas)
  const filas = useStore((s) => s.filas)
  const intentos = useStore((s) => s.intentos)
  const reemplazos = useStore((s) => s.reemplazos)
  const now = useNow(15000)
  const toast = useToast()
  const [tab, setTab] = useState<'abiertas' | 'resueltas'>('abiertas')
  const [sel, setSel] = useState<string | null>(foco.alerta ?? null)
  const [nota, setNota] = useState('')
  const [confirm, setConfirm] = useState<null | 'suspender'>(null)
  const [verConv, setVerConv] = useState(false)

  const lista = useMemo(() => {
    const vivas = alertas.filter((a) => filas.some((f) => f.id === a.filaId))
    const l = vivas.filter((a) => (tab === 'abiertas' ? a.estado === 'abierta' : a.estado === 'resuelta'))
    return l.sort((a, b) => (a.prioridad !== b.prioridad ? (a.prioridad === 'urgente' ? -1 : 1) : b.creada.localeCompare(a.creada)))
  }, [alertas, filas, tab])
  const abiertas = alertas.filter((a) => a.estado === 'abierta' && filas.some((f) => f.id === a.filaId)).length
  const resueltas = alertas.filter((a) => a.estado === 'resuelta' && filas.some((f) => f.id === a.filaId)).length
  const urgentes = alertas.filter((a) => a.estado === 'abierta' && a.prioridad === 'urgente').length

  useEffect(() => {
    if (foco.alerta) {
      const a = alertas.find((x) => x.id === foco.alerta)
      if (a) {
        setTab(a.estado === 'abierta' ? 'abiertas' : 'resueltas')
        setSel(a.id)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foco.alerta])

  useEffect(() => {
    if (!lista.some((a) => a.id === sel)) setSel(lista[0]?.id ?? null)
  }, [lista, sel])

  useEffect(() => {
    setNota('')
    setVerConv(false)
  }, [sel])

  const a = alertas.find((x) => x.id === sel) ?? null
  const f = a ? filas.find((x) => x.id === a.filaId) : null
  const intento = a?.intentoId ? intentos.find((i) => i.id === a.intentoId) : null
  const caso = f ? reemplazos.find((r) => r.filaId === f.id && !['ratificado', 'cerrado_original'].includes(r.estado)) : null

  const decidir = (d: NonNullable<Alerta['decision']>) => {
    if (!a) return
    resolverAlerta(a.id, d, nota.trim())
    const msg: Record<string, string> = {
      mantener: 'Decisión registrada: se mantiene la cirugía.',
      suspender: 'Cirugía suspendida. El cupo quedó en riesgo y se abrió la búsqueda de reemplazo.',
      devolucion: 'Devolución de llamada registrada.',
      resuelta: 'Alerta resuelta.',
    }
    toast(msg[d], d === 'suspender' ? { tone: 'ok', action: { label: 'Ver candidatos', run: () => ir('reemplazos') } } : { tone: 'ok' })
  }

  return (
    <div className="page page--fill">
      <header className="page-head">
        <div className="page-head__title">
          <h1>Alertas</h1>
          <p className="page-head__meta">Lo que el agente no puede resolver solo. Coordinación revisa la evidencia y decide.</p>
        </div>
      </header>

      {urgentes > 0 && tab === 'abiertas' && (
        <div className="banner banner--bad" role="alert">
          <ShieldAlert size={18} aria-hidden />
          <span className="banner__text">
            <strong>{urgentes === 1 ? '1 alerta urgente' : `${urgentes} alertas urgentes`}.</strong> Revisión humana prioritaria: el guion automático se cortó.
          </span>
        </div>
      )}

      <div className="inbox">
        <aside className="inbox__list" aria-label="Lista de alertas">
          <div className="inbox__tabs">
            <div className="seg" role="tablist" aria-label="Estado de las alertas">
              <button role="tab" aria-selected={tab === 'abiertas'} aria-pressed={tab === 'abiertas'} onClick={() => setTab('abiertas')}>
                Abiertas <span className="badge">{abiertas}</span>
              </button>
              <button role="tab" aria-selected={tab === 'resueltas'} aria-pressed={tab === 'resueltas'} onClick={() => setTab('resueltas')}>
                Resueltas <span className="badge">{resueltas}</span>
              </button>
            </div>
          </div>
          {lista.length === 0 ? (
            <div className="empty" style={{ padding: 'var(--s-7) var(--s-4)' }}>
              <span className="empty__icon">{tab === 'abiertas' ? <ShieldCheck size={26} aria-hidden /> : <BellRing size={26} aria-hidden />}</span>
              <h3>{tab === 'abiertas' ? 'Sin alertas abiertas' : 'Aún no hay alertas resueltas'}</h3>
              <p style={{ fontSize: 'var(--t-small)' }}>{tab === 'abiertas' ? 'Cuando una llamada detecte algo que necesita una persona, aparecerá aquí con su evidencia.' : 'Las decisiones que tomes quedarán aquí y en el historial.'}</p>
            </div>
          ) : (
            <ul className="inbox__items">
              {lista.map((x) => {
                const fx = filas.find((y) => y.id === x.filaId)
                const t = TIPO_ALERTA[x.tipo]
                return (
                  <li key={x.id}>
                    <button className={`inbox__item${x.id === sel ? ' is-active' : ''}${x.prioridad === 'urgente' ? ' is-urgent' : ''}`} onClick={() => setSel(x.id)} aria-current={x.id === sel ? 'true' : undefined}>
                      <span className="inbox__row">
                        <Chip tono={t.tono} icon={t.icon}>
                          {t.label}
                        </Chip>
                        <span className="inbox__time">{hace(x.creada, now)}</span>
                      </span>
                      <span className="inbox__name">{fx?.paciente}</span>
                      <span className="inbox__meta">
                        {fx?.pabellon} · {fx?.hora} · {fx?.especialidad}
                      </span>
                      <span className="inbox__motivo">{x.motivo}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </aside>

        <section className="inbox__detail" aria-label="Detalle de la alerta">
          {!a || !f ? (
            <div className="empty">
              <span className="empty__icon">
                <BellRing size={26} aria-hidden />
              </span>
              <h3>Elige una alerta</h3>
              <p>Verás el motivo, la cita textual de la llamada y las decisiones posibles.</p>
            </div>
          ) : (
            <>
              <div className="detail__head">
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8, minWidth: 0 }}>
                  <Chip tono={TIPO_ALERTA[a.tipo].tono} icon={TIPO_ALERTA[a.tipo].icon}>
                    {TIPO_ALERTA[a.tipo].label}
                    {a.prioridad === 'urgente' ? ' · urgente' : ''}
                  </Chip>
                  <h2 className="detail__title">{f.paciente}</h2>
                  <p className="muted">
                    {fechaLarga(f.fecha)} · {f.hora} · {f.pabellon} · {f.especialidad}
                  </p>
                </div>
                <button className="btn" onClick={() => abrirFila(f.id)}>
                  <PanelRightOpen size={16} aria-hidden /> Ver cirugía
                </button>
              </div>

              <div className="detail__body">
                <div>
                  <div className="eyebrow">Motivo</div>
                  <p className="detail__motivo">{a.motivo}</p>
                  <p className="muted" style={{ fontSize: 'var(--t-small)', marginTop: 4 }}>
                    Detectada a las {horaDe(a.creada)}
                    {intento ? ` en la llamada de ${intento.proposito === 'confirmacion' ? 'confirmación' : intento.proposito} (intento ${intento.numero})` : ''}.
                  </p>
                </div>

                {a.cita && (
                  <blockquote className={`quote${a.prioridad === 'urgente' || a.tipo === 'alerta' ? ' quote--bad' : ''}`}>
                    “{a.cita}”<cite>Cita textual de {f.paciente.split(' ')[0]} en la llamada</cite>
                  </blockquote>
                )}

                {intento && intento.transcripcion.length > 0 && (
                  <div>
                    <button className="link-btn" aria-expanded={verConv} onClick={() => setVerConv((v) => !v)}>
                      {verConv ? 'Ocultar la conversación' : 'Ver la conversación completa'}
                    </button>
                    {verConv && (
                      <div className="transcript" style={{ marginTop: 'var(--s-3)' }}>
                        {intento.transcripcion.map((l, k) => (
                          <div key={k} className={`bubble bubble--${l.quien}`} style={{ animation: 'none' }}>
                            <span className="bubble__who">{l.quien === 'agente' ? 'Agente' : intento.destinatario.split(' ')[0]}</span>
                            {l.texto}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {a.estado === 'resuelta' ? (
                  <div className="decision decision--done">
                    <CheckCircle2 size={20} aria-hidden />
                    <div>
                      <strong>{a.decision ? DECISION[a.decision] : 'Resuelta'}</strong>
                      <p className="muted" style={{ fontSize: 'var(--t-small)' }}>
                        Coordinación · {a.resuelta ? fechaHora(a.resuelta) : ''}
                        {a.nota ? ` · ${a.nota}` : ''}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="decision">
                    <h3>¿Qué decide coordinación?</h3>
                    {a.tipo === 'incierto' ? (
                      <>
                        <p className="muted">No se sabe si la llamada llegó a salir. Comprueba antes de volver a marcar para no llamar dos veces a la misma persona.</p>
                        <div className="decision__actions">
                          <button className="btn btn--primary" onClick={() => a.intentoId && (revisarIncierto(a.intentoId), toast('Intento revisado. Ya se puede volver a llamar.', { tone: 'ok' }))}>
                            <CircleCheck size={16} aria-hidden /> Marcar como revisado
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <label className="field">
                          <span className="field__label">Nota para el historial (opcional)</span>
                          <textarea className="textarea" rows={2} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Por ejemplo: anestesia indica suspender el anticoagulante hoy; se mantiene." />
                        </label>
                        <div className="decision__actions">
                          {(a.tipo === 'posterga' || a.tipo === 'no_confirmada') && caso && (
                            <button className="btn btn--primary" onClick={() => ir('reemplazos', { reemplazo: caso.id })}>
                              <Repeat2 size={16} aria-hidden /> Buscar reemplazo
                            </button>
                          )}
                          {(a.tipo === 'posterga' || a.tipo === 'no_confirmada') && caso && !caso.aprobado ? (
                            <button
                              className="btn"
                              onClick={() => {
                                const r = mantenerOriginal(caso.id)
                                toast(r.mensaje, { tone: r.ok ? 'ok' : 'bad' })
                              }}
                            >
                              <CheckCircle2 size={16} aria-hidden /> El paciente recupera su hora
                            </button>
                          ) : (
                            a.tipo !== 'original_reaparece' && (
                              <button className={`btn${a.tipo === 'posterga' || a.tipo === 'no_confirmada' ? '' : ' btn--primary'}`} onClick={() => decidir('mantener')}>
                                <CheckCircle2 size={16} aria-hidden /> Mantener cirugía
                              </button>
                            )
                          )}
                          {a.tipo !== 'original_reaparece' && f.estadoCirugia === 'programada' && (
                            <button className="btn btn--danger" onClick={() => setConfirm('suspender')}>
                              <Ban size={16} aria-hidden /> Suspender cirugía
                            </button>
                          )}
                          <button className="btn" onClick={() => decidir('devolucion')}>
                            <PhoneIncoming size={16} aria-hidden /> Registrar devolución de llamada
                          </button>
                          {a.tipo === 'original_reaparece' && (
                            <button className="btn btn--primary" onClick={() => decidir('resuelta')}>
                              <CircleCheck size={16} aria-hidden /> Marcar como resuelta
                            </button>
                          )}
                        </div>
                        <p className="muted" style={{ fontSize: 'var(--t-label)' }}>
                          El agente no suspende ni asigna: la decisión queda registrada a nombre de coordinación.
                        </p>
                      </>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {confirm === 'suspender' && a && f && (
        <Confirm title={`¿Suspender la cirugía de ${f.paciente}?`} confirm="Suspender cirugía" danger onClose={() => setConfirm(null)} onConfirm={() => decidir('suspender')}>
          <p>
            El cupo de las {f.hora} en {f.pabellon} queda en riesgo y se abre la búsqueda de reemplazo. {f.paciente.split(' ')[0]} queda registrado para reagendar.
          </p>
        </Confirm>
      )}
    </div>
  )
}
