import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUp,
  CheckCircle2,
  ChevronRight,
  Cloud,
  Database,
  Folder,
  FolderCog,
  FolderOpen,
  HardDrive,
  Image,
  Play,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { Button, FieldLabel, Surface } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/ToastContext';
import {
  apiBrowseBackupFolders,
  apiGetBackupStatus,
  apiPickBackupFolder,
  apiRunBackupNow,
  apiUpdateBackupConfig,
  apiVerifyLatestBackup,
  type BackupBrowseResponse,
  type BackupStatusResponse,
  type BackupVerifyResponse,
} from '../../services/apiClient';
import { formatDateTime } from '../../utils/formatters';

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function BackupsPage() {
  const { authSession, outboxPending } = useAppContext();
  const { notify } = useToast();

  const [statusData, setStatusData] = useState<BackupStatusResponse | null>(null);
  const [targetDir, setTargetDir] = useState('');
  const [retentionDays, setRetentionDays] = useState('30');
  const [loading, setLoading] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [pickingFolder, setPickingFolder] = useState(false);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseData, setBrowseData] = useState<BackupBrowseResponse | null>(null);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [runningBackup, setRunningBackup] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [lastVerification, setLastVerification] = useState<BackupVerifyResponse['verification'] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadBackupStatus() {
    if (!authSession || authSession.user.role !== 'ADMIN') return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiGetBackupStatus(authSession);
      setStatusData(data);
      setTargetDir(data.config.target_dir);
      setRetentionDays(String(data.config.retention_days));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo consultar el estado de respaldos.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadBackupStatus();
  }, [authSession]);

  if (!authSession || authSession.user.role !== 'ADMIN') {
    return (
      <Surface className="p-6 max-w-xl space-y-3">
        <div className="flex items-center gap-2 text-[#252522]">
          <HardDrive className="h-4 w-4 text-[#B49A62]" />
          <h3 className="font-display text-lg font-semibold">Acceso exclusivo de administración</h3>
        </div>
        <p className="text-xs text-[#6B6860] leading-relaxed">
          La configuración de carpeta de respaldo, ejecución de copias cifradas y verificación de recuperación
          requiere iniciar sesión como <strong className="text-[#252522]">ADMIN</strong> conectado al servidor.
        </p>
        {!authSession && (
          <Link
            to="/sincronizacion"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#252522] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#3B3A35] transition-colors"
          >
            Ir a Sincronización e iniciar sesión
          </Link>
        )}
      </Surface>
    );
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!authSession) return;
    const days = Number.parseInt(retentionDays, 10);
    if (!targetDir.trim()) {
      setError('Ingresa una ruta de carpeta válida para almacenar los respaldos.');
      return;
    }
    if (!Number.isFinite(days) || days < 1 || days > 3650) {
      setError('Los días de retención deben estar entre 1 y 3650.');
      return;
    }

    setSavingConfig(true);
    setError(null);
    try {
      const updated = await apiUpdateBackupConfig(authSession, {
        target_dir: targetDir.trim(),
        retention_days: days,
      });
      setStatusData(updated);
      setTargetDir(updated.config.target_dir);
      setRetentionDays(String(updated.config.retention_days));
      notify({
        tone: 'success',
        title: 'Carpeta de respaldo guardada',
        description: `Los respaldos manuales y automáticos se guardarán en ${updated.config.target_dir}.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo guardar la configuración de respaldos.';
      setError(msg);
      notify({ tone: 'error', title: 'Error al guardar carpeta', description: msg });
    } finally {
      setSavingConfig(false);
    }
  }

  async function openFolderBrowser(startPath?: string) {
    if (!authSession) return;
    setBrowseOpen(true);
    setBrowseLoading(true);
    setBrowseError(null);
    try {
      const res = await apiBrowseBackupFolders(authSession, startPath);
      setBrowseData(res);
    } catch (err) {
      setBrowseError(err instanceof Error ? err.message : 'No se pudieron listar las carpetas.');
    } finally {
      setBrowseLoading(false);
    }
  }

  async function handlePickNativeFolder() {
    if (!authSession) return;
    setPickingFolder(true);
    setError(null);
    try {
      // Opens native Explorer starting in Documents (or user's current folder if customized)
      const res = await apiPickBackupFolder(authSession);
      if (res.supported && res.selected_path) {
        setTargetDir(res.selected_path);
        notify({
          tone: 'success',
          title: 'Carpeta seleccionada',
          description: 'Haz clic en «Guardar carpeta y retención» para confirmar el cambio.',
        });
      } else if (!res.supported) {
        await openFolderBrowser();
      }
    } catch {
      await openFolderBrowser();
    } finally {
      setPickingFolder(false);
    }
  }

  async function handleRunBackupNow() {
    if (!authSession) return;
    setRunningBackup(true);
    setError(null);
    try {
      const res = await apiRunBackupNow(authSession);
      setStatusData({ config: res.config, history: res.history });
      notify({
        tone: 'success',
        title: 'Respaldo cifrado completado',
        description: `Base de datos (${formatBytes(res.database.encrypted_bytes)}) y ${res.photos.photo_records ?? 0} foto(s) protegidas con AES-256-GCM.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error ejecutando el respaldo.';
      setError(msg);
      notify({ tone: 'error', title: 'Fallo al respaldar', description: msg });
    } finally {
      setRunningBackup(false);
    }
  }

  async function handleVerifyRestore() {
    if (!authSession) return;
    setVerifying(true);
    setError(null);
    try {
      const res = await apiVerifyLatestBackup(authSession);
      setLastVerification(res.verification);
      if (statusData) {
        setStatusData({ ...statusData, history: res.history });
      }
      notify({
        tone: 'success',
        title: 'Restauración comprobada al 100%',
        description: `${res.verification.restored_items_count} prenda(s) y ${res.verification.verified_photo_hashes} hash(es) SHA-256 verificados sin errores.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo verificar la restauración.';
      setError(msg);
      notify({ tone: 'error', title: 'Verificación fallida', description: msg });
    } finally {
      setVerifying(false);
    }
  }

  const cfg = statusData?.config;
  const history = statusData?.history;
  const latestDb = history?.database_backups[0];
  const latestPhoto = history?.photos_backups[0];

  return (
    <div className="space-y-6">
      {outboxPending > 0 && (
        <div className="rounded-xl border border-[#DFC793] bg-[#FDF8EC] px-4 py-3 text-xs text-[#755C2A] flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#B49A62]" />
          <div>
            Tienes <strong>{outboxPending}</strong> operación(es) local(es) pendiente(s) de sincronizar. Los cambios
            que aún no se han enviado al servidor no quedan incluidos en el respaldo central hasta sincronizar.
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[#E8C5C2] bg-[#FBF1F0] px-4 py-3 text-xs text-[#B85C55]">
          {error}
        </div>
      )}

      {/* Executive Status Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Surface className="p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8C8981]">Estado de carpeta</p>
          <div className="mt-2 flex items-center gap-2">
            {cfg?.directory_health.writable ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-[#477A65]" />
                <span className="text-sm font-semibold text-[#252522]">Lista para escribir</span>
              </>
            ) : (
              <>
                <AlertTriangle className="h-4 w-4 text-[#B49A62]" />
                <span className="text-sm font-semibold text-[#755C2A]">
                  {loading ? 'Comprobando...' : 'Por inicializar'}
                </span>
              </>
            )}
          </div>
          <p className="mt-1 text-[11px] text-[#8C8981] tabular-nums">
            Espacio libre: {formatBytes(cfg?.directory_health.disk_free_bytes)}
          </p>
        </Surface>

        <Surface className="p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8C8981]">Cifrado y retención</p>
          <div className="mt-2 flex items-center gap-2">
            <ShieldCheck className={`h-4 w-4 ${cfg?.encryption_configured ? 'text-[#477A65]' : 'text-[#B85C55]'}`} />
            <span className="text-sm font-semibold text-[#252522]">
              {cfg?.encryption_configured ? 'AES-256-GCM activo' : 'Clave faltante'}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-[#8C8981] tabular-nums">
            Retención: {cfg?.retention_days ?? 30} días · Motor {cfg?.database_dialect ?? '—'}
          </p>
        </Surface>

        <Surface className="p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8C8981]">Último respaldo BD</p>
          <p className="mt-2 text-sm font-semibold text-[#252522] tabular-nums">
            {latestDb ? formatDateTime(latestDb.created_at) : 'Sin respaldos'}
          </p>
          <p className="mt-1 text-[11px] text-[#8C8981] tabular-nums">
            {latestDb ? `${formatBytes(latestDb.encrypted_bytes)} cifrados` : 'Ejecuta tu primer respaldo'}
          </p>
        </Surface>

        <Surface className="p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8C8981]">Último respaldo fotos</p>
          <p className="mt-2 text-sm font-semibold text-[#252522] tabular-nums">
            {latestPhoto ? formatDateTime(latestPhoto.created_at) : 'Sin respaldos'}
          </p>
          <p className="mt-1 text-[11px] text-[#8C8981] tabular-nums">
            {latestPhoto
              ? `${latestPhoto.photo_records ?? 0} foto(s) · ${formatBytes(latestPhoto.encrypted_bytes)}`
              : 'Respaldo independiente'}
          </p>
        </Surface>
      </div>

      {/* Main Configuration & Immediate Execution Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Folder Configuration Form */}
        <Surface className="lg:col-span-7 p-5 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <FolderCog className="h-4 w-4 text-[#B49A62]" />
                <h3 className="font-display text-lg font-semibold text-[#252522]">
                  Carpeta destino de respaldos
                </h3>
              </div>
              <p className="mt-1 text-xs text-[#8C8981] leading-relaxed">
                Elige dónde se guardarán las copias cifradas de la base de datos y las fotografías. Si apuntas a una
                carpeta de <strong>OneDrive</strong> o <strong>Google Drive</strong>, el equipo subirá los respaldos a
                la nube automáticamente.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void loadBackupStatus()}
              disabled={loading}
              aria-label="Actualizar estado de respaldos"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </Button>
          </div>

          <form onSubmit={handleSaveConfig} className="space-y-4">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <FieldLabel htmlFor="backup-target-dir">Ruta de la carpeta en el equipo</FieldLabel>
                <button
                  type="button"
                  onClick={() => void openFolderBrowser()}
                  className="text-[11px] font-medium text-[#8E6F32] hover:text-[#252522] underline underline-offset-2 transition-colors"
                >
                  Explorador integrado
                </button>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="backup-target-dir"
                  type="text"
                  required
                  value={targetDir}
                  onChange={(e) => setTargetDir(e.target.value)}
                  placeholder="Ej: C:\Users\Joyeria\Documents\Respaldos_Joyeria_Central"
                  className="jc-input font-mono text-xs flex-1"
                />
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void handlePickNativeFolder()}
                  disabled={pickingFolder}
                  className="shrink-0 justify-center"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[#B49A62]" />
                  {pickingFolder ? 'Abriendo Documentos...' : 'Examinar carpeta...'}
                </Button>
              </div>
              {cfg && targetDir.trim().toLowerCase() !== cfg.target_dir.toLowerCase() && (
                <p className="mt-1.5 text-[11px] font-medium text-[#477A65]">
                  Nueva ruta lista. Haz clic en «Guardar carpeta y retención» para aplicarla.
                </p>
              )}
              {cfg?.directory_health.error && targetDir.trim().toLowerCase() === cfg.target_dir.toLowerCase() && (
                <p className="mt-1.5 text-[11px] text-[#8E6F32]">{cfg.directory_health.error}</p>
              )}
            </div>

            {cfg && cfg.suggested_dirs.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-medium text-[#6B6860]">
                  Carpetas detectadas en este equipo (clic para seleccionar):
                </p>
                <div className="flex flex-wrap gap-2">
                  {cfg.suggested_dirs.map((item) => {
                    const isSelected = targetDir.trim().toLowerCase() === item.path.toLowerCase();
                    return (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => setTargetDir(item.path)}
                        title={item.path}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                          isSelected
                            ? 'border-[#B49A62] bg-[#FBF7EE] text-[#252522]'
                            : 'border-[#E5E0D5] bg-[#FAF8F4] text-[#5E5B54] hover:border-[#D5C39A] hover:text-[#252522]'
                        }`}
                      >
                        {item.kind === 'cloud' ? (
                          <Cloud className="h-3.5 w-3.5 text-[#477A65]" />
                        ) : (
                          <HardDrive className="h-3.5 w-3.5 text-[#B49A62]" />
                        )}
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <FieldLabel htmlFor="backup-retention-days">Días de retención</FieldLabel>
                <input
                  id="backup-retention-days"
                  type="number"
                  min={1}
                  max={3650}
                  required
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(e.target.value)}
                  className="jc-input tabular-nums"
                />
                <p className="mt-1 text-[11px] text-[#8C8981]">Recomendado: 30 días mínimo.</p>
              </div>

              <div className="flex items-end">
                <Button type="submit" disabled={savingConfig} className="w-full sm:w-auto">
                  {savingConfig ? 'Validando y guardando...' : 'Guardar carpeta y retención'}
                </Button>
              </div>
            </div>
          </form>
        </Surface>

        {/* Actions & Restore Proof Card */}
        <Surface className="lg:col-span-5 p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#477A65]" />
              <h3 className="font-display text-lg font-semibold text-[#252522]">
                Ejecución y prueba de recuperación
              </h3>
            </div>
            <p className="text-xs text-[#6B6860] leading-relaxed">
              Un respaldo solo se considera confiable cuando se comprueba que puede descifrarse y restaurarse sin
              pérdida de registros ni fotografías.
            </p>

            <div className="space-y-2.5 pt-1">
              <Button
                type="button"
                onClick={() => void handleRunBackupNow()}
                disabled={runningBackup || !cfg?.encryption_configured}
                className="w-full justify-center"
              >
                <Play className="h-3.5 w-3.5 text-[#D5C39A]" />
                {runningBackup ? 'Generando respaldo cifrado...' : 'Hacer respaldo ahora'}
              </Button>

              <Button
                type="button"
                variant="secondary"
                onClick={() => void handleVerifyRestore()}
                disabled={verifying || !latestDb || !latestPhoto}
                className="w-full justify-center"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-[#477A65]" />
                {verifying ? 'Descifrando y comprobando SHA-256...' : 'Verificar restauración del último respaldo'}
              </Button>
            </div>

            {lastVerification && (
              <div className="rounded-xl border border-[#C6DDD3] bg-[#F2F8F5] p-3.5 space-y-1.5 text-xs text-[#2E5746]">
                <div className="flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-[#477A65]" />
                  Restauración comprobada correctamente
                </div>
                <p className="text-[11px] tabular-nums">
                  Prendas restauradas: <strong>{lastVerification.restored_items_count}</strong> · Categorías:{' '}
                  <strong>{lastVerification.restored_categories_count}</strong> · Auditoría:{' '}
                  <strong>{lastVerification.restored_audit_count}</strong>
                </p>
                <p className="text-[11px] tabular-nums">
                  Fotografías verificadas (SHA-256): <strong>{lastVerification.verified_photo_hashes}</strong> /{' '}
                  {lastVerification.restored_photos_count} · Tiempo: {lastVerification.duration_ms} ms
                </p>
              </div>
            )}
          </div>

          <div className="rounded-lg border border-[#EFECE4] bg-[#FAF8F4] p-3 text-[11px] text-[#6B6860] leading-relaxed">
            <strong className="text-[#252522]">Respaldo automático diario:</strong> la tarea programada de Windows (
            <code className="font-mono text-[10.5px]">schedule_windows_task.ps1</code>) leerá automáticamente esta misma
            carpeta y retención.
          </div>
        </Surface>
      </div>

      {/* Backup History Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Surface className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-[#B49A62]" />
              <h3 className="font-display text-base font-semibold text-[#252522]">Respaldos de base de datos</h3>
            </div>
            <span className="text-[11px] text-[#8C8981] tabular-nums">
              {history?.database_backups.length ?? 0} archivo(s)
            </span>
          </div>

          {!history || history.database_backups.length === 0 ? (
            <p className="text-xs text-[#8C8981] py-4">
              Aún no hay respaldos de base de datos en esta carpeta. Haz clic en <strong>Hacer respaldo ahora</strong>.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#EFECE4] text-left text-[10px] uppercase tracking-wider text-[#8C8981]">
                    <th className="py-2 pr-3">Fecha</th>
                    <th className="py-2 pr-3">Archivo cifrado</th>
                    <th className="py-2 text-right">Tamaño</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4F1EA]">
                  {history.database_backups.slice(0, 10).map((b) => (
                    <tr key={b.encrypted_filename}>
                      <td className="py-2 pr-3 whitespace-nowrap text-[#5E5B54] tabular-nums">
                        {formatDateTime(b.created_at)}
                      </td>
                      <td className="py-2 pr-3 font-mono text-[11px] text-[#252522] truncate max-w-[200px]">
                        {b.encrypted_filename}
                      </td>
                      <td className="py-2 text-right whitespace-nowrap text-[#5E5B54] tabular-nums">
                        {formatBytes(b.encrypted_bytes)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Surface>

        <Surface className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Image className="h-4 w-4 text-[#B49A62]" />
              <h3 className="font-display text-base font-semibold text-[#252522]">
                Respaldos independientes de fotografías
              </h3>
            </div>
            <span className="text-[11px] text-[#8C8981] tabular-nums">
              {history?.photos_backups.length ?? 0} archivo(s)
            </span>
          </div>

          {!history || history.photos_backups.length === 0 ? (
            <p className="text-xs text-[#8C8981] py-4">
              Aún no hay respaldos de fotografías en esta carpeta. Se generan automáticamente junto con la base de datos.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#EFECE4] text-left text-[10px] uppercase tracking-wider text-[#8C8981]">
                    <th className="py-2 pr-3">Fecha</th>
                    <th className="py-2 pr-3">Fotos</th>
                    <th className="py-2 text-right">Tamaño</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4F1EA]">
                  {history.photos_backups.slice(0, 10).map((p) => (
                    <tr key={p.encrypted_filename}>
                      <td className="py-2 pr-3 whitespace-nowrap text-[#5E5B54] tabular-nums">
                        {formatDateTime(p.created_at)}
                      </td>
                      <td className="py-2 pr-3 text-[#252522] tabular-nums">
                        {p.photo_records ?? 0} registro(s) ({p.objects_archived ?? 0} obj.)
                      </td>
                      <td className="py-2 text-right whitespace-nowrap text-[#5E5B54] tabular-nums">
                        {formatBytes(p.encrypted_bytes)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Surface>
      </div>

      {/* In-app Folder Explorer Modal (always available + automatic fallback for remote/mobile/Linux) */}
      {browseOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#252522]/45 backdrop-blur-[2px] p-4"
          onClick={() => setBrowseOpen(false)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl border border-[#E5E0D5] bg-white shadow-2xl overflow-hidden animate-jc-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#EFECE4] bg-[#FAF8F4]">
              <div className="flex items-center gap-2">
                <FolderOpen className="h-4 w-4 text-[#B49A62]" />
                <h3 className="font-display text-lg font-semibold text-[#252522]">
                  Seleccionar carpeta de respaldo
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setBrowseOpen(false)}
                aria-label="Cerrar explorador"
                className="rounded-lg p-1.5 text-[#8C8981] hover:bg-[#EFECE4] hover:text-[#252522]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {browseData && (
                <div className="flex flex-wrap gap-1.5">
                  {browseData.quick_roots.map((root) => (
                    <button
                      key={root.path}
                      type="button"
                      onClick={() => void openFolderBrowser(root.path)}
                      className="rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] px-2.5 py-1 text-[11px] font-medium text-[#5E5B54] hover:border-[#B49A62] hover:text-[#252522] transition-colors"
                    >
                      {root.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2 rounded-lg border border-[#E5E0D5] bg-[#F8F6F1] px-3 py-2">
                <button
                  type="button"
                  disabled={!browseData?.parent_path || browseLoading}
                  onClick={() => browseData?.parent_path && void openFolderBrowser(browseData.parent_path)}
                  title="Subir a carpeta superior"
                  className="inline-flex items-center gap-1 rounded-md border border-[#E5E0D5] bg-white px-2 py-1 text-[11px] font-medium text-[#252522] hover:border-[#B49A62] disabled:opacity-40"
                >
                  <ArrowUp className="h-3 w-3" />
                  Subir
                </button>
                <span className="font-mono text-xs text-[#252522] truncate flex-1">
                  {browseData?.current_path ?? 'Cargando...'}
                </span>
              </div>

              {browseError && (
                <div className="rounded-lg border border-[#E8C5C2] bg-[#FBF1F0] px-3 py-2 text-xs text-[#B85C55]">
                  {browseError}
                </div>
              )}

              <div className="max-h-64 overflow-y-auto rounded-xl border border-[#EFECE4] divide-y divide-[#F4F1EA]">
                {browseLoading ? (
                  <p className="p-4 text-xs text-[#8C8981]">Leyendo carpetas...</p>
                ) : browseData && browseData.folders.length === 0 ? (
                  <p className="p-4 text-xs text-[#8C8981]">
                    No hay subcarpetas aquí. Puedes seleccionar esta carpeta directamente.
                  </p>
                ) : (
                  browseData?.folders.map((folder) => (
                    <button
                      key={folder.path}
                      type="button"
                      onClick={() => void openFolderBrowser(folder.path)}
                      className="w-full flex items-center justify-between px-3.5 py-2.5 text-left text-xs text-[#252522] hover:bg-[#FAF8F4] transition-colors"
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Folder className="h-4 w-4 text-[#B49A62] shrink-0" />
                        <span className="truncate font-medium">{folder.name}</span>
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 text-[#8C8981] shrink-0" />
                    </button>
                  ))
                )}
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-1">
                <p className="text-[11px] text-[#8C8981]">
                  Se guardará el respaldo en la carpeta abierta actualmente.
                </p>
                <div className="flex items-center justify-end gap-2">
                  <Button type="button" variant="secondary" onClick={() => setBrowseOpen(false)}>
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    disabled={!browseData?.current_path}
                    onClick={() => {
                      if (!browseData?.current_path) return;
                      setTargetDir(browseData.current_path);
                      setBrowseOpen(false);
                      notify({
                        tone: 'success',
                        title: 'Carpeta seleccionada',
                        description: 'Haz clic en «Guardar carpeta y retención» para confirmar.',
                      });
                    }}
                  >
                    Seleccionar esta carpeta
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
