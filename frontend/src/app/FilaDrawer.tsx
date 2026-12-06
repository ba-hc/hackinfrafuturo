import { useMemo, useState } from 'react'
import { AlertTriangle, Ban, BellRing, CheckCircle2, ChevronDown, Phone, PhoneCall, PhoneMissed, Repeat2, ShieldAlert, TriangleAlert, Megaphone, CircleHelp } from 'lucide-react'
import { Confirm, Drawer, useNow, useToast } from '../components/ui'
import { Chip, EstadoFila, TIPO_ALERTA } from '../components/Estado'
import { useStore } from '../data/store'
import { useNav } from './nav'
import { avisarCambio, llamar, revisarIncierto } from '../data/sim'
import { marcarEnRiesgo, suspenderCirugia } from '../data/actions'
import { guionConfirmacion } from '../data/guion'
import { fechaCorta, fechaHora, fechaLarga, horaDe, horaFin, iniciales } from '../data/format'
import type { Intento } from '../data/types'
import { tieneErrores, validarFila } from '../data/validation'

const PROPOSITO: Record<Intento['proposito'], string> = {
  confirmacion: 'Confirmación',
  sondeo: 'Sondeo',
  citacion: 'Citación',
  aviso_cambio: 'Aviso de cambio',
}

const RESULTADO: Record<string, { label: string; tono: 'ok' | 'warn' | 'bad' | 'info' | 'idle' | 'severe' }> = {
  confirma: { label: 'Confirma', tono: 'ok' },
  posterga: { label: 'Posterga', tono: 'warn' },
  rechaza: { label: 'Rechaza o duda', tono: 'bad' },
  ocupado: { label: 'Ocupado', tono: 'idle' },
  no_contesta: { label: 'No contesta', tono: 'idle' },
  corte: { label: 'Se cortó', tono: 'idle' },
  alerta: { label: 'Alerta', tono: 'bad' },
  riesgo_grave: { label: 'Riesgo grave', tono: 'severe' },
  disponible: { label: 'Disponible', tono: 'ok' },
  condicion: { label: 'Con condición', tono: 'warn' },
  no_disponible: { label: 'No disponible', tono: 'bad' },
  declina: { label: 'Declina', tono: 'bad' },
  informado: { label: 'Informado', tono: 'info' },
}

export function EnVivo({ intento }: { intento: Intento }) {
  const now = useNow(1000)
  const seg = Math.max(0, Math.floor((now - new Date(intento.inicio ?? intento.previsto).getTime()) / 1000))
  return (
    <div className="live" aria-live="polite">
      <div className="live__head">
        <span className="live__icon">
          <PhoneCall size={18} aria-hidden />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600 }}>{intento.estado === 'marcando' ? `Marcando a ${intento.destinatario}` : `En llamada con ${intento.destinatario}`}</div>
          <div className="muted" style={{ fontSize: 'var(--t-label)' }}>
            {PROPOSITO[intento.proposito]} · intento {intento.numero} · <span className="mono">{intento.telefono}</span>
          </div>
        </div>
        <span className="live__time tnum">
          {String(Math.floor(seg / 60)).padStart(2, '0')}:{String(seg % 60).padStart(2, '0')}
        </span>
      </div>
      <div className="transcript">
        {intento.transcripcion.map((l, i) => (
          <div key={i} className={`bubble bubble--${l.quien}`}>
            <span className="bubble__who">{l.quien === 'agente' ? 'Agente' : intento.destinatario.split(' ')[0]}</span>
            {l.texto}
          </div>
        ))}
        <div className="typing" aria-hidden>
          <i />
          <i />
          <i />
        </div>
      </div>
    </div>
  )
}

