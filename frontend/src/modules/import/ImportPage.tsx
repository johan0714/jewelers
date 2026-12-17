import { useState } from 'react';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Upload } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import {
  apiImportCommit,
  apiImportPreview,
  type ImportCommitResponse,
  type ImportPreviewResponse,
} from '../../services/apiClient';

const MAPPABLE_FIELDS: Array<{ key: string; label: string; required?: boolean }> = [
  { key: 'code', label: 'Código único', required: true },
  { key: 'category', label: 'Categoría', required: true },
  { key: 'material', label: 'Material', required: true },
  { key: 'purity', label: 'Pureza' },
  { key: 'finish', label: 'Acabado', required: true },
  { key: 'gross_weight_g', label: 'Peso bruto (g)', required: true },
  { key: 'net_metal_weight_g', label: 'Peso neto metal (g)', required: true },
  { key: 'status', label: 'Estado' },
  { key: 'ring_size', label: 'Talla anillo (3–16)' },
  { key: 'length_cm', label: 'Largo (cm)' },
  { key: 'width_mm', label: 'Ancho (mm)' },
  { key: 'observations', label: 'Observaciones' },
];

export function ImportPage() {
  const { authSession, triggerSync } = useAppContext();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [commitResult, setCommitResult] = useState<ImportCommitResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!authSession || authSession.user.role !== 'ADMIN') {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
        La importación masiva desde Excel/CSV requiere iniciar sesión conectada con rol{' '}
        <strong>ADMIN</strong> en la sección <strong>Cola Offline / Sincronización</strong>.
      </div>
    );
  }

  async function runPreview(selectedFile: File, customMapping?: Record<string, string>) {
    if (!authSession) return;
    setBusy(true);
    setError(null);
    setCommitResult(null);
    try {
      const res = await apiImportPreview(authSession, selectedFile, customMapping);
      setPreview(res);
      setMapping(res.column_mapping);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo analizar el archivo.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCommit() {
    if (!authSession || !file) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiImportCommit(authSession, file, mapping);
      setCommitResult(res);
      await triggerSync();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al ejecutar la importación.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      <div>
        <h2 className="text-xl font-bold text-[#1e242b]">Importación Masiva (Excel y CSV)</h2>
        <p className="text-sm text-[#5b6470]">
          Mapeo de columnas, validación, detección de duplicados, vista previa e importación idempotente auditada.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {error}
        </div>
      )}

      {commitResult && (
        <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700 mt-0.5" />
          <div>
            <p className="font-bold">{commitResult.message}</p>
            <p className="text-xs mt-1">
              Lote: <span className="font-mono">{commitResult.batch_id}</span> ·{' '}
              {commitResult.idempotent_replay ? 'Reejecución idempotente (0 duplicados)' : 'Auditoría registrada'}
            </p>
          </div>
        </div>
      )}

      {/* Step 1: Select file */}
      <section className="rounded-xl border border-[#e7e5e0] bg-white p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold">
          <FileSpreadsheet className="h-4 w-4 text-[#9a7b3e]" />
          <span>1. Seleccionar archivo (.xlsx o .csv)</span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="file"
            accept=".xlsx,.csv"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              if (f) void runPreview(f);
            }}
            className="text-sm"
          />
          {busy && <span className="text-xs text-[#7d622e] font-semibold">Validando filas...</span>}
        </div>
      </section>

      {/* Step 2 & 3: Column Mapping + Validation Preview */}
      {preview && (
        <>
          {preview.already_imported && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
              <span>
                Este archivo exacto (SHA-256 <code>{preview.file_hash.slice(0, 12)}…</code>) ya fue importado previamente. Al confirmar se devolverá el resultado idempotente sin crear duplicados.
              </span>
            </div>
          )}

          <section className="rounded-xl border border-[#e7e5e0] bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold">2. Asociar columnas del archivo</h3>
              <button
                type="button"
                disabled={busy || !file}
                onClick={() => file && void runPreview(file, mapping)}
                className="rounded-lg border border-[#d6d3cc] px-3 py-1.5 text-xs font-semibold hover:bg-[#faf9f7]"
              >
                Revalidar con este mapeo
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {MAPPABLE_FIELDS.map((f) => (
                <div key={f.key}>
                  <label className="block text-xs font-semibold text-[#5b6470] mb-1">
                    {f.label} {f.required ? '*' : ''}
                  </label>
                  <select
                    value={mapping[f.key] ?? ''}
                    onChange={(e) =>
                      setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))
                    }
                    className="w-full rounded-lg border border-[#d6d3cc] px-2.5 py-1.5 text-xs"
                  >
                    <option value="">— Sin asignar —</option>
                    {preview.detected_columns.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-[#e7e5e0] bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold">3. Vista previa y detección de errores</h3>
                <p className="text-xs text-[#5b6470]">
                  Total: <strong>{preview.total_rows}</strong> · Válidas:{' '}
                  <strong className="text-emerald-700">{preview.valid_rows}</strong> · Duplicadas:{' '}
                  <strong className="text-amber-700">{preview.duplicate_rows}</strong> · Con error:{' '}
                  <strong className="text-rose-700">{preview.error_rows}</strong>
                </p>
              </div>
              <button
                type="button"
                disabled={busy || (preview.valid_rows === 0 && !preview.already_imported)}
                onClick={() => void handleCommit()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#9a7b3e] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7d622e] disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                Confirmar importación ({preview.valid_rows} válidas)
              </button>
            </div>

            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#e7e5e0] text-left uppercase text-[#5b6470]">
                    <th className="py-2 pr-2">Fila</th>
                    <th className="py-2 px-2">Código</th>
                    <th className="py-2 px-2">Categoría</th>
                    <th className="py-2 px-2">Material</th>
                    <th className="py-2 px-2">Bruto / Metal (g)</th>
                    <th className="py-2 px-2">Validación</th>
                    <th className="py-2 pl-2">Detalle</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((r) => (
                    <tr key={r.row_number} className="border-b border-[#f1efea] last:border-0">
                      <td className="py-2 pr-2">{r.row_number}</td>
                      <td className="py-2 px-2 font-mono font-semibold">{r.code || '—'}</td>
                      <td className="py-2 px-2">{r.category || '—'}</td>
                      <td className="py-2 px-2">{r.material || '—'}</td>
                      <td className="py-2 px-2 font-mono">
                        {r.gross_weight_g ?? '—'} / {r.net_metal_weight_g ?? '—'}
                      </td>
                      <td className="py-2 px-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            r.status === 'VALID'
                              ? 'bg-emerald-50 text-emerald-800'
                              : r.status === 'DUPLICATE'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-rose-50 text-rose-800'
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="py-2 pl-2 text-rose-700">{r.errors.join(' · ') || 'OK'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
