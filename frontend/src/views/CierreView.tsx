import { useMemo, useState } from 'react'
import { BellRing, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, CircleCheck, ClipboardCheck, Lock, Megaphone, PhoneMissed, Repeat2, Ban, TriangleAlert, Unlock, CalendarClock } from 'lucide-react'
import { useNav } from '../app/nav'
import { useStore } from '../data/store'
import { EstadoFila } from '../components/Estado'
import { Confirm, useToast } from '../components/ui'
import { cerrarJornada, marcarResultadoCirugia, reabrirJornada } from '../data/actions'
import { avisarCambio } from '../data/sim'
import { addDays, fechaLarga, minutos, plural, relativoDia } from '../data/format'

export function CierreView() {
  const { fecha, setFecha, ir, abrirFila } = useNav()
  const filas = useStore((s) => s.filas)
  const alertas = useStore((s) => s.alertas)
  const reemplazos = useStore((s) => s.reemplazos)
  const cerradas = useStore((s) => s.jornadasCerradas)
  const toast = useToast()
  const [confirmar, setConfirmar] = useState(false)

  const delDia = useMemo(() => filas.filter((f) => f.fecha === fecha).sort((a, b) => (a.pabellon === b.pabellon ? minutos(a.hora || '00:00') - minutos(b.hora || '00:00') : a.pabellon.localeCompare(b.pabellon))), [filas, fecha])
  const ids = new Set(delDia.map((f) => f.id))
  const cerrada = cerradas.includes(fecha)

  const confirmadas = delDia.filter((f) => f.estadoContacto === 'confirmada' && f.estadoCirugia !== 'suspendida').length
  const noConfirmadas = delDia.filter((f) => f.estadoContacto === 'no_confirmada').length
  const reasignadas = delDia.filter((f) => f.estadoCupo === 'reasignado').length
  const suspendidas = delDia.filter((f) => f.estadoCirugia === 'suspendida').length
  const realizadas = delDia.filter((f) => f.estadoCirugia === 'realizada').length
  const alertasDia = alertas.filter((a) => ids.has(a.filaId))
  const alertasAbiertas = alertasDia.filter((a) => a.estado === 'abierta')
  const avisos = delDia.filter((f) => f.avisoCambio === 'pendiente')
  const enRiesgo = reemplazos.filter((r) => ids.has(r.filaId) && !['ratificado', 'cerrado_original'].includes(r.estado))
  const sinResultado = delDia.filter((f) => f.estadoCirugia === 'programada')
  const reagendar = [
    ...delDia.filter((f) => f.original).map((f) => ({ nombre: f.original!.paciente, motivo: `Su cupo de las ${f.hora} se reasignó` })),
    ...delDia.filter((f) => f.estadoCirugia === 'suspendida').map((f) => ({ nombre: f.paciente, motivo: `Cirugía suspendida (${f.hora}, ${f.pabellon})` })),
  ]

  const resumen = `${plural(confirmadas, 'confirmada', 'confirmadas')}, ${plural(alertasDia.length, 'alerta', 'alertas')}, ${plural(noConfirmadas, 'no confirmada', 'no confirmadas')}, ${plural(reasignadas, 'cupo reasignado', 'cupos reasignados')}, ${plural(realizadas, 'realizada', 'realizadas')} y ${plural(suspendidas, 'suspendida', 'suspendidas')}.`
  const pendientes = avisos.length + alertasAbiertas.length + enRiesgo.length + sinResultado.length
  const rel = relativoDia(fecha)

  return (
    <div className="page">
      <header className="page-head">
        <div className="page-head__title">
          <h1>Cierre de jornada</h1>
          <p className="page-head__meta">Ratifica los cupos, avisa a quienes cambiaron y marca cada cirugía como realizada o suspendida.</p>
        </div>
        <div className="page-head__actions">
          <div className="datenav" role="group" aria-label="Elegir fecha">
            <button onClick={() => setFecha(addDays(fecha, -1))} aria-label="Día anterior">
              <ChevronLeft size={18} />
            </button>
            <label className="datenav__label">
              <CalendarDays size={16} aria-hidden className="muted" />
              <span>{fechaLarga(fecha)}</span>
              {rel && <span className="datenav__rel">{rel}</span>}
              <input type="date" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} aria-label="Ir a una fecha" />
            </label>
            <button onClick={() => setFecha(addDays(fecha, 1))} aria-label="Día siguiente">
              <ChevronRight size={18} />
            </button>
          </div>
          {cerrada ? (
            <button className="btn" onClick={() => reabrirJornada(fecha)}>
              <Unlock size={16} aria-hidden /> Reabrir jornada
            </button>
          ) : (
            <button className="btn btn--primary" disabled={!delDia.length} onClick={() => setConfirmar(true)}>
              <Lock size={16} aria-hidden /> Cerrar jornada
            </button>
          )}
        </div>
      </header>

      {cerrada && (
        <div className="banner">
          <ClipboardCheck size={18} aria-hidden />
          <span className="banner__text">
            <strong>Jornada cerrada.</strong> {resumen}
          </span>
        </div>
      )}

      <div className="stats">
        <div className="stat">
          <span className="stat__label">
            <CheckCircle2 size={16} aria-hidden style={{ color: 'var(--ok-dot)' }} /> Confirmadas
          </span>
          <span className="stat__value">{confirmadas}</span>
          <span className="stat__sub">de {plural(delDia.length, 'cirugía', 'cirugías')}</span>
        </div>
        <div className="stat">
          <span className="stat__label">
            <BellRing size={16} aria-hidden style={{ color: 'var(--bad-dot)' }} /> Alertas
          </span>
          <span className="stat__value">{alertasDia.length}</span>
          <span className="stat__sub">{alertasAbiertas.length ? `${alertasAbiertas.length} sin resolver` : 'todas resueltas'}</span>
        </div>
        <div className="stat">
          <span className="stat__label">
            <PhoneMissed size={16} aria-hidden /> No confirmadas
          </span>
          <span className="stat__value">{noConfirmadas}</span>
          <span className="stat__sub">sin contacto al corte</span>
        </div>
        <div className="stat">
          <span className="stat__label">
            <Repeat2 size={16} aria-hidden style={{ color: 'var(--aqua-700)' }} /> Cupos reasignados
          </span>
          <span className="stat__value">{reasignadas}</span>
          <span className="stat__sub">{enRiesgo.length ? plural(enRiesgo.length, 'cupo aún en riesgo', 'cupos aún en riesgo') : 'ningún cupo en riesgo'}</span>
        </div>
        <div className="stat">
          <span className="stat__label">
            <Ban size={16} aria-hidden /> Suspendidas
          </span>
          <span className="stat__value">{suspendidas}</span>
          <span className="stat__sub">{plural(realizadas, 'realizada', 'realizadas')}</span>
        </div>
      </div>

      <div className="cierre">
        <section className="panel">
          <div className="panel__head">
            <h2>Resultado de cada cirugía</h2>
            <span className="muted" style={{ fontSize: 'var(--t-small)' }}>
              {sinResultado.length ? `${sinResultado.length} sin marcar` : 'Todas marcadas'}
            </span>
          </div>
          {delDia.length === 0 ? (
            <div className="empty">
              <span className="empty__icon">
                <CalendarClock size={26} aria-hidden />
              </span>
              <h3>Sin cirugías este día</h3>
              <p>Elige otra fecha o crea la tabla del día.</p>
              <button className="btn" onClick={() => ir('tabla')}>
                Ir a la tabla quirúrgica
              </button>
            </div>
          ) : (
            <ul className="outcomes">
              {delDia.map((f) => (
                <li key={f.id} className="outcome">
                  <span className="outcome__time tnum">
                    <strong>{f.hora}</strong>
                    <span>{f.pabellon.replace('Pabellón ', 'P. ')}</span>
                  </span>
                  <button className="outcome__who" onClick={() => abrirFila(f.id)}>
                    <strong>{f.paciente}</strong>
                    <span className="muted">
                      {f.especialidad}
                      {f.original ? ` · reemplaza a ${f.original.paciente}` : ''}
                    </span>
                  </button>
                  <EstadoFila f={f} />
                  <div className="seg seg--sm" role="radiogroup" aria-label={`Resultado de ${f.paciente}`}>
                    <button role="radio" aria-checked={f.estadoCirugia === 'programada'} disabled={cerrada} onClick={() => marcarResultadoCirugia(f.id, 'programada')}>
                      Pendiente
                    </button>
                    <button role="radio" aria-checked={f.estadoCirugia === 'realizada'} disabled={cerrada} onClick={() => marcarResultadoCirugia(f.id, 'realizada')}>
                      Realizada
                    </button>
                    <button role="radio" aria-checked={f.estadoCirugia === 'suspendida'} disabled={cerrada} onClick={() => marcarResultadoCirugia(f.id, 'suspendida')}>
                      Suspendida
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="cierre__side">
          <section className="panel">
            <div className="panel__head">
              <h2>Antes de cerrar</h2>
              {pendientes === 0 && delDia.length > 0 && (
                <span className="chip chip--ok">
                  <CircleCheck size={14} aria-hidden /> Todo listo
                </span>
              )}
            </div>
            <ul className="checklist">
              <li className={avisos.length ? '' : 'is-done'}>
                {avisos.length ? <Megaphone size={18} aria-hidden /> : <CheckCircle2 size={18} aria-hidden />}
                <span>
                  <strong>{avisos.length ? plural(avisos.length, 'aviso de cambio pendiente', 'avisos de cambio pendientes') : 'Avisos de cambio hechos'}</strong>
                  <span className="muted">Personas con hora, fecha o pabellón modificados después de confirmar.</span>
                </span>
                {avisos.length > 0 && (
                  <button
                    className="btn btn--sm btn--primary"
                    onClick={() => {
                      avisos.forEach((f, i) => setTimeout(() => avisarCambio(f.id), i * 900))
                      toast(`Llamando a ${plural(avisos.length, 'persona', 'personas')} para avisar el cambio.`, { tone: 'ok' })
                    }}
                  >
                    Llamar ({avisos.length})
                  </button>
                )}
              </li>
              <li className={alertasAbiertas.length ? '' : 'is-done'}>
                {alertasAbiertas.length ? <BellRing size={18} aria-hidden /> : <CheckCircle2 size={18} aria-hidden />}
                <span>
                  <strong>{alertasAbiertas.length ? plural(alertasAbiertas.length, 'alerta sin resolver', 'alertas sin resolver') : 'Alertas resueltas'}</strong>
                  <span className="muted">Cada alerta necesita una decisión de coordinación.</span>
                </span>
                {alertasAbiertas.length > 0 && (
                  <button className="btn btn--sm" onClick={() => ir('alertas')}>
                    Revisar
                  </button>
                )}
              </li>
              <li className={enRiesgo.length ? '' : 'is-done'}>
                {enRiesgo.length ? <TriangleAlert size={18} aria-hidden /> : <CheckCircle2 size={18} aria-hidden />}
                <span>
                  <strong>{enRiesgo.length ? plural(enRiesgo.length, 'cupo en riesgo', 'cupos en riesgo') : 'Sin cupos en riesgo'}</strong>
                  <span className="muted">Reemplazo aprobado, original recuperado o cupo liberado.</span>
                </span>
                {enRiesgo.length > 0 && (
                  <button className="btn btn--sm" onClick={() => ir('reemplazos', { reemplazo: enRiesgo[0].id })}>
                    Resolver
                  </button>
                )}
              </li>
              <li className={sinResultado.length ? '' : 'is-done'}>
                {sinResultado.length ? <ClipboardCheck size={18} aria-hidden /> : <CheckCircle2 size={18} aria-hidden />}
                <span>
                  <strong>{sinResultado.length ? plural(sinResultado.length, 'cirugía sin resultado', 'cirugías sin resultado') : 'Resultados marcados'}</strong>
                  <span className="muted">Marca cada una como realizada o suspendida.</span>
                </span>
              </li>
            </ul>
          </section>

          {reagendar.length > 0 && (
            <section className="panel">
              <div className="panel__head">
                <h2>Para reagendar</h2>
                <span className="badge">{reagendar.length}</span>
              </div>
              <ul className="reagendar">
                {reagendar.map((p, i) => (
                  <li key={i}>
                    <strong>{p.nombre}</strong>
                    <span className="muted">{p.motivo}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>

      {confirmar && (
        <Confirm
          title={`¿Cerrar la jornada del ${fechaLarga(fecha).toLowerCase()}?`}
          confirm="Cerrar jornada"
          onClose={() => setConfirmar(false)}
          onConfirm={() => {
            cerrarJornada(fecha, resumen)
            toast('Jornada cerrada. El resumen quedó en el historial.', { tone: 'ok' })
          }}
        >
          <p>{resumen}</p>
          {pendientes > 0 && (
            <div className="banner banner--warn">
              <TriangleAlert size={18} aria-hidden />
              <span className="banner__text">Quedan {plural(pendientes, 'tarea pendiente', 'tareas pendientes')}. Puedes cerrar igual y reabrir después.</span>
            </div>
          )}
        </Confirm>
      )}
    </div>
  )
}
