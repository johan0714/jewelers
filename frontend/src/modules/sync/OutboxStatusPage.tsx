import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Database,
  HardDrive,
  KeyRound,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { SyncStatusBadge } from '../../components/StatusBadges';
import { Button, ConfirmModal, FieldLabel, Surface } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/ToastContext';
import {
  getPhotoStorageStats,
  pruneSyncedFullPhotoBlobs,
  type PhotoStorageStats,
} from '../../database/repositories/photoRepository';
import {
  apiAuthorizeDevice,
  apiChangeOwnPassword,
  apiListDevices,
  apiLogin,
  apiRevokeDevice,
} from '../../services/apiClient';
import {
  listUnresolvedConflicts,
  resolveConflictManually,
} from '../../sync/conflictResolver';
import { listPendingOutboxOperations } from '../../sync/outbox';
import type { DeviceInfo, OutboxOperation, SyncConflictRecord } from '../../types/domain';
import { formatBytes, formatDateTime } from '../../utils/formatters';

export function OutboxStatusPage() {
  const {
    config,
    authSession,
    setAuthSession,
    syncing,
    lastSyncAt,
    lastSyncMessage,
    triggerSync,
    refreshState,
  } = useAppContext();
  const { notify } = useToast();

  const [operations, setOperations] = useState<OutboxOperation[]>([]);
  const [conflicts, setConflicts] = useState<SyncConflictRecord[]>([]);
  const [photoStats, setPhotoStats] = useState<PhotoStorageStats | null>(null);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [loading, setLoading] = useState(true);

  const [apiBaseUrl, setApiBaseUrl] = useState(
    authSession?.api_base_url ?? 'http://127.0.0.1:8000',
  );
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [fieldChoices, setFieldChoices] = useState<
    Record<string, Record<string, 'local' | 'server'>>
  >({});

  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [deviceToRevoke, setDeviceToRevoke] = useState<DeviceInfo | null>(null);

  // Change own password form
  const [showChangePass, setShowChangePass] = useState(false);
  const [currentPass, setCurrentPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [passError, setPassError] = useState<string | null>(null);
  const [passBusy, setPassBusy] = useState(false);

  async function reloadLocal() {
    setLoading(true);
    const [ops, confs, photos] = await Promise.all([
      listPendingOutboxOperations(),
      listUnresolvedConflicts(),
      getPhotoStorageStats(),
    ]);
    setOperations(ops.reverse());
    setConflicts(confs);
    setPhotoStats(photos);
    setLoading(false);
  }

  async function reloadDevices() {
    if (!authSession || authSession.user.role !== 'ADMIN' || authSession.device_revoked) {
      setDevices([]);
      return;
    }
    try {
      const list = await apiListDevices(authSession);
      setDevices(list);
    } catch {
      // Offline or unreachable
    }
  }

  useEffect(() => {
    void reloadLocal();
  }, [lastSyncAt, syncing]);

  useEffect(() => {
    void reloadDevices();
  }, [authSession]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!config) return;
    setAuthError(null);
    setAuthBusy(true);
    try {
      const session = await apiLogin({
        apiBaseUrl,
        username,
        password,
        deviceId: config.device_id,
        deviceName: config.device_name,
        platform: navigator.userAgent.includes('Android') ? 'ANDROID' : 'WINDOWS',
      });
      await setAuthSession(session);
      setPassword('');
      notify({ tone: 'success', title: 'Sesión conectada', description: 'Iniciando sincronización...' });
      await triggerSync();
      await reloadLocal();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Error al iniciar sesión.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleResolveConflict(conflict: SyncConflictRecord) {
    const choices = fieldChoices[conflict.operation_id] ?? {};
    const resolvedChanges: Record<string, unknown> = {};
    for (const field of conflict.conflicting_fields) {
      const pick = choices[field] ?? 'server';
      resolvedChanges[field] =
        pick === 'local' ? conflict.client_values[field] : conflict.server_values[field];
    }
    await resolveConflictManually(conflict.operation_id, resolvedChanges);
    await refreshState();
    await triggerSync();
    await reloadLocal();
    notify({ tone: 'success', title: 'Conflicto resuelto y enviado al servidor' });
  }

  async function confirmRevokeDevice() {
    if (!authSession || !deviceToRevoke) return;
    await apiRevokeDevice(authSession, deviceToRevoke.id);
    notify({ tone: 'info', title: `Dispositivo "${deviceToRevoke.device_name}" revocado` });
    setDeviceToRevoke(null);
    await reloadDevices();
  }

  async function handlePruneCache() {
    const res = await pruneSyncedFullPhotoBlobs();
    await reloadLocal();
    notify({
      tone: 'success',
      title: 'Caché local optimizada',
      description: `${res.prunedCount} foto(s) sincronizada(s) liberaron ${formatBytes(res.freedBytes)}. Las fotos pendientes permanecen intactas.`,
    });
  }

  async function handleChangeOwnPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!authSession) return;
    setPassError(null);
    if (newPass.length < 8) {
      setPassError('La nueva contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (newPass !== confirmPass) {
      setPassError('La confirmación no coincide con la nueva contraseña.');
      return;
    }
    setPassBusy(true);
    try {
      const res = await apiChangeOwnPassword(authSession, currentPass, newPass);
      setCurrentPass('');
      setNewPass('');
      setConfirmPass('');
      setShowChangePass(false);
      notify({ tone: 'success', title: res.message });
    } catch (err) {
      setPassError(err instanceof Error ? err.message : 'No se pudo cambiar la contraseña.');
    } finally {
      setPassBusy(false);
    }
  }

  return (
    <div className="space-y-5 animate-jc-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-[#8C8981]">
          Cola Outbox idempotente, resolución manual de conflictos y administración de dispositivos.
        </p>
        {authSession && !authSession.device_revoked && (
          <Button
            type="button"
            variant="primary"
            size="md"
            loading={syncing}
            onClick={() =>
              void triggerSync().then((res) => {
                void reloadLocal();
                notify({
                  tone: res.status === 'OK' ? 'success' : 'error',
                  title: res.message,
                });
              })
            }
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#D5C39A] ${syncing ? 'animate-spin' : ''}`} />
            Sincronizar ahora
          </Button>
        )}
      </div>

      {authSession?.device_revoked && (
        <div className="flex items-start gap-3 rounded-xl border border-[#E8C5C2] bg-[#FBF1F0] p-4 text-xs text-[#B85C55]">
          <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-sm">Dispositivo revocado por un administrador</p>
            <p className="mt-0.5 leading-relaxed">
              El servidor no aceptará nuevos envíos desde este dispositivo. Tus{' '}
              <strong>{operations.length} operaciones locales pendientes</strong> se conservan intactas hasta reautorización.
            </p>
          </div>
        </div>
      )}

      {lastSyncMessage && (
        <Surface className="px-4 py-3 text-xs text-[#5E5B54] flex flex-wrap justify-between gap-2">
          <span>
            <strong className="text-[#252522]">Último estado:</strong> {lastSyncMessage}
          </span>
          {lastSyncAt && <span className="font-mono text-[11px] text-[#8C8981]">{formatDateTime(lastSyncAt)}</span>}
        </Surface>
      )}

      {/* Server Auth & Session */}
      <Surface className="p-6">
        {!authSession ? (
          <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
            <div className="flex items-center gap-2">
              <LogIn className="h-4 w-4 text-[#B49A62]" />
              <h3 className="font-display text-xl font-semibold text-[#252522]">
                Conectar con Servidor Central
              </h3>
            </div>
            <p className="text-xs text-[#8C8981]">
              El inicio de sesión inicial requiere conexión. Luego el dispositivo opera offline de forma protegida y sincroniza automáticamente al reconectar.
            </p>
            {authError && (
              <div className="rounded-lg border border-[#E8C5C2] bg-[#FBF1F0] px-3 py-2 text-xs text-[#B85C55]">
                {authError}
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              <div>
                <FieldLabel required>URL del Servidor API</FieldLabel>
                <input
                  type="url"
                  required
                  value={apiBaseUrl}
                  onChange={(e) => setApiBaseUrl(e.target.value)}
                  className="jc-input font-mono text-xs"
                />
              </div>
              <div>
                <FieldLabel required>Usuario</FieldLabel>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  className="jc-input"
                />
              </div>
              <div>
                <FieldLabel required>Contraseña</FieldLabel>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="jc-input"
                />
              </div>
            </div>
            <Button type="submit" variant="primary" size="md" loading={authBusy}>
              <LogIn className="h-4 w-4 text-[#D5C39A]" />
              Iniciar sesión y sincronizar
            </Button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#477A65]" />
                  <h3 className="font-display text-xl font-semibold text-[#252522]">
                    {authSession.user.full_name} ({authSession.user.role})
                  </h3>
                </div>
                <p className="text-xs text-[#8C8981]">
                  Servidor: <strong className="font-mono text-[#252522]">{authSession.api_base_url}</strong> · Dispositivo:{' '}
                  <strong className="text-[#252522]">{authSession.device.device_name}</strong> · Sesión offline válida hasta:{' '}
                  {formatDateTime(authSession.offline_session_expires_at)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!authSession.device_revoked && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setShowChangePass((v) => !v);
                      setPassError(null);
                    }}
                  >
                    <KeyRound className="h-3.5 w-3.5 text-[#B49A62]" />
                    Cambiar contraseña
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setLogoutModalOpen(true)}
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Desvincular sesión
                </Button>
              </div>
            </div>

            {showChangePass && (
              <form
                onSubmit={(e) => void handleChangeOwnPassword(e)}
                className="animate-jc-in pt-4 border-t border-[#EFECE4] space-y-3"
              >
                <p className="text-xs font-semibold text-[#252522]">
                  Cambiar mi contraseña de acceso
                </p>
                {passError && (
                  <div className="rounded-lg border border-[#E8C5C2] bg-[#FBF1F0] px-3 py-2 text-xs text-[#B85C55]">
                    {passError}
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <FieldLabel required>Contraseña actual</FieldLabel>
                    <input
                      type="password"
                      required
                      value={currentPass}
                      onChange={(e) => setCurrentPass(e.target.value)}
                      className="jc-input"
                    />
                  </div>
                  <div>
                    <FieldLabel required>Nueva contraseña (mín. 8)</FieldLabel>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPass}
                      onChange={(e) => setNewPass(e.target.value)}
                      className="jc-input"
                    />
                  </div>
                  <div>
                    <FieldLabel required>Confirmar nueva contraseña</FieldLabel>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={confirmPass}
                      onChange={(e) => setConfirmPass(e.target.value)}
                      className="jc-input"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowChangePass(false)}
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" variant="primary" size="sm" loading={passBusy}>
                    Actualizar contraseña
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </Surface>

      {/* Conflicts Panel */}
      {conflicts.length > 0 && (
        <Surface className="p-6 border-[#E8C5C2] bg-[#FBF1F0]/60 space-y-4">
          <div className="flex items-center gap-2 text-[#B85C55]">
            <AlertTriangle className="h-4 w-4" />
            <h3 className="font-display text-xl font-semibold">
              Conflictos Pendientes de Resolución ({conflicts.length})
            </h3>
          </div>
          {conflicts.map((conflict) => (
            <div
              key={conflict.operation_id}
              className="rounded-xl border border-[#E8C5C2] bg-white p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#252522]">
                  Entidad <span className="font-mono">{conflict.entity_id.slice(0, 8)}</span> ·{' '}
                  {conflict.conflict_type}
                </p>
                <span className="text-[11px] font-mono text-[#8C8981]">
                  Base v{conflict.base_version ?? '?'} vs Servidor v{conflict.server_version ?? '?'}
                </span>
              </div>
              <p className="text-xs text-[#B85C55]">{conflict.message}</p>

              <div className="space-y-2">
                {conflict.conflicting_fields.map((field) => {
                  const selected = fieldChoices[conflict.operation_id]?.[field] ?? 'server';
                  return (
                    <div
                      key={field}
                      className="grid grid-cols-1 md:grid-cols-3 gap-2 rounded-lg border border-[#EFECE4] bg-[#FAF8F4] p-3 text-xs items-center"
                    >
                      <div className="font-mono font-semibold text-[#252522]">{field}</div>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name={`${conflict.operation_id}-${field}`}
                          checked={selected === 'local'}
                          onChange={() =>
                            setFieldChoices((prev) => ({
                              ...prev,
                              [conflict.operation_id]: {
                                ...(prev[conflict.operation_id] ?? {}),
                                [field]: 'local',
                              },
                            }))
                          }
                          className="accent-[#252522]"
                        />
                        <span>
                          <strong>Local:</strong> {JSON.stringify(conflict.client_values[field])}
                        </span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name={`${conflict.operation_id}-${field}`}
                          checked={selected === 'server'}
                          onChange={() =>
                            setFieldChoices((prev) => ({
                              ...prev,
                              [conflict.operation_id]: {
                                ...(prev[conflict.operation_id] ?? {}),
                                [field]: 'server',
                              },
                            }))
                          }
                          className="accent-[#252522]"
                        />
                        <span>
                          <strong>Servidor:</strong> {JSON.stringify(conflict.server_values[field])}
                        </span>
                      </label>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => void handleResolveConflict(conflict)}
                >
                  Confirmar resolución y reenviar
                </Button>
              </div>
            </div>
          ))}
        </Surface>
      )}

      {/* Telemetry Strip */}
      <Surface className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#EFECE4]">
        <div className="p-5">
          <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#8C8981]">
            <Database className="h-3.5 w-3.5 text-[#B49A62]" />
            Cola Outbox
          </div>
          <p className="mt-2 font-display text-3xl font-semibold text-[#252522] tabular-nums">
            {operations.length}
          </p>
          <p className="text-[11px] text-[#8C8981] mt-1">Conservadas con UUID idempotente</p>
        </div>

        <div className="p-5">
          <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#8C8981]">
            <HardDrive className="h-3.5 w-3.5 text-[#B49A62]" />
            Fotografías y espacio local
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#252522] tabular-nums">
            {formatBytes(photoStats?.localPhotoBytes ?? 0)}
          </p>
          <p className="text-[11px] text-[#8C8981] mt-1">
            {photoStats?.pendingPhotos ?? 0} pendientes · {photoStats?.syncedPhotos ?? 0} sincronizadas
          </p>
          {(photoStats?.syncedPhotos ?? 0) > 0 && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mt-2.5"
              onClick={() => void handlePruneCache()}
            >
              Liberar caché sincronizada
            </Button>
          )}
        </div>

        <div className="p-5">
          <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#8C8981]">
            <Smartphone className="h-3.5 w-3.5 text-[#B49A62]" />
            Identidad del Dispositivo
          </div>
          <p className="mt-2 text-sm font-semibold text-[#252522] truncate">
            {authSession?.device.device_name ?? config?.device_name ?? '—'}
          </p>
          <p className="text-[10.5px] font-mono text-[#8C8981] truncate mt-1">
            {authSession?.device.id ?? config?.device_id ?? '—'}
          </p>
        </div>
      </Surface>

      {/* Admin Devices */}
      {authSession?.user.role === 'ADMIN' && devices.length > 0 && (
        <Surface className="p-6 overflow-x-auto">
          <h3 className="font-display text-xl font-semibold text-[#252522] mb-4">
            Dispositivos Registrados
          </h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#EFECE4] text-left text-[10px] font-semibold uppercase tracking-[0.09em] text-[#8C8981]">
                <th className="py-2.5 pr-3">Dispositivo</th>
                <th className="py-2.5 px-3">Plataforma</th>
                <th className="py-2.5 px-3">Último sync</th>
                <th className="py-2.5 px-3">Estado</th>
                <th className="py-2.5 pl-3 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F4F1EA]">
              {devices.map((dev) => (
                <tr key={dev.id} className="hover:bg-[#FAF8F4]">
                  <td className="py-3 pr-3 font-semibold text-[#252522]">{dev.device_name}</td>
                  <td className="py-3 px-3 text-[#5E5B54]">{dev.platform}</td>
                  <td className="py-3 px-3 text-[#5E5B54] tabular-nums">
                    {dev.last_sync_at ? formatDateTime(dev.last_sync_at) : 'Nunca'}
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold ${
                        dev.auth_status === 'AUTHORIZED'
                          ? 'bg-[#EDF4F0] text-[#477A65] border-[#C9DED3]'
                          : 'bg-[#FBF1F0] text-[#B85C55] border-[#E8C5C2]'
                      }`}
                    >
                      {dev.auth_status === 'AUTHORIZED' ? 'Autorizado' : 'Revocado'}
                    </span>
                  </td>
                  <td className="py-3 pl-3 text-right">
                    {dev.auth_status === 'AUTHORIZED' ? (
                      <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        onClick={() => setDeviceToRevoke(dev)}
                      >
                        Revocar
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={async () => {
                          await apiAuthorizeDevice(authSession, dev.id);
                          notify({ tone: 'success', title: `Dispositivo "${dev.device_name}" reautorizado` });
                          await reloadDevices();
                        }}
                      >
                        Reautorizar
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Surface>
      )}

      {/* Outbox Operations Table */}
      <Surface className="p-6">
        <h3 className="font-display text-xl font-semibold text-[#252522] mb-4">
          Operaciones en Cola ({operations.length})
        </h3>
        {loading ? (
          <p className="text-xs text-[#8C8981]">Leyendo cola Outbox...</p>
        ) : operations.length === 0 ? (
          <p className="text-xs text-[#8C8981]">
            No hay operaciones locales pendientes en este dispositivo.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#EFECE4] text-left text-[10px] font-semibold uppercase tracking-[0.09em] text-[#8C8981]">
                  <th className="py-2.5 pr-3">Fecha local</th>
                  <th className="py-2.5 px-3">Entidad</th>
                  <th className="py-2.5 px-3">Operación</th>
                  <th className="py-2.5 px-3">Versión base</th>
                  <th className="py-2.5 px-3">Reintentos</th>
                  <th className="py-2.5 px-3">Estado</th>
                  <th className="py-2.5 pl-3 text-right">Operation ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4F1EA]">
                {operations.slice(0, 100).map((op) => (
                  <tr key={op.operation_id} className="hover:bg-[#FAF8F4]">
                    <td className="py-2.5 pr-3 whitespace-nowrap tabular-nums text-[#5E5B54]">
                      {formatDateTime(op.created_at)}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#5E5B54]">{op.entity_type}</td>
                    <td className="py-2.5 px-3 font-semibold text-[#252522]">{op.operation_type}</td>
                    <td className="py-2.5 px-3 tabular-nums">{op.base_version ?? 'Nueva'}</td>
                    <td className="py-2.5 px-3 tabular-nums">{op.retry_count}</td>
                    <td className="py-2.5 px-3">
                      <SyncStatusBadge status={op.sync_status} />
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono text-[11px] text-[#8C8981]">
                      {op.operation_id.slice(0, 13)}…
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Surface>

      <ConfirmModal
        open={logoutModalOpen}
        title="Desvincular sesión del servidor"
        description={
          operations.length > 0
            ? `Aún existen ${operations.length} operaciones locales pendientes. Al desvincular, todas las operaciones locales se conservarán intactas y no se eliminarán.`
            : 'El dispositivo volverá a operar en modo local hasta iniciar sesión nuevamente.'
        }
        confirmLabel="Desvincular"
        onCancel={() => setLogoutModalOpen(false)}
        onConfirm={async () => {
          setLogoutModalOpen(false);
          await setAuthSession(null);
          notify({ tone: 'info', title: 'Sesión desvinculada' });
        }}
      />

      <ConfirmModal
        open={deviceToRevoke !== null}
        title={`Revocar dispositivo "${deviceToRevoke?.device_name ?? ''}"`}
        description="El servidor rechazará futuras sincronizaciones desde este dispositivo con 403 DEVICE_REVOKED, mientras conserva las operaciones locales del equipo sin borrarlas."
        confirmLabel="Sí, revocar"
        danger
        onCancel={() => setDeviceToRevoke(null)}
        onConfirm={() => void confirmRevokeDevice()}
      />
    </div>
  );
}
