import { useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, CopyCheck, Download, FileSpreadsheet, Upload } from 'lucide-react'
import { Dialog, useToast, MOD } from '../components/ui'
import { decodificar, descargar, leerPreparados, leerTabla, parseCSV, plantillaPreparados, plantillaTabla, type ResultadoImportacion } from '../data/csv'
import { getState } from '../data/store'
import { importarCandidatos, importarFilas } from '../data/actions'
import type { Candidato, Fila } from '../data/types'
import { fechaCorta } from '../data/format'

type Tipo = 'tabla' | 'preparados'

export function ImportDialog({ tipo, onClose, onImported }: { tipo: Tipo; onClose: () => void; onImported?: (fechas: string[]) => void }) {
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [archivo, setArchivo] = useState<string | null>(null)
  const [res, setRes] = useState<ResultadoImportacion<Fila> | ResultadoImportacion<Candidato> | null>(null)
  const [over, setOver] = useState(false)
  const [soloErrores, setSoloErrores] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const titulo = tipo === 'tabla' ? 'Importar tabla quirúrgica' : 'Importar pacientes preparados'

  const leer = async (file: File) => {
    setError(null)
    if (!/\.(csv|txt)$/i.test(file.name)) {
      setError('El archivo debe ser .csv. En Excel: Archivo › Guardar como › CSV.')
      return
    }
    const text = decodificar(await file.arrayBuffer())
    const rows = parseCSV(text)
    const s = getState()
    const r = tipo === 'tabla' ? leerTabla(rows, s.filas) : leerPreparados(rows, s.candidatos)
    if (!r.filas.length) {
      setError('El archivo no tiene filas para importar.')
      return
    }
    setArchivo(file.name)
    setRes(r)
    setSoloErrores(r.conError > 0)
  }

  const importar = () => {
    if (!res || !archivo) return
    const validas = res.filas.filter((f) => !f.errores.length && !f.duplicada).map((f) => f.valor)
    if (tipo === 'tabla') {
      const out = importarFilas(validas as Fila[], archivo)
      const fechas = [...new Set((validas as Fila[]).map((f) => f.fecha))].sort()
      toast(`${out.agregadas} ${out.agregadas === 1 ? 'cirugía importada' : 'cirugías importadas'}${out.omitidas ? `; ${out.omitidas} ya estaban y no se duplicaron` : ''}.`, { tone: 'ok' })
      onImported?.(fechas)
    } else {
      const out = importarCandidatos(validas as Candidato[], archivo)
      toast(`${out.agregadas} ${out.agregadas === 1 ? 'preparado importado' : 'preparados importados'}${out.omitidas ? `; ${out.omitidas} ya estaban` : ''}.`, { tone: 'ok' })
    }
    onClose()
  }

  const filas = res ? res.filas.filter((f) => !soloErrores || f.errores.length) : []

  return (
    <Dialog
      title={titulo}
      sub={tipo === 'tabla' ? 'Carga un CSV con fecha, hora, pabellón, especialidad, duración, paciente y teléfono de prueba.' : 'Carga un CSV con los pacientes preparados que pueden recibir un cupo liberado.'}
      onClose={onClose}
      width={res ? 860 : 620}
      foot={
        res ? (
          <>
            <button className="btn" onClick={() => (setRes(null), setArchivo(null))}>
              Elegir otro archivo
            </button>
            <button className="btn btn--primary" onClick={importar} disabled={res.validas === 0}>
              <Upload size={16} aria-hidden /> {res.validas === 0 ? 'No hay filas para importar' : `Importar ${res.validas} ${res.validas === 1 ? 'fila' : 'filas'}`}
            </button>
          </>
        ) : (
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
        )
      }
    >
      {!res ? (
        <>
          <div
            className={`dropzone${over ? ' is-over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setOver(false)
              const f = e.dataTransfer.files[0]
              if (f) void leer(f)
            }}
          >
            <span className="dropzone__icon">
              <FileSpreadsheet size={28} aria-hidden />
            </span>
            <strong>Arrastra el archivo CSV aquí</strong>
            <span className="muted">o</span>
            <button className="btn btn--primary" data-autofocus onClick={() => input.current?.click()}>
              <Upload size={16} aria-hidden /> Elegir archivo
            </button>
            <input
              ref={input}
              type="file"
              accept=".csv,.txt,text/csv"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void leer(f)
                e.target.value = ''
              }}
            />
          </div>
          {error && (
            <div className="banner banner--warn" role="alert">
              <AlertCircle size={18} aria-hidden />
              <span className="banner__text">{error}</span>
            </div>
          )}
          <div className="import-help">
            <div>
              <strong>¿No tienes el formato?</strong>
              <p className="muted">Descarga la plantilla, ábrela en Excel y complétala. Acepta coma o punto y coma.</p>
            </div>
            <button className="btn" onClick={() => descargar(tipo === 'tabla' ? 'plantilla_tabla_quirurgica.csv' : 'plantilla_preparados.csv', tipo === 'tabla' ? plantillaTabla() : plantillaPreparados())}>
              <Download size={16} aria-hidden /> Descargar plantilla
            </button>
          </div>
          <p className="muted" style={{ fontSize: 'var(--t-small)' }}>
            ¿Ya lo tienes abierto en Excel? Copia las filas y pégalas directo en la tabla con {MOD}+V.
          </p>
        </>
      ) : (
        <>
          <div className="import-summary">
            <div className="import-file">
              <FileSpreadsheet size={18} aria-hidden /> <strong>{archivo}</strong> <span className="muted">· {res.filas.length} filas leídas</span>
            </div>
            <div className="filters">
              <span className="chip chip--ok">
                <CheckCircle2 size={14} aria-hidden /> {res.validas} listas para importar
              </span>
              {res.conError > 0 && (
                <span className="chip chip--bad">
                  <AlertCircle size={14} aria-hidden /> {res.conError} con error
                </span>
              )}
              {res.duplicadas > 0 && (
                <span className="chip chip--info">
                  <CopyCheck size={14} aria-hidden /> {res.duplicadas} ya estaban: no se duplican
                </span>
              )}
            </div>
          </div>
          {res.conError > 0 && (
            <div className="banner banner--warn">
              <AlertCircle size={18} aria-hidden />
              <span className="banner__text">Las filas con error no se importan. Corrígelas en el archivo y vuelve a cargarlo: las que ya entraron no se duplicarán.</span>
              <label className="toggle-inline">
                <input type="checkbox" className="check" checked={soloErrores} onChange={(e) => setSoloErrores(e.target.checked)} /> Ver solo errores
              </label>
            </div>
          )}
          <div className="preview">
            <table className="preview__table">
              <thead>
                <tr>
                  <th>Línea</th>
                  <th>Estado</th>
                  {tipo === 'tabla' ? (
                    <>
                      <th>Fecha</th>
                      <th>Hora</th>
                      <th>Pabellón</th>
                      <th>Paciente</th>
                    </>
                  ) : (
                    <>
                      <th>Nombre</th>
                      <th>Especialidad</th>
                      <th>Pabellones</th>
                    </>
                  )}
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => {
                  const v = f.valor as Fila & Candidato
                  return (
                    <tr key={f.linea} className={f.errores.length ? 'is-error' : f.duplicada ? 'is-dup' : ''}>
                      <td className="tnum muted">{f.linea}</td>
                      <td>
                        {f.errores.length ? (
                          <span className="chip chip--bad">
                            <AlertCircle size={13} aria-hidden /> Error
                          </span>
                        ) : f.duplicada ? (
                          <span className="chip chip--info">Ya estaba</span>
                        ) : (
                          <span className="chip chip--ok">
                            <CheckCircle2 size={13} aria-hidden /> Lista
                          </span>
                        )}
                      </td>
                      {tipo === 'tabla' ? (
                        <>
                          <td className="tnum">{v.fecha ? fechaCorta(v.fecha) : '—'}</td>
                          <td className="tnum">{v.hora || '—'}</td>
                          <td>{v.pabellon || '—'}</td>
                          <td>{v.paciente || '—'}</td>
                        </>
                      ) : (
                        <>
                          <td>{v.nombre || '—'}</td>
                          <td>{v.especialidad || '—'}</td>
                          <td>{v.bloques?.join(', ') || '—'}</td>
                        </>
                      )}
                      <td className="preview__msg">{f.errores.length ? f.errores.join(' ') : f.duplicada ? 'Misma fila que una existente.' : ''}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Dialog>
  )
}
