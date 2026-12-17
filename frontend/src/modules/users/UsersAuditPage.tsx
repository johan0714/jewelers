import { useEffect, useState } from 'react';
import { History, UserPlus, Users } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { Button, FieldLabel, Surface } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/ToastContext';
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
  const { notify } = useToast();
  const [users, setUsers] = useState<AuthUserInfo[]>([]);
  const [audit, setAudit] = useState<ServerAuditEntry[]>([]);
  const [entityFilter, setEntityFilter] = useState('');
  const [error, setError] = useState<string | null>(null);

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
      <Surface className="p-6 max-w-xl">
        <p className="text-xs text-[#755C2A] leading-relaxed">
          La administración de usuarios, permisos y auditoría central es exclusiva del rol{' '}
          <strong className="text-[#252522]">ADMIN</strong> conectado al servidor.
        </p>
      </Surface>
    );
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    if (!authSession) return;
    setError(null);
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
      notify({ tone: 'success', title: 'Usuario creado con hash Argon2id' });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el usuario.');
    }
  }

  async function handleRoleOrToggle(
    u: AuthUserInfo,
    patch: Partial<{ role: UserRole; is_active: boolean }>,
  ) {
    if (!authSession) return;
    setError(null);
    try {
      await apiPatchUser(authSession, u.id, patch);
      notify({ tone: 'success', title: `Usuario ${u.username} actualizado` });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el usuario.');
    }
  }

  return (
    <div className="space-y-5 animate-jc-in">
      {error && (
        <div className="rounded-xl border border-[#E8C5C2] bg-[#FBF1F0] px-4 py-3 text-xs text-[#B85C55]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Surface className="lg:col-span-4 p-6">
          <form onSubmit={(e) => void handleCreateUser(e)} className="space-y-3.5">
            <div className="flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-[#B49A62]" />
              <h3 className="font-display text-xl font-semibold text-[#252522]">Crear Usuario</h3>
            </div>
            <div>
              <FieldLabel required>Usuario</FieldLabel>
              <input
                type="text"
                required
                minLength={3}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Ej. maria.vitrina"
                className="jc-input"
              />
            </div>
            <div>
              <FieldLabel required>Nombre completo</FieldLabel>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="María Gómez"
                className="jc-input"
              />
            </div>
            <div>
              <FieldLabel>Correo (opcional)</FieldLabel>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="jc-input"
              />
            </div>
            <div>
              <FieldLabel required>Contraseña (mín. 8 caracteres)</FieldLabel>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="jc-input"
              />
            </div>
            <div>
              <FieldLabel required>Rol</FieldLabel>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="jc-input"
              >
                <option value="EMPLOYEE">EMPLOYEE (Consultar, Crear, Editar)</option>
                <option value="READ_ONLY">READ_ONLY (Solo consultar)</option>
                <option value="ADMIN">ADMIN (Control total)</option>
              </select>
            </div>
            <Button type="submit" variant="primary" size="md" className="w-full">
              Crear usuario
            </Button>
          </form>
        </Surface>

        <Surface className="lg:col-span-8 p-6 overflow-x-auto">
          <div className="flex items-center gap-2 mb-4">
            <Users className="h-4 w-4 text-[#B49A62]" />
            <h3 className="font-display text-xl font-semibold text-[#252522]">
              Usuarios del Sistema ({users.length})
            </h3>
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#EFECE4] text-left text-[10px] font-semibold uppercase tracking-[0.09em] text-[#8C8981]">
                <th className="py-2.5 pr-3">Usuario</th>
                <th className="py-2.5 px-3">Nombre</th>
                <th className="py-2.5 px-3">Rol</th>
                <th className="py-2.5 pl-3 text-right">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F4F1EA]">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-[#FAF8F4]">
                  <td className="py-3 pr-3 font-mono font-semibold text-[#252522]">{u.username}</td>
                  <td className="py-3 px-3 text-[#252522]">{u.full_name}</td>
                  <td className="py-3 px-3">
                    <select
                      value={u.role}
                      onChange={(e) =>
                        void handleRoleOrToggle(u, { role: e.target.value as UserRole })
                      }
                      className="jc-input !py-1 !px-2 !text-xs !w-auto"
                    >
                      <option value="ADMIN">ADMIN</option>
                      <option value="EMPLOYEE">EMPLOYEE</option>
                      <option value="READ_ONLY">READ_ONLY</option>
                    </select>
                  </td>
                  <td className="py-3 pl-3 text-right">
                    <button
                      type="button"
                      onClick={() => void handleRoleOrToggle(u, { is_active: !u.is_active })}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold cursor-pointer ${
                        u.is_active
                          ? 'bg-[#EDF4F0] text-[#477A65] border-[#C9DED3]'
                          : 'bg-[#F1EFE9] text-[#8C8981] border-[#DDD8CC]'
                      }`}
                    >
                      {u.is_active ? 'Activo' : 'Inactivo'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Surface>
      </div>

      <Surface className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[#B49A62]" />
            <h3 className="font-display text-xl font-semibold text-[#252522]">
              Auditoría Central Append-Only ({audit.length})
            </h3>
          </div>
          <select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            className="jc-input !py-1.5 !text-xs !w-auto"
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
              <tr className="border-b border-[#EFECE4] text-left text-[10px] font-semibold uppercase tracking-[0.09em] text-[#8C8981]">
                <th className="py-2.5 pr-3">Servidor UTC</th>
                <th className="py-2.5 px-3">Entidad</th>
                <th className="py-2.5 px-3">Acción</th>
                <th className="py-2.5 px-3">Campo</th>
                <th className="py-2.5 px-3">Anterior → Nuevo</th>
                <th className="py-2.5 pl-3 text-right">Resultado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F4F1EA]">
              {audit.map((a) => (
                <tr key={a.id} className="hover:bg-[#FAF8F4]">
                  <td className="py-2.5 pr-3 whitespace-nowrap tabular-nums text-[#5E5B54]">
                    {formatDateTime(a.server_timestamp)}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[#5E5B54]">{a.entity_type}</td>
                  <td className="py-2.5 px-3 font-semibold text-[#252522]">{a.action}</td>
                  <td className="py-2.5 px-3 font-mono text-[#8C8981]">{a.field_name ?? '—'}</td>
                  <td className="py-2.5 px-3 max-w-xs truncate text-[#5E5B54]">
                    {a.old_value !== null ? `${JSON.stringify(a.old_value)} → ` : ''}
                    {JSON.stringify(a.new_value)}
                  </td>
                  <td className="py-2.5 pl-3 text-right font-mono text-[11px] text-[#8E6F32]">
                    {a.sync_result}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Surface>
    </div>
  );
}
