import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, CheckCircle2, ChevronDown, CircleCheck, Clock, PanelRightOpen, PhoneCall, PhoneForwarded, Repeat2, Search, ShieldCheck, Undo2, UserRoundCheck, X, Hourglass } from 'lucide-react'
import { useNav } from '../app/nav'
import { useStore } from '../data/store'
import { Chip, SONDEO } from '../components/Estado'
import { Confirm, useNow, useToast } from '../components/ui'
import { elegibilidad } from '../data/actions'
import { aprobarReemplazo, mantenerOriginal, ofrecerReserva, sondear } from '../data/sim'
import { fechaCorta, fechaLarga, horaDe, horaFin, iniciales, plural } from '../data/format'
import type { Candidato, Reemplazo } from '../data/types'
import { EnVivo } from '../app/FilaDrawer'

const CAUSA: Record<Reemplazo['causa'], string> = {
  posterga: 'El paciente postergó',
  suspension: 'Coordinación suspendió la cirugía',
  no_confirmada: 'Sin confirmación al corte',
}

const PASOS = [
  { k: 'buscar', label: 'Candidatos' },
  { k: 'sondear', label: 'Sondeo' },
  { k: 'aprobar', label: 'Aprobación' },
  { k: 'citar', label: 'Citación' },
] as const

function pasoActual(r: Reemplazo): number {
  if (r.estado === 'ratificado') return 4
  if (r.estado === 'citando' || r.estado === 'agotado') return 3
  if (r.estado === 'decidir') return 2
  if (r.estado === 'sondeando') return 1
  return 0
}

