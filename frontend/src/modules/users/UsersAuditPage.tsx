import { useEffect, useState } from 'react';
import { History, UserPlus, Users } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import {
  apiCreateUser,
  apiListAudit,
  apiListUsers,
  apiPatchUser,
  type ServerAuditEntry,
} from '../../services/apiClient';
import type { AuthUserInfo, UserRole } from '../../types/domain';
import { formatDateTime } from '../../utils/formatters';

export function UsersAuditPage() {
  const { authSession } = useAppContext();
  const [users, setUsers] = useState<AuthUserInfo[]>([]);
  const [audit, setAudit] = useState<ServerAuditEntry[]>([]);
  const [entityFilter, setEntityFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Create user form
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('EMPLOYEE');

  async function loadData() {
    if (!authSession || authSession.user.role !== 'ADMIN') return;
    try {
      const [uList, aList] = await Promise.all([
        apiListUsers(authSession),
        apiListAudit(authSession, entityFilter || undefined),
      ]);
      setUsers(uList);
      setAudit(aList);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error cargando usuarios y auditoría.');
    }
  }

  useEffect(() => {
    void loadData();
  }, [authSession, entityFilter]);

  if (!authSession || authSession.user.role !== 'ADMIN') {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
        La administración de usuarios, permisos y auditoría central es exclusiva del rol{' '}
        <strong>ADMIN</strong> conectado al servidor.
      </div>
    );
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    if (!authSession) return;
    setError(null);
    setFeedback(null);
    try {
      await apiCreateUser(authSession, {
        username,
        full_name: fullName,
        email: email || undefined,
        password,
        role,
      });
      setUsername('');
      setFullName('');
      setEmail('');
      setPassword('');
      setFeedback('Usuario creado correctamente con contraseña cifrada (Argon2id).');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el usuario.');
    }
  }

  async function handleRoleOrToggle(u: AuthUserInfo, patch: Partial<{ role: UserRole; is_active: boolean }>) {
    if (!authSession) return;
    setError(null);
    try {
      await apiPatchUser(authSession, u.id, patch);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el usuario.');
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-[#1e242b]">Usuarios, Permisos y Auditoría Central</h2>
        <p className="text-sm text-[#5b6470]">
          Control de acceso basado en roles (ADMIN, EMPLOYEE, READ_ONLY) y registro inmutable append-only.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800">{error}</div>
      )}
      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <form
          onSubmit={(e) => void handleCreateUser(e)}
          className="rounded-xl border border-[#e7e5e0] bg-white p-5 space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-bold">
            <UserPlus className="h-4 w-4 text-[#9a7b3e]" />
            <span>Crear Usuario</span>
          </div>
          <input
            type="text"
            required
            minLength={3}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Usuario (ej. maria.vitrina)"
            className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
          />
          <input
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Nombre completo"
            className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
          />
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Correo (opcional)"
            className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
          />
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Contraseña (mín. 8 caracteres)"
            className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
          >
            <option value="EMPLOYEE">EMPLOYEE (Consultar, Crear, Editar)</option>
            <option value="READ_ONLY">READ_ONLY (Solo consultar)</option>
            <option value="ADMIN">ADMIN (Control total)</option>
          </select>
          <button
            type="submit"
            className="w-full rounded-lg bg-[#9a7b3e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#7d622e]"
          >
            Crear usuario
          </button>
        </form>

        <div className="lg:col-span-2 rounded-xl border border-[#e7e5e0] bg-white p-5 overflow-x-auto">
          <div className="flex items-center gap-2 text-sm font-bold mb-3">
            <Users className="h-4 w-4 text-[#9a7b3e]" />
            <span>Usuarios del Sistema ({users.length})</span>
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#e7e5e0] text-left uppercase text-[#5b6470]">
                <th className="py-2 pr-2">Usuario</th>
                <th className="py-2 px-2">Nombre</th>
                <th className="py-2 px-2">Rol</th>
                <th className="py-2 pl-2 text-right">Estado</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-[#f1efea] last:border-0">
                  <td className="py-2 pr-2 font-mono font-semibold">{u.username}</td>
                  <td className="py-2 px-2">{u.full_name}</td>
                  <td className="py-2 px-2">
                    <select
                      value={u.role}
                      onChange={(e) => void handleRoleOrToggle(u, { role: e.target.value as UserRole })}
                      className="rounded border border-[#d6d3cc] px-2 py-1 text-xs"
                    >
                      <option value="ADMIN">ADMIN</option>
                      <option value="EMPLOYEE">EMPLOYEE</option>
                      <option value="READ_ONLY">READ_ONLY</option>
                    </select>
                  </td>
                  <td className="py-2 pl-2 text-right">
                    <button
                      type="button"
                      onClick={() => void handleRoleOrToggle(u, { is_active: !u.is_active })}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        u.is_active
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-stone-100 text-stone-600 border border-stone-200'
                      }`}
                    >
                      {u.is_active ? 'Activo' : 'Inactivo'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Central Append-Only Audit Log */}
      <section className="rounded-xl border border-[#e7e5e0] bg-white p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold">
            <History className="h-4 w-4 text-[#9a7b3e]" />
            <span>Auditoría Central Append-Only ({audit.length})</span>
          </div>
          <select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            className="rounded-lg border border-[#d6d3cc] px-2.5 py-1.5 text-xs"
          >
            <option value="">Todas las entidades</option>
            <option value="jewelry_item">Prendas (jewelry_item)</option>
            <option value="jewelry_photo">Fotografías (jewelry_photo)</option>
            <option value="import_batch">Importaciones (import_batch)</option>
            <option value="device">Dispositivos (device)</option>
            <option value="user">Usuarios (user)</option>
          </select>
        </div>

        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#e7e5e0] text-left uppercase text-[#5b6470]">
                <th className="py-2 pr-2">Servidor UTC</th>
                <th className="py-2 px-2">Entidad</th>
                <th className="py-2 px-2">Acción</th>
                <th className="py-2 px-2">Campo</th>
                <th className="py-2 px-2">Anterior → Nuevo</th>
                <th className="py-2 pl-2">Resultado</th>
              </tr>
            </thead>
            <tbody>
              {audit.map((a) => (
                <tr key={a.id} className="border-b border-[#f1efea] last:border-0">
                  <td className="py-2 pr-2 whitespace-nowrap">{formatDateTime(a.server_timestamp)}</td>
                  <td className="py-2 px-2 font-mono">{a.entity_type}</td>
                  <td className="py-2 px-2 font-semibold">{a.action}</td>
                  <td className="py-2 px-2 font-mono">{a.field_name ?? '—'}</td>
                  <td className="py-2 px-2 max-w-xs truncate">
                    {a.old_value !== null ? `${JSON.stringify(a.old_value)} → ` : ''}
                    {JSON.stringify(a.new_value)}
                  </td>
                  <td className="py-2 pl-2 font-semibold">{a.sync_result}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