export function FilaDrawer() {
  const { filaAbierta, abrirFila, ir } = useNav()
  const filas = useStore((s) => s.filas)
  const intentosAll = useStore((s) => s.intentos)
  const eventosAll = useStore((s) => s.eventos)
  const alertasAll = useStore((s) => s.alertas)
  const reemplazos = useStore((s) => s.reemplazos)
  const config = useStore((s) => s.config)
  const toast = useToast()
  const [confirmSusp, setConfirmSusp] = useState(false)
  const [abierto, setAbierto] = useState<string | null>(null)
  const [verGuion, setVerGuion] = useState(false)

  const f = filas.find((x) => x.id === filaAbierta)
  const intentos = useMemo(() => intentosAll.filter((i) => i.filaId === filaAbierta).slice().reverse(), [intentosAll, filaAbierta])
  const eventos = useMemo(() => eventosAll.filter((e) => e.filaId === filaAbierta).slice(-8).reverse(), [eventosAll, filaAbierta])
  const alertas = alertasAll.filter((a) => a.filaId === filaAbierta && a.estado === 'abierta')
  const caso = reemplazos.find((r) => r.filaId === filaAbierta && !['ratificado', 'cerrado_original'].includes(r.estado))

  if (!f) return null
  const activo = intentos.find((i) => i.estado === 'marcando' || i.estado === 'en_curso')
  const incierto = intentos.find((i) => i.estado === 'incierto')
  const ultima = intentos.find((i) => i.proposito === 'confirmacion' && i.estado === 'completado' && i.datos)
  const conErrores = tieneErrores(validarFila(f, filas))
  const cerrada = f.estadoCirugia !== 'programada'

  const onLlamar = () => {
    const r = llamar(f.id)
    toast(r.mensaje, { tone: r.ok ? 'ok' : 'bad' })
  }

  return (
    <Drawer
      onClose={() => abrirFila(null)}
      label={`Detalle de ${f.paciente || 'la cirugía'}`}
      head={
        <div style={{ display: 'flex', gap: 'var(--s-3)', alignItems: 'flex-start' }}>
          <span className="avatar">{iniciales(f.paciente || '?')}</span>
          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <h2 style={{ overflowWrap: 'anywhere' }}>{f.paciente || 'Cirugía sin paciente'}</h2>
            <div className="muted" style={{ fontSize: 'var(--t-small)' }}>
              {f.fecha ? fechaLarga(f.fecha) : 'Sin fecha'} · {f.hora || '--:--'}
              {f.duracion ? `–${horaFin(f.hora, f.duracion)}` : ''} · {f.pabellon || 'Sin pabellón'} · {f.especialidad || 'Sin especialidad'}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <EstadoFila f={f} />
              {f.intentos > 0 && (
                <Chip tono="idle" icon={<Phone size={13} aria-hidden />}>
                  {f.intentos} de {config.maxIntentos} intentos
                </Chip>
              )}
              {f.estadoCupo === 'en_riesgo' && (
                <Chip tono="warn" icon={<TriangleAlert size={13} aria-hidden />}>
                  Cupo en riesgo
                </Chip>
              )}
            </div>
          </div>
        </div>
      }
      foot={
        <>
          {f.estadoCupo !== 'en_riesgo' && !cerrada && f.estadoCupo !== 'reasignado' && (
            <button className="btn" onClick={() => marcarEnRiesgo(f.id)}>
              <TriangleAlert size={16} aria-hidden /> Marcar cupo en riesgo
            </button>
          )}
          {!cerrada && (
            <button className="btn btn--danger" onClick={() => setConfirmSusp(true)}>
              <Ban size={16} aria-hidden /> Suspender cirugía
            </button>
          )}
          {f.avisoCambio === 'pendiente' ? (
            <button
              className="btn btn--primary"
              disabled={!!activo}
              onClick={() => {
                const r = avisarCambio(f.id)
                toast(r.mensaje, { tone: r.ok ? 'ok' : 'bad' })
              }}
            >
              <Megaphone size={16} aria-hidden /> Avisar el cambio
            </button>
          ) : (
            <button className="btn btn--primary" disabled={!!activo || !!incierto || cerrada || conErrores} onClick={onLlamar} title={conErrores ? 'Corrige los datos con error en la tabla' : undefined}>
              <Phone size={16} aria-hidden /> {f.intentos > 0 ? 'Llamar de nuevo' : 'Llamar ahora'}
            </button>
          )}
        </>
      }
    >
      {alertas.map((a) => {
        const t = TIPO_ALERTA[a.tipo]
        return (
          <div key={a.id} className={`banner${a.prioridad === 'urgente' ? ' banner--bad' : ' banner--warn'}`}>
            {a.prioridad === 'urgente' ? <ShieldAlert size={18} aria-hidden /> : <BellRing size={18} aria-hidden />}
            <span className="banner__text">
              <strong>{t.label}.</strong> {a.motivo}
            </span>
            <button
              className="btn btn--sm"
              onClick={() => {
                abrirFila(null)
                ir('alertas', { alerta: a.id })
              }}
            >
              Revisar alerta
            </button>
          </div>
        )
      })}

      {caso && (
        <div className="banner">
          <Repeat2 size={18} aria-hidden />
          <span className="banner__text">Este cupo tiene una búsqueda de reemplazo abierta.</span>
          <button
            className="btn btn--sm"
            onClick={() => {
              abrirFila(null)
              ir('reemplazos', { reemplazo: caso.id })
            }}
          >
            Ver candidatos
          </button>
        </div>
      )}

      {incierto && (
        <div className="banner banner--warn">
          <CircleHelp size={18} aria-hidden />
          <span className="banner__text">La última llamada quedó incierta: no se sabe si el proveedor la aceptó. Revisa antes de volver a marcar.</span>
          <button className="btn btn--sm" onClick={() => revisarIncierto(incierto.id)}>
            Marcar como revisado
          </button>
        </div>
      )}

      {f.original && (
        <div className="banner">
          <Repeat2 size={18} aria-hidden />
          <span className="banner__text">
            Cupo reasignado. {f.original.paciente} queda pendiente de reagendar y recibió el aviso del cambio.
          </span>
        </div>
      )}

      {activo && <EnVivo intento={activo} />}

      {ultima?.datos && (
        <section>
          <div className="section-title">
            <h3>Lo que informó en la llamada</h3>
            <span className="muted" style={{ fontSize: 'var(--t-label)' }}>
              {fechaHora(ultima.fin ?? ultima.previsto)}
            </span>
          </div>
          <dl className="dl">
            <dt>Identidad</dt>
            <dd>
              {ultima.datos.identidad ? (
                <span className="inline-ok">
                  <CheckCircle2 size={16} aria-hidden /> Comprobada con 2 datos
                </span>
              ) : (
                <span className="inline-bad">
                  <AlertTriangle size={16} aria-hidden /> Sin comprobar
                </span>
              )}
            </dd>
            {ultima.datos.asistencia && (
              <>
                <dt>Asistencia</dt>
                <dd>{ultima.datos.asistencia}</dd>
              </>
            )}
            {ultima.datos.ayuno && (
              <>
                <dt>Ayuno</dt>
                <dd>{ultima.datos.ayuno}</dd>
              </>
            )}
            {ultima.datos.medicamentos && (
              <>
                <dt>Medicamentos</dt>
                <dd>{ultima.datos.medicamentos}</dd>
              </>
            )}
            {ultima.datos.examenes && (
              <>
                <dt>Exámenes</dt>
                <dd>{ultima.datos.examenes}</dd>
              </>
            )}
          </dl>
          {ultima.cita && (
            <blockquote className="quote" style={{ marginTop: 'var(--s-4)' }}>
              “{ultima.cita}”<cite>Cita textual de la llamada</cite>
            </blockquote>
          )}
          <p className="muted" style={{ fontSize: 'var(--t-label)', marginTop: 'var(--s-3)' }}>
            Datos reportados por la persona. No reemplazan una validación clínica.
          </p>
        </section>
      )}

      <section>
        <div className="section-title">
          <h3>Intentos de llamada</h3>
          <span className="muted" style={{ fontSize: 'var(--t-label)' }}>
            {f.estadoContacto === 'reintento' && f.proximoIntento ? `Próximo a las ${horaDe(f.proximoIntento)} · corte ${config.corte}` : `Corte ${config.corte}`}
          </span>
        </div>
        {intentos.length === 0 ? (
          <p className="muted">Aún no hay llamadas. El agente usará el guion de abajo.</p>
        ) : (
          <ol className="timeline">
            {intentos.map((i) => {
              const r = i.resultado ? RESULTADO[i.resultado] : null
              const tono = i.estado === 'incierto' ? 'warn' : r?.tono === 'ok' ? 'ok' : r?.tono === 'bad' || r?.tono === 'severe' ? 'bad' : r?.tono === 'warn' ? 'warn' : 'info'
              const open = abierto === i.id
              return (
                <li key={i.id} className="timeline__item">
                  <span className={`timeline__dot timeline__dot--${tono}`}>{i.resultado === 'no_contesta' || i.resultado === 'ocupado' ? <PhoneMissed size={14} aria-hidden /> : <Phone size={14} aria-hidden />}</span>
                  <div className="timeline__body">
                    <div className="timeline__title">
                      <span>
                        {PROPOSITO[i.proposito]}
                        {i.proposito !== 'confirmacion' ? ` · ${i.destinatario}` : ` · intento ${i.numero}`}
                      </span>
                      <span className="timeline__time">{horaDe(i.inicio ?? i.previsto)}</span>
                      {r && <Chip tono={r.tono}>{r.label}</Chip>}
                      {i.estado === 'incierto' && <Chip tono="warn">Incierto</Chip>}
                      {(i.estado === 'marcando' || i.estado === 'en_curso') && <Chip tono="info" icon={<span className="chip__pulse" aria-hidden />}>En curso</Chip>}
                    </div>
                    {i.transcripcion.length > 0 && i.estado === 'completado' && (
                      <>
                        <button className="link-btn" style={{ marginTop: 4, fontSize: 'var(--t-small)' }} aria-expanded={open} onClick={() => setAbierto(open ? null : i.id)}>
                          {open ? 'Ocultar transcripción' : 'Ver transcripción'}
                        </button>
                        {open && (
                          <div className="transcript" style={{ marginTop: 'var(--s-3)' }}>
                            {i.transcripcion.map((l, k) => (
                              <div key={k} className={`bubble bubble--${l.quien}`} style={{ animation: 'none' }}>
                                <span className="bubble__who">{l.quien === 'agente' ? 'Agente' : i.destinatario.split(' ')[0]}</span>
                                {l.texto}
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        )}
      </section>

      <section>
        <button className="disclosure" aria-expanded={verGuion} onClick={() => setVerGuion((v) => !v)}>
          <span>
            <h3>Guion de la llamada</h3>
            <span className="muted" style={{ fontSize: 'var(--t-label)', fontWeight: 400 }}>
              Lo que el agente dirá, con los datos de esta fila
            </span>
          </span>
          <ChevronDown size={18} aria-hidden style={{ transform: verGuion ? 'rotate(180deg)' : undefined }} />
        </button>
        {verGuion && (
          <ol className="script">
            {guionConfirmacion(f).map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ol>
        )}
      </section>

      <section>
        <div className="section-title">
          <h3>Datos de la cirugía</h3>
          <span className="muted" style={{ fontSize: 'var(--t-label)' }}>
            Se editan en la tabla
          </span>
        </div>
        <dl className="dl">
          <dt>Fecha</dt>
          <dd>{f.fecha ? fechaCorta(f.fecha) : '—'}</dd>
          <dt>Horario</dt>
          <dd className="tnum">
            {f.hora || '—'}
            {f.duracion ? ` a ${horaFin(f.hora, f.duracion)} (${f.duracion} min)` : ''}
          </dd>
          <dt>Lugar</dt>
          <dd>{f.pabellon || '—'}</dd>
          <dt>Teléfono de prueba</dt>
          <dd className="mono">{f.telefono || '—'}</dd>
          <dt>Identidad</dt>
          <dd>
            {f.nacimiento || 'Sin fecha de nacimiento'} · {f.comuna || 'sin comuna'}
          </dd>
          <dt>Indicaciones</dt>
          <dd>{f.indicaciones || '—'}</dd>
          <dt>Origen</dt>
          <dd>{f.origen === 'csv' ? 'Importada desde CSV' : 'Creada en el tablero'}</dd>
        </dl>
      </section>

      {eventos.length > 0 && (
        <section>
          <div className="section-title">
            <h3>Historial de esta cirugía</h3>
          </div>
          <ul className="events">
            {eventos.map((e) => (
              <li key={e.id}>
                <span className="events__time tnum">{horaDe(e.at)}</span>
                <span className="events__actor">{e.actor}</span>
                <span>{e.texto}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {confirmSusp && (
        <Confirm
          title={`¿Suspender la cirugía de ${f.paciente}?`}
          confirm="Suspender cirugía"
          danger
          onClose={() => setConfirmSusp(false)}
          onConfirm={() => {
            suspenderCirugia(f.id, 'Decisión de coordinación desde el detalle')
            toast('Cirugía suspendida. El cupo quedó en riesgo y se abrió la búsqueda de reemplazo.', {
              tone: 'ok',
              action: { label: 'Ver candidatos', run: () => (abrirFila(null), ir('reemplazos')) },
            })
          }}
        >
          <p>El cupo de las {f.hora} en {f.pabellon} queda en riesgo y se abre la búsqueda de reemplazo. El paciente queda registrado para reagendar.</p>
        </Confirm>
      )}
    </Drawer>
  )
}