export function ReemplazosView() {
  const { foco, abrirFila } = useNav()
  const reemplazos = useStore((s) => s.reemplazos)
  const filas = useStore((s) => s.filas)
  const state = useStore((s) => s)
  const intentos = useStore((s) => s.intentos)
  const toast = useToast()
  const now = useNow(1000)
  const [verCerrados, setVerCerrados] = useState(false)
  const [sel, setSel] = useState<string | null>(foco.reemplazo ?? null)
  const [elegido, setElegido] = useState<string | null>(null)
  const [suplentes, setSuplentes] = useState<string[]>([])
  const [verDescartes, setVerDescartes] = useState(false)
  const [confirmar, setConfirmar] = useState(false)

  const lista = useMemo(() => {
    const vivos = reemplazos.filter((r) => filas.some((f) => f.id === r.filaId))
    const abiertos = vivos.filter((r) => !['ratificado', 'cerrado_original'].includes(r.estado))
    const cerrados = vivos.filter((r) => ['ratificado', 'cerrado_original'].includes(r.estado))
    return { abiertos: abiertos.reverse(), cerrados: cerrados.reverse() }
  }, [reemplazos, filas])

  useEffect(() => {
    if (foco.reemplazo) setSel(foco.reemplazo)
  }, [foco.reemplazo])

  useEffect(() => {
    const todos = [...lista.abiertos, ...lista.cerrados]
    if (!todos.some((r) => r.id === sel)) setSel(lista.abiertos[0]?.id ?? lista.cerrados[0]?.id ?? null)
  }, [lista, sel])

  useEffect(() => {
    setElegido(null)
    setSuplentes([])
    setVerDescartes(false)
  }, [sel])

  const r = reemplazos.find((x) => x.id === sel) ?? null
  const f = r ? filas.find((x) => x.id === r.filaId) : null
  const eleg = useMemo(() => (f ? elegibilidad(f, state, now - (now % 60000)) : null), [f, state, now])

  const respuestaDe = (c: Candidato) => r?.respuestas[c.id] ?? 'pendiente'
  const disponibles = eleg ? eleg.elegibles.filter((c) => ['disponible', 'condicion'].includes(respuestaDe(c))) : []
  const porConsultar = eleg ? eleg.elegibles.filter((c) => ['pendiente', 'sin_contacto'].includes(respuestaDe(c))).length : 0
  const paso = r ? pasoActual(r) : 0
  const llamadaActiva = r ? intentos.find((i) => i.filaId === r.filaId && i.candidatoId && (i.estado === 'marcando' || i.estado === 'en_curso')) : null
  const nombre = (id: string | null) => state.candidatos.find((c) => c.id === id)?.nombre ?? '—'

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

  const card = (x: Reemplazo) => {
    const fx = filas.find((y) => y.id === x.filaId)!
    const p = pasoActual(x)
    const label = x.estado === 'ratificado' ? 'Reasignado' : x.estado === 'cerrado_original' ? 'Recupera el original' : x.estado === 'agotado' ? 'Sin suplentes' : x.estado === 'citando' ? 'Citando' : x.estado === 'sondeando' ? 'Sondeando' : x.estado === 'decidir' ? 'Listo para decidir' : 'Por sondear'
    const tono = x.estado === 'ratificado' ? 'ok' : x.estado === 'cerrado_original' ? 'info' : x.estado === 'agotado' ? 'bad' : x.estado === 'decidir' ? 'warn' : 'info'
    return (
      <li key={x.id}>
        <button className={`case${x.id === sel ? ' is-active' : ''}`} onClick={() => setSel(x.id)} aria-current={x.id === sel ? 'true' : undefined}>
          <span className="case__time tnum">
            <strong>{fx.hora}</strong>
            <span>{fechaCorta(fx.fecha).slice(0, 5)}</span>
          </span>
          <span className="case__body">
            <span className="case__title">
              {fx.pabellon} · {fx.especialidad}
            </span>
            <span className="case__sub">{CAUSA[x.causa]} · {x.original.paciente}</span>
            <span className="case__foot">
              <Chip tono={tono as 'ok'}>{label}</Chip>
              <span className="case__steps" aria-label={`Paso ${Math.min(p + 1, 4)} de 4`}>
                {PASOS.map((s, i) => (
                  <i key={s.k} className={i < p ? 'is-done' : i === p ? 'is-now' : ''} />
                ))}
              </span>
            </span>
          </span>
        </button>
      </li>
    )
  }

  return (
    <div className="page page--fill">
      <header className="page-head">
        <div className="page-head__title">
          <h1>Cupos y reemplazos</h1>
          <p className="page-head__meta">Cuando un cupo queda en riesgo, el agente consulta disponibilidad en orden de prioridad. Coordinación aprueba; el agente cita.</p>
        </div>
      </header>

      <div className="inbox inbox--cases">
        <aside className="inbox__list" aria-label="Cupos en riesgo">
          <div className="inbox__tabs">
            <h2 className="list-title">
              Cupos en riesgo <span className="badge">{lista.abiertos.length}</span>
            </h2>
          </div>
          {lista.abiertos.length === 0 && (
            <div className="empty" style={{ padding: 'var(--s-6) var(--s-4)' }}>
              <span className="empty__icon">
                <ShieldCheck size={26} aria-hidden />
              </span>
              <h3>Ningún cupo en riesgo</h3>
              <p style={{ fontSize: 'var(--t-small)' }}>Aparecen aquí cuando alguien posterga, coordinación suspende o no hay confirmación al corte.</p>
            </div>
          )}
          <ul className="inbox__items">{lista.abiertos.map(card)}</ul>
          {lista.cerrados.length > 0 && (
            <>
              <button className="disclosure disclosure--list" aria-expanded={verCerrados} onClick={() => setVerCerrados((v) => !v)}>
                <span>Resueltos ({lista.cerrados.length})</span>
                <ChevronDown size={16} aria-hidden style={{ transform: verCerrados ? 'rotate(180deg)' : undefined }} />
              </button>
              {verCerrados && <ul className="inbox__items">{lista.cerrados.map(card)}</ul>}
            </>
          )}
        </aside>

        <section className="inbox__detail" aria-label="Detalle del cupo">
          {!r || !f || !eleg ? (
            <div className="empty">
              <span className="empty__icon">
                <Repeat2 size={26} aria-hidden />
              </span>
              <h3>Elige un cupo</h3>
              <p>Verás los candidatos compatibles, los descartes con su motivo y el avance de la citación.</p>
            </div>
          ) : (
            <>
              <div className="detail__head">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                  <span className="eyebrow">{CAUSA[r.causa]}</span>
                  <h2 className="detail__title">
                    {f.pabellon} · {f.hora}–{horaFin(f.hora, f.duracion)}
                  </h2>
                  <p className="muted">
                    {fechaLarga(f.fecha)} · {f.especialidad} · {f.duracion} min
                  </p>
                </div>
                <button className="btn" onClick={() => abrirFila(f.id)}>
                  <PanelRightOpen size={16} aria-hidden /> Ver cirugía
                </button>
              </div>

              <ol className="stepper" aria-label="Avance del reemplazo">
                {PASOS.map((s, i) => (
                  <li key={s.k} className={i < paso ? 'is-done' : i === paso ? 'is-now' : ''} aria-current={i === paso ? 'step' : undefined}>
                    <span className="stepper__n">{i < paso ? <CheckCircle2 size={16} aria-hidden /> : i + 1}</span>
                    {s.label}
                  </li>
                ))}
              </ol>

              <div className="detail__body">
                <div className="original">
                  <span className="avatar avatar--sm">{iniciales(r.original.paciente)}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{r.original.paciente}</div>
                    <div className="muted" style={{ fontSize: 'var(--t-small)' }}>
                      {r.estado === 'ratificado' ? 'Paciente original: pendiente de reagendar, ya recibió el aviso.' : r.estado === 'cerrado_original' ? 'Recuperó su hora. El sondeo se cerró.' : 'Paciente original: se mantiene asociado mientras se revisa el caso.'}
                    </div>
                  </div>
                  {!['ratificado', 'cerrado_original'].includes(r.estado) && (
                    <button
                      className="btn btn--sm"
                      onClick={() => {
                        const res = mantenerOriginal(r.id)
                        toast(res.mensaje, { tone: res.ok ? 'ok' : 'bad' })
                      }}
                      title={r.aprobado ? 'Después de aprobar, el original no desplaza al reemplazo: se deriva a coordinación' : 'Si el paciente confirma o revierte su postergación'}
                    >
                      <Undo2 size={15} aria-hidden /> {r.aprobado ? 'El original volvió a llamar' : 'El original recupera su hora'}
                    </button>
                  )}
                </div>

                {llamadaActiva && <EnVivo intento={llamadaActiva} />}

                {(r.estado === 'citando' || r.estado === 'ratificado' || r.estado === 'agotado') && (
                  <div className={`citacion${r.estado === 'ratificado' ? ' citacion--ok' : r.estado === 'agotado' ? ' citacion--bad' : ''}`}>
                    {r.estado === 'ratificado' ? <CircleCheck size={22} aria-hidden /> : r.estado === 'agotado' ? <X size={22} aria-hidden /> : <Hourglass size={22} aria-hidden />}
                    <div style={{ flex: 1 }}>
                      <strong>
                        {r.estado === 'ratificado'
                          ? `${nombre(r.ofertaActual)} confirmó la citación. Cupo reasignado.`
                          : r.estado === 'agotado'
                            ? 'Se agotaron los suplentes aprobados.'
                            : `Citando a ${nombre(r.ofertaActual)}`}
                      </strong>
                      <div className="muted" style={{ fontSize: 'var(--t-small)' }}>
                        {r.estado === 'citando' && r.citacionVence && (
                          <>
                            Plazo hasta las {horaDe(r.citacionVence)} ({Math.max(0, Math.ceil((new Date(r.citacionVence).getTime() - now) / 1000))} s). Si vence, pasa al siguiente suplente.
                          </>
                        )}
                        {r.estado === 'agotado' && 'Coordinación decide si usa la reserva compatible.'}
                        {r.estado === 'ratificado' && 'La tabla del día ya muestra al nuevo paciente.'}
                      </div>
                      {(r.suplentes.length > 0 || r.ofertasCerradas.length > 0) && (
                        <ol className="cadena">
                          {[r.aprobado!, ...r.suplentes].filter((v, i, arr) => v && arr.indexOf(v) === i).map((id) => (
                            <li key={id} className={r.ofertasCerradas.includes(id) ? 'is-closed' : id === r.ofertaActual ? 'is-now' : ''}>
                              {nombre(id)}
                              {r.ofertasCerradas.includes(id) ? ' · oferta cerrada' : id === r.ofertaActual ? (r.estado === 'ratificado' ? ' · confirmó' : ' · citando') : ' · en espera'}
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  </div>
                )}

                {r.estado === 'agotado' && eleg.reserva.length > 0 && (
                  <div>
                    <div className="section-title">
                      <h3>Reserva compatible</h3>
                    </div>
                    <ul className="cands">
                      {eleg.reserva.map((c) => (
                        <li key={c.id} className="cand">
                          <span className="cand__prio tnum">{c.prioridad}</span>
                          <span className="cand__main">
                            <strong>{c.nombre}</strong>
                            <span className="muted">
                              {c.duracion} min · preparación hasta {fechaCorta(c.preparacionHasta)}
                            </span>
                          </span>
                          <button
                            className="btn btn--primary btn--sm"
                            onClick={() => {
                              const res = ofrecerReserva(r.id, c.id)
                              toast(res.mensaje, { tone: res.ok ? 'ok' : 'bad' })
                            }}
                          >
                            <PhoneForwarded size={15} aria-hidden /> Ofrecer el cupo
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {!r.aprobado && !['cerrado_original'].includes(r.estado) && (
                  <div>
                    <div className="section-title">
                      <div>
                        <h3>Candidatos elegibles</h3>
                        <p className="muted" style={{ fontSize: 'var(--t-small)' }}>
                          Misma especialidad y pabellón, caben en {f.duracion} min, preparación vigente y aviso suficiente. Ordenados por prioridad.
                        </p>
                      </div>
                      <button
                        className={`btn ${disponibles.length ? '' : 'btn--primary'}`}
                        disabled={r.estado === 'sondeando' || porConsultar === 0}
                        onClick={() => {
                          const res = sondear(r.id)
                          toast(res.mensaje, { tone: res.ok ? 'ok' : 'bad' })
                        }}
                      >
                        <PhoneCall size={16} aria-hidden />
                        {r.estado === 'sondeando' ? 'Consultando…' : porConsultar ? `Consultar disponibilidad (${porConsultar})` : 'Todos consultados'}
                      </button>
                    </div>

                    {eleg.elegibles.length === 0 ? (
                      <div className="banner banner--warn">
                        <Search size={18} aria-hidden />
                        <span className="banner__text">No hay candidatos elegibles para este cupo. Revisa los descartes o la lista de preparados.</span>
                      </div>
                    ) : (
                      <ul className="cands" role="list">
                        {eleg.elegibles.map((c) => {
                          const resp = respuestaDe(c)
                          const s = SONDEO[resp]
                          const puede = ['disponible', 'condicion'].includes(resp)
                          const esElegido = elegido === c.id
                          const esSuplente = suplentes.includes(c.id)
                          return (
                            <li key={c.id} className={`cand${esElegido ? ' is-chosen' : ''}${esSuplente ? ' is-backup' : ''}`}>
                              <span className="cand__prio tnum" title="Prioridad">
                                {c.prioridad}
                              </span>
                              <span className="cand__main">
                                <strong>{c.nombre}</strong>
                                <span className="muted">
                                  {c.duracion} min · preparación hasta {fechaCorta(c.preparacionHasta)}
                                  {c.insumos ? ` · ${c.insumos}` : ''}
                                </span>
                                {r.condiciones[c.id] && <span className="cand__cond">Condición: {r.condiciones[c.id]}</span>}
                              </span>
                              <Chip tono={s.tono} icon={s.icon}>
                                {s.label}
                              </Chip>
                              <span className="cand__actions">
                                <button className={`btn btn--sm${esElegido ? ' btn--primary' : ''}`} disabled={!puede} aria-pressed={esElegido} onClick={() => (setElegido(esElegido ? null : c.id), setSuplentes((x) => x.filter((y) => y !== c.id)))}>
                                  <UserRoundCheck size={15} aria-hidden /> {esElegido ? 'Reemplazo' : 'Elegir'}
                                </button>
                                <button className="btn btn--sm" disabled={!puede || esElegido} aria-pressed={esSuplente} onClick={() => toggleSuplente(c.id)}>
                                  {esSuplente ? `Suplente ${suplentes.indexOf(c.id) + 1}` : 'Suplente'}
                                </button>
                              </span>
                            </li>
                          )
                        })}
                      </ul>
                    )}

                    {(elegido || suplentes.length > 0) && (
                      <div className="approve">
                        <div className="approve__list">
                          <div>
                            <span className="eyebrow">Reemplazo</span>
                            <div style={{ fontWeight: 600 }}>{elegido ? nombre(elegido) : 'Elige uno de los disponibles'}</div>
                          </div>
                          {suplentes.length > 0 && (
                            <div>
                              <span className="eyebrow">Suplentes, en este orden</span>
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
                        </div>
                        <button className="btn btn--primary" disabled={!elegido} onClick={() => setConfirmar(true)}>
                          <CheckCircle2 size={16} aria-hidden /> Aprobar reemplazo
                        </button>
                      </div>
                    )}

                    {eleg.reserva.length > 0 && (
                      <p className="muted" style={{ fontSize: 'var(--t-small)', marginTop: 'var(--s-3)' }}>
                        <Clock size={14} aria-hidden style={{ verticalAlign: '-2px' }} /> {plural(eleg.reserva.length, 'persona de reserva compatible', 'personas de reserva compatibles')}: se ofrecen solo si se agotan los suplentes.
                      </p>
                    )}
                  </div>
                )}

                {eleg.descartados.length > 0 && (
                  <div>
                    <button className="disclosure" aria-expanded={verDescartes} onClick={() => setVerDescartes((v) => !v)}>
                      <span>
                        <h3>Descartados ({eleg.descartados.length})</h3>
                        <span className="muted" style={{ fontSize: 'var(--t-label)', fontWeight: 400 }}>
                          Misma especialidad, pero no cumplen una regla. Cada uno con su motivo.
                        </span>
                      </span>
                      <ChevronDown size={18} aria-hidden style={{ transform: verDescartes ? 'rotate(180deg)' : undefined }} />
                    </button>
                    {verDescartes && (
                      <ul className="cands cands--off">
                        {eleg.descartados.map(({ candidato: c, motivo }) => (
                          <li key={c.id} className="cand">
                            <span className="cand__prio tnum">{c.prioridad}</span>
                            <span className="cand__main">
                              <strong>{c.nombre}</strong>
                              <span className="cand__why">{motivo}</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {confirmar && r && f && elegido && (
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
            El agente llamará a <strong>{nombre(elegido)}</strong> para citarle el {fechaLarga(f.fecha).toLowerCase()} a las {f.hora} en {f.pabellon}.
            {suplentes.length > 0 && <> Si no confirma dentro del plazo, el cupo pasa a {suplentes.map(nombre).join(', luego a ')}.</>}
          </p>
          <p className="muted" style={{ fontSize: 'var(--t-small)' }}>
            Al confirmar la citación, {r.original.paciente} recibe un aviso del cambio, sin datos clínicos, y queda pendiente de reagendar.
          </p>
        </Confirm>
      )}
    </div>
  )
}
