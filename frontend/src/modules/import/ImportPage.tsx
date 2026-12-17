import { useState } from 'react';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Upload } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { Button, FieldLabel, Surface } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/ToastContext';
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
  const { notify } = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [commitResult, setCommitResult] = useState<ImportCommitResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!authSession || authSession.user.role !== 'ADMIN') {
    return (
      <Surface className="p-6 max-w-xl">
        <p className="text-xs text-[#755C2A] leading-relaxed">
          La importación masiva desde Excel o CSV requiere iniciar sesión conectada con rol{' '}
          <strong className="text-[#252522]">ADMIN</strong> en la sección{' '}
          <strong className="text-[#252522]">Sincronización</strong>.
        </p>
      </Surface>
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
      notify({ tone: 'success', title: 'Importación ejecutada', description: res.message });
      await triggerSync();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al ejecutar la importación.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 max-w-5xl mx-auto animate-jc-in">
      {error && (
        <div className="rounded-xl border border-[#E8C5C2] bg-[#FBF1F0] p-4 text-xs text-[#B85C55]">
          {error}
        </div>
      )}

      {commitResult && (
        <div className="flex items-start gap-3 rounded-xl border border-[#C9DED3] bg-[#EDF4F0] p-4 text-xs text-[#477A65]">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-[#252522]">{commitResult.message}</p>
            <p className="mt-0.5 text-[#477A65]">
              Lote <span className="font-mono">{commitResult.batch_id}</span> ·{' '}
              {commitResult.idempotent_replay ? 'Reejecución idempotente (0 duplicados)' : 'Auditoría registrada'}
            </p>
          </div>
        </div>
      )}

      <Surface className="p-6 space-y-3">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 text-[#B49A62]" />
          <h3 className="font-display text-xl font-semibold text-[#252522]">
            1. Seleccionar archivo Excel (.xlsx) o CSV
          </h3>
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
            className="text-xs text-[#5E5B54]"
          />
          {busy && <span className="text-xs font-medium text-[#8E6F32]">Validando filas...</span>}
        </div>
      </Surface>

      {preview && (
        <>
          {preview.already_imported && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[#E4D3AD] bg-[#FBF8F0] p-4 text-xs text-[#755C2A]">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#B49A62] mt-0.5" />
              <span>
                Este archivo exacto (SHA-256 <code>{preview.file_hash.slice(0, 12)}…</code>) ya fue procesado anteriormente. Confirmar devolverá el resultado idempotente sin duplicar piezas.
              </span>
            </div>
          )}

          <Surface className="p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-xl font-semibold text-[#252522]">
                2. Mapeo de columnas
              </h3>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy || !file}
                onClick={() => file && void runPreview(file, mapping)}
              >
                Revalidar mapeo
              </Button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {MAPPABLE_FIELDS.map((f) => (
                <div key={f.key}>
                  <FieldLabel required={f.required}>{f.label}</FieldLabel>
                  <select
                    value={mapping[f.key] ?? ''}
                    onChange={(e) =>
                      setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))
                    }
                    className="jc-input !py-1.5 !text-xs"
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
          </Surface>

          <Surface className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-semibold text-[#252522]">
                  3. Vista previa y validaciones
                </h3>
                <p className="text-xs text-[#8C8981] mt-0.5 tabular-nums">
                  Total: <strong className="text-[#252522]">{preview.total_rows}</strong> · Válidas:{' '}
                  <strong className="text-[#477A65]">{preview.valid_rows}</strong> · Duplicadas:{' '}
                  <strong className="text-[#8E6F32]">{preview.duplicate_rows}</strong> · Errores:{' '}
                  <strong className="text-[#B85C55]">{preview.error_rows}</strong>
                </p>
              </div>
              <Button
                type="button"
                variant="primary"
                size="md"
                loading={busy}
                disabled={preview.valid_rows === 0 && !preview.already_imported}
                onClick={() => void handleCommit()}
              >
                <Upload className="h-4 w-4 text-[#D5C39A]" />
                Confirmar importación ({preview.valid_rows})
              </Button>
            </div>

            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#EFECE4] text-left text-[10px] font-semibold uppercase tracking-[0.09em] text-[#8C8981]">
                    <th className="py-2 pr-2">Fila</th>
                    <th className="py-2 px-2">Código</th>
                    <th className="py-2 px-2">Categoría</th>
                    <th className="py-2 px-2">Material</th>
                    <th className="py-2 px-2">Bruto / Metal (g)</th>
                    <th className="py-2 px-2">Resultado</th>
                    <th className="py-2 pl-2">Detalle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4F1EA]">
                  {preview.rows.map((r) => (
                    <tr key={r.row_number}>
                      <td className="py-2 pr-2 tabular-nums text-[#8C8981]">{r.row_number}</td>
                      <td className="py-2 px-2 font-mono font-semibold text-[#252522]">
                        {r.code || '—'}
                      </td>
                      <td className="py-2 px-2">{r.category || '—'}</td>
                      <td className="py-2 px-2">{r.material || '—'}</td>
                      <td className="py-2 px-2 font-mono tabular-nums">
                        {r.gross_weight_g ?? '—'} / {r.net_metal_weight_g ?? '—'}
                      </td>
                      <td className="py-2 px-2">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                            r.status === 'VALID'
                              ? 'bg-[#EDF4F0] text-[#477A65] border-[#C9DED3]'
                              : r.status === 'DUPLICATE'
                                ? 'bg-[#F8F2E4] text-[#8E6F32] border-[#E4D3AD]'
                                : 'bg-[#FBF1F0] text-[#B85C55] border-[#E8C5C2]'
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="py-2 pl-2 text-[#B85C55]">{r.errors.join(' · ') || 'OK'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Surface>
        </>
      )}
    </div>
  );
}
