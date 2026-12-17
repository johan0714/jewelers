import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Database,
  HardDrive,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { SyncStatusBadge } from '../../components/StatusBadges';
import {
  getPhotoStorageStats,
  pruneSyncedFullPhotoBlobs,
  type PhotoStorageStats,
} from '../../database/repositories/photoRepository';
import {
  apiAuthorizeDevice,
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

  const [operations, setOperations] = useState<OutboxOperation[]>([]);
  const [conflicts, setConflicts] = useState<SyncConflictRecord[]>([]);
  const [photoStats, setPhotoStats] = useState<PhotoStorageStats | null>(null);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [loading, setLoading] = useState(true);

  // Login form state
  const [apiBaseUrl, setApiBaseUrl] = useState(
    authSession?.api_base_url ?? 'http://localhost:8000',
  );
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // Per-conflict field selections
  const [fieldChoices, setFieldChoices] = useState<Record<string, Record<string, 'local' | 'server'>>>({});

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
      // Offline or unreachable server — keep UI responsive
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
      await triggerSync();
      await reloadLocal();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Error al iniciar sesión.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout() {
    if (
      operations.length > 0 &&
      !window.confirm(
        `Aún tienes ${operations.length} operaciones locales pendientes. Al cerrar sesión las operaciones pendientes se conservarán localmente y no se borrarán. ¿Continuar?`,
      )
    ) {
      return;
    }
    await setAuthSession(null);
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
  }

  async function handleToggleDevice(device: DeviceInfo) {
    if (!authSession) return;
    if (device.auth_status === 'AUTHORIZED') {
      if (!window.confirm(`¿Revocar el dispositivo "${device.device_name}"?`)) return;
      await apiRevokeDevice(authSession, device.id);
    } else {
      await apiAuthorizeDevice(authSession, device.id);
    }
    await reloadDevices();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#1e242b]">
            Sincronización, Conflictos y Dispositivos
          </h2>
          <p className="text-sm text-[#5b6470]">
            Cola Outbox idempotente, resolución explícita de conflictos y control de sesión offline.
          </p>
        </div>

        {authSession && !authSession.device_revoked && (
          <button
            type="button"
            disabled={syncing}
            onClick={() => void triggerSync().then(reloadLocal)}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#9a7b3e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#7d622e] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Sincronizando...' : 'Sincronizar ahora'}
          </button>
        )}
      </div>

      {/* Revoked Device Alert */}
      {authSession?.device_revoked && (
        <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <ShieldAlert className="h-5 w-5 shrink-0 text-rose-700 mt-0.5" />
          <div>
            <p className="font-bold">Dispositivo revocado por un administrador</p>
            <p className="text-xs text-rose-800 mt-0.5">
              El servidor no aceptará nuevas operaciones desde este dispositivo. Tus{' '}
              <strong>{operations.length} operaciones locales pendientes</strong> se mantienen intactas y protegidas localmente hasta que un administrador reautorice el dispositivo.
            </p>
          </div>
        </div>
      )}

      {lastSyncMessage && (
        <div className="rounded-xl border border-[#e7e5e0] bg-white px-4 py-3 text-xs text-[#1e242b]">
          <strong>Último resultado de sincronización:</strong> {lastSyncMessage}
          {lastSyncAt ? ` (${formatDateTime(lastSyncAt)})` : ''}
        </div>
      )}

      {/* Server Auth & Session Panel */}
      <section className="rounded-xl border border-[#e7e5e0] bg-white p-5">
        {!authSession ? (
          <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
            <div className="flex items-center gap-2">
              <LogIn className="h-4 w-4 text-[#9a7b3e]" />
              <h3 className="text-sm font-bold">Conectar con Servidor Central (FastAPI + PostgreSQL)</h3>
            </div>
            <p className="text-xs text-[#5b6470]">
              El inicio de sesión inicial requiere conexión a internet. Una vez autenticado, el dispositivo mantiene una sesión offline protegida y sincroniza automáticamente al reconectar.
            </p>
            {authError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {authError}
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#5b6470] mb-1">URL del Servidor API</label>
                <input
                  type="url"
                  required
                  value={apiBaseUrl}
                  onChange={(e) => setApiBaseUrl(e.target.value)}
                  className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5b6470] mb-1">Usuario</label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5b6470] mb-1">Contraseña</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={authBusy}
              className="inline-flex items-center gap-2 rounded-lg bg-[#9a7b3e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#7d622e] disabled:opacity-50"
            >
              <LogIn className="h-4 w-4" />
              {authBusy ? 'Autenticando...' : 'Iniciar sesión y sincronizar'}
            </button>
          </form>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
                <h3 className="text-sm font-bold">
                  Sesión activa: {authSession.user.full_name} ({authSession.user.role})
                </h3>
              </div>
              <p className="text-xs text-[#5b6470]">
                Servidor: <strong>{authSession.api_base_url}</strong> · Dispositivo:{' '}
                <strong>{authSession.device.device_name}</strong> · Sesión offline válida hasta:{' '}
                {formatDateTime(authSession.offline_session_expires_at)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6d3cc] px-3.5 py-2 text-xs font-semibold text-[#1e242b] hover:bg-[#faf9f7]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Desvincular sesión
            </button>
          </div>
        )}
      </section>

      {/* Conflicts Resolution Panel */}
      {conflicts.length > 0 && (
        <section className="rounded-xl border border-rose-200 bg-rose-50/50 p-5 space-y-4">
          <div className="flex items-center gap-2 text-rose-900">
            <AlertTriangle className="h-5 w-5 text-rose-700" />
            <h3 className="text-sm font-bold">
              Conflictos detectados pendientes de resolución manual ({conflicts.length})
            </h3>
          </div>
          {conflicts.map((conflict) => (
            <div
              key={conflict.operation_id}
              className="rounded-xl border border-rose-200 bg-white p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold text-[#1e242b]">
                  Entidad <span className="font-mono">{conflict.entity_id.slice(0, 8)}</span> ·{' '}
                  {conflict.conflict_type}
                </p>
                <span className="text-xs text-[#5b6470]">
                  Base v{conflict.base_version ?? '?'} vs Servidor v{conflict.server_version ?? '?'}
                </span>
              </div>
              <p className="text-xs text-rose-800">{conflict.message}</p>

              <div className="space-y-2">
                {conflict.conflicting_fields.map((field) => {
                  const selected = fieldChoices[conflict.operation_id]?.[field] ?? 'server';
                  return (
                    <div
                      key={field}
                      className="grid grid-cols-1 md:grid-cols-3 gap-2 rounded-lg border border-[#e7e5e0] bg-[#faf9f7] p-3 text-xs items-center"
                    >
                      <div className="font-mono font-bold text-[#1e242b]">{field}</div>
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
                <button
                  type="button"
                  onClick={() => void handleResolveConflict(conflict)}
                  className="rounded-lg bg-[#9a7b3e] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7d622e]"
                >
                  Confirmar resolución y reenviar
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Storage & Outbox Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl border border-[#e7e5e0] bg-white p-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase text-[#5b6470]">
            <Database className="h-4 w-4 text-[#9a7b3e]" />
            Operaciones en Outbox
          </div>
          <p className="mt-2 text-2xl font-bold">{operations.length}</p>
          <p className="text-xs text-[#5b6470] mt-1">Conservadas con UUID idempotente</p>
        </div>

        <div className="rounded-xl border border-[#e7e5e0] bg-white p-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase text-[#5b6470]">
            <HardDrive className="h-4 w-4 text-[#9a7b3e]" />
            Fotografías y espacio local
          </div>
          <p className="mt-2 text-2xl font-bold">{formatBytes(photoStats?.localPhotoBytes ?? 0)}</p>
          <p className="text-xs text-[#5b6470] mt-1">
            {photoStats?.pendingPhotos ?? 0} pendientes · {photoStats?.syncedPhotos ?? 0} sincronizadas
          </p>
          {(photoStats?.syncedPhotos ?? 0) > 0 && (
            <button
              type="button"
              onClick={async () => {
                const res = await pruneSyncedFullPhotoBlobs();
                await reloadLocal();
                window.alert(
                  `Caché optimizada: ${res.prunedCount} foto(s) sincronizada(s) liberaron ${formatBytes(res.freedBytes)}. Las fotos pendientes permanecen intactas.`,
                );
              }}
              className="mt-2 rounded border border-[#d6d3cc] bg-[#faf9f7] px-2.5 py-1 text-[11px] font-semibold hover:bg-[#f1efea]"
            >
              Liberar caché de fotos sincronizadas
            </button>
          )}
        </div>

        <div className="rounded-xl border border-[#e7e5e0] bg-white p-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase text-[#5b6470]">
            <Smartphone className="h-4 w-4 text-[#9a7b3e]" />
            Identidad de Dispositivo
          </div>
          <p className="mt-2 text-sm font-bold truncate">
            {authSession?.device.device_name ?? config?.device_name ?? '—'}
          </p>
          <p className="text-[11px] font-mono text-[#5b6470] truncate mt-1">
            ID: {authSession?.device.id ?? config?.device_id ?? '—'}
          </p>
        </div>
      </div>

      {/* Admin Device Management */}
      {authSession?.user.role === 'ADMIN' && devices.length > 0 && (
        <section className="rounded-xl border border-[#e7e5e0] bg-white p-5">
          <h3 className="text-sm font-bold mb-3">Dispositivos Registrados (Administración)</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#e7e5e0] text-left uppercase text-[#5b6470]">
                  <th className="py-2 pr-2">Dispositivo</th>
                  <th className="py-2 px-2">Plataforma</th>
                  <th className="py-2 px-2">Último sync</th>
                  <th className="py-2 px-2">Estado</th>
                  <th className="py-2 pl-2 text-right">Acción</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((dev) => (
                  <tr key={dev.id} className="border-b border-[#f1efea] last:border-0">
                    <td className="py-2 pr-2 font-semibold">{dev.device_name}</td>
                    <td className="py-2 px-2">{dev.platform}</td>
                    <td className="py-2 px-2">
                      {dev.last_sync_at ? formatDateTime(dev.last_sync_at) : 'Nunca'}
                    </td>
                    <td className="py-2 px-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          dev.auth_status === 'AUTHORIZED'
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-rose-50 text-rose-800'
                        }`}
                      >
                        {dev.auth_status === 'AUTHORIZED' ? 'Autorizado' : 'Revocado'}
                      </span>
                    </td>
                    <td className="py-2 pl-2 text-right">
                      <button
                        type="button"
                        onClick={() => void handleToggleDevice(dev)}
                        className="rounded border border-[#d6d3cc] px-2.5 py-1 font-semibold hover:bg-[#faf9f7]"
                      >
                        {dev.auth_status === 'AUTHORIZED' ? 'Revocar' : 'Reautorizar'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Outbox Operations Table */}
      <div className="rounded-xl border border-[#e7e5e0] bg-white p-5">
        <h3 className="text-sm font-bold mb-3">Cola Outbox ({operations.length})</h3>
        {loading ? (
          <p className="text-xs text-[#5b6470]">Leyendo cola Outbox...</p>
        ) : operations.length === 0 ? (
          <p className="text-xs text-[#5b6470]">No hay operaciones pendientes en el dispositivo.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#e7e5e0] text-left uppercase text-[#5b6470]">
                  <th className="py-2 pr-2">Fecha local</th>
                  <th className="py-2 px-2">Entidad</th>
                  <th className="py-2 px-2">Operación</th>
                  <th className="py-2 px-2">Versión base</th>
                  <th className="py-2 px-2">Reintentos</th>
                  <th className="py-2 px-2">Estado</th>
                  <th className="py-2 pl-2">Operation ID</th>
                </tr>
              </thead>
              <tbody>
                {operations.slice(0, 100).map((op) => (
                  <tr key={op.operation_id} className="border-b border-[#f1efea] last:border-0">
                    <td className="py-2 pr-2 whitespace-nowrap">{formatDateTime(op.created_at)}</td>
                    <td className="py-2 px-2 font-mono">{op.entity_type}</td>
                    <td className="py-2 px-2 font-semibold">{op.operation_type}</td>
                    <td className="py-2 px-2">{op.base_version ?? 'Nueva'}</td>
                    <td className="py-2 px-2">{op.retry_count}</td>
                    <td className="py-2 px-2">
                      <SyncStatusBadge status={op.sync_status} />
                    </td>
                    <td className="py-2 pl-2 font-mono text-[11px] text-[#5b6470]">
                      {op.operation_id.slice(0, 13)}…
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
