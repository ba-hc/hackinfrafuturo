import { useMemo, useState } from 'react'
import { FileUp, Redo2, Search, Undo2 } from 'lucide-react'
import { Grid } from '../components/Grid'
import { MOD, useToast } from '../components/ui'
import { useHistory, useStore, undo, redo } from '../data/store'
import { agregarCandidatos, editarCandidatos, eliminarCandidatos } from '../data/actions'
import { nuevoCandidato } from '../data/seed'
import { validarCandidato } from '../data/validation'
import { ESPECIALIDADES, normalizar, plural, today } from '../data/format'
import type { Candidato } from '../data/types'
import { columnasPreparados } from './columns'
import { ImportDialog } from './ImportDialog'

export function PreparadosView() {
  const candidatos = useStore((s) => s.candidatos)
  const hist = useHistory()
  const toast = useToast()
  const [importar, setImportar] = useState(false)
  const [esp, setEsp] = useState<string>('todas')
  const [q, setQ] = useState('')
  const columns = useMemo(() => columnasPreparados(), [])
  const problemas = useMemo(() => new Map(candidatos.map((c) => [c.id, validarCandidato(c)])), [candidatos])

  const visibles = useMemo(() => {
    const nq = normalizar(q)
    return candidatos.filter((c) => (esp === 'todas' || c.especialidad === esp) && (!nq || normalizar(`${c.nombre} ${c.telefono} ${c.comuna}`).includes(nq)))
  }, [candidatos, esp, q])

  const porEsp = (e: string) => candidatos.filter((c) => c.especialidad === e).length
  const vencidas = candidatos.filter((c) => c.preparacionHasta && c.preparacionHasta < today()).length
  const reserva = candidatos.filter((c) => c.reserva).length
  const comprometidos = candidatos.filter((c) => c.compromiso).length

  return (
    <div className="page page--fill">
      <header className="page-head">
        <div className="page-head__title">
          <h1>Pacientes preparados</h1>
          <p className="page-head__meta">
            {plural(candidatos.length, 'persona', 'personas')} con preparación para recibir un cupo liberado · {reserva} de reserva
            {vencidas ? ` · ${plural(vencidas, 'preparación vencida', 'preparaciones vencidas')}` : ''}
            {comprometidos ? ` · ${comprometidos} con cupo asignado` : ''}
          </p>
        </div>
        <div className="page-head__actions">
          <button className="btn btn--primary" onClick={() => setImportar(true)}>
            <FileUp size={16} aria-hidden /> Importar preparados
          </button>
        </div>
      </header>

      <div className="toolbar">
        <div className="filters" role="group" aria-label="Filtrar por especialidad">
          <button className="filter" aria-pressed={esp === 'todas'} onClick={() => setEsp('todas')}>
            Todas <span className="filter__n">{candidatos.length}</span>
          </button>
          {ESPECIALIDADES.filter((e) => porEsp(e) > 0).map((e) => (
            <button key={e} className="filter" aria-pressed={esp === e} onClick={() => setEsp(esp === e ? 'todas' : e)}>
              {e} <span className="filter__n">{porEsp(e)}</span>
            </button>
          ))}
        </div>
        <span className="toolbar__spacer" />
        <div className="search">
          <Search size={16} aria-hidden />
          <input className="input" type="search" placeholder="Buscar por nombre o teléfono" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar preparados" />
        </div>
        <div className="btn-group">
          <button className="btn btn--icon" onClick={() => undo()} disabled={!hist.canUndo} aria-label="Deshacer" title={`Deshacer (${MOD}+Z)`}>
            <Undo2 size={17} />
          </button>
          <button className="btn btn--icon" onClick={() => redo()} disabled={!hist.canRedo} aria-label="Rehacer" title="Rehacer">
            <Redo2 size={17} />
          </button>
        </div>
      </div>

      <Grid<Candidato>
        id="preparados"
        ariaLabel="Lista de pacientes preparados"
        rows={visibles}
        columns={columns}
        rowId={(c) => c.id}
        problemas={(c) => problemas.get(c.id)}
        onCommit={editarCandidatos}
        onCreate={(patches, index) => {
          let globalIndex: number | undefined
          if (index != null) {
            const ref = visibles[index]
            globalIndex = ref ? candidatos.indexOf(ref) : undefined
          }
          return agregarCandidatos(
            patches.map((p) => ({ ...(esp !== 'todas' ? { especialidad: esp } : {}), ...p })),
            globalIndex,
          )
        }}
        onDelete={(ids) => {
          eliminarCandidatos(ids)
          toast(ids.length === 1 ? 'Preparado eliminado.' : `${ids.length} preparados eliminados.`, { tone: 'ok', action: { label: 'Deshacer', run: () => undo() } })
        }}
        newRow={() => nuevoCandidato(esp !== 'todas' ? { especialidad: esp } : {})}
        newRowLabel="Escribe aquí para agregar una persona preparada"
        onUndo={() => undo()}
        onRedo={() => redo()}
        onNotice={(m, tone) => toast(m, { tone: tone === 'bad' ? 'bad' : 'ok' })}
        rowClass={(c) => (c.preparacionHasta && c.preparacionHasta < today() ? 'srow--dim' : undefined)}
        footer={
          <span>
            <strong>{visibles.length}</strong> de {candidatos.length} personas
          </span>
        }
      />

      {importar && <ImportDialog tipo="preparados" onClose={() => setImportar(false)} />}
    </div>
  )
}
