import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  CloudOff,
  Database,
  FileBarChart2,
  FileSpreadsheet,
  Gem,
  LayoutDashboard,
  Package,
  PlusCircle,
  SlidersHorizontal,
  Tag,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAppContext } from '../app/AppContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', shortLabel: 'Inicio', icon: LayoutDashboard, exact: true, roles: ['ADMIN', 'EMPLOYEE', 'READ_ONLY'] },
  { to: '/inventario', label: 'Inventario', shortLabel: 'Inventario', icon: Package, exact: false, roles: ['ADMIN', 'EMPLOYEE', 'READ_ONLY'] },
  { to: '/inventario/nuevo', label: 'Nueva prenda', shortLabel: 'Nueva', icon: PlusCircle, exact: true, roles: ['ADMIN', 'EMPLOYEE'] },
  { to: '/catalogos', label: 'Catálogos', shortLabel: 'Catálogos', icon: SlidersHorizontal, exact: false, roles: ['ADMIN'] },
  { to: '/etiquetas', label: 'Etiquetas', shortLabel: 'Etiquetas', icon: Tag, exact: false, roles: ['ADMIN', 'EMPLOYEE', 'READ_ONLY'] },
  { to: '/informes', label: 'Informes', shortLabel: 'Informes', icon: FileBarChart2, exact: false, roles: ['ADMIN', 'EMPLOYEE', 'READ_ONLY'] },
  { to: '/importar', label: 'Importar Excel/CSV', shortLabel: 'Importar', icon: FileSpreadsheet, exact: false, roles: ['ADMIN'] },
  { to: '/usuarios', label: 'Usuarios y Auditoría', shortLabel: 'Usuarios', icon: Users, exact: false, roles: ['ADMIN'] },
  { to: '/sincronizacion', label: 'Sincronización', shortLabel: 'Sync', icon: Database, exact: false, roles: ['ADMIN', 'EMPLOYEE', 'READ_ONLY'] },
];

export function AppLayout() {
  const isOnline = useOnlineStatus();
  const {
    config,
    authSession,
    outboxPending,
    outboxConflict,
    outboxError,
    syncing,
    triggerSync,
  } = useAppContext();
  const location = useLocation();

  return (
    <div className="min-h-screen bg-[#faf9f7] text-[#1e242b] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-[#e7e5e0]">
        <div className="flex items-center gap-3 px-5 py-5 border-b border-[#e7e5e0]">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1e242b] text-[#d4b475]">
            <Gem className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-[#9a7b3e]">
              Inventario PWA
            </p>
            <h1 className="text-base font-bold leading-tight">Joyería Central</h1>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.filter(
            (item) => !authSession || item.roles.includes(authSession.user.role),
          ).map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.exact}
                className={({ isActive }) =>
                  `flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#f6f1e6] text-[#7d622e] font-semibold'
                      : 'text-[#5b6470] hover:bg-[#faf9f7] hover:text-[#1e242b]'
                  }`
                }
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {item.to === '/sincronizacion' && outboxPending > 0 && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                    {outboxPending}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-[#e7e5e0] p-4 text-xs text-[#5b6470] space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#1e242b]">
              {authSession ? authSession.user.full_name : 'Modo Offline Local'}
            </span>
            <span className="rounded bg-[#f6f1e6] px-1.5 py-0.5 text-[10px] font-semibold text-[#7d622e]">
              {authSession ? authSession.user.role : 'Sin vincular'}
            </span>
          </div>
          <p className="truncate" title={authSession?.device.id ?? config?.device_id}>
            Dispositivo: {authSession?.device.device_name ?? config?.device_name ?? 'Cargando...'}
          </p>
          <p>Tallaje anillos: {config?.ring_size_system ?? 'US'}</p>
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="flex-1 flex flex-col lg:pl-64 min-w-0">
        {/* Top Header */}
        <header className="no-print sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-[#e7e5e0] px-4 lg:px-6 py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 lg:hidden">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1e242b] text-[#d4b475]">
                <Gem className="h-4 w-4" />
              </div>
              <span className="font-bold text-sm">Joyería Central</span>
            </div>

            <div className="hidden lg:flex items-center gap-2 text-xs text-[#5b6470]">
              <CloudOff className="h-4 w-4 text-[#9a7b3e]" />
              <span>
                {authSession
                  ? authSession.device_revoked
                    ? 'Dispositivo revocado · Operaciones locales conservadas'
                    : `Vinculado a ${authSession.api_base_url}`
                  : 'Persistencia IndexedDB activa · Conecta al servidor en Cola Offline'}
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap justify-end">
              {authSession && isOnline && !authSession.device_revoked && (
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => void triggerSync()}
                  className="rounded-lg border border-[#d6d3cc] bg-white px-2.5 py-1 text-xs font-semibold text-[#1e242b] hover:bg-[#faf9f7] disabled:opacity-50"
                >
                  {syncing ? 'Sincronizando...' : 'Sincronizar'}
                </button>
              )}
              <Link
                to="/sincronizacion"
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                  !isOnline
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : outboxConflict > 0 || outboxError > 0
                      ? 'border-rose-200 bg-rose-50 text-rose-800'
                      : outboxPending > 0
                        ? 'border-amber-200 bg-amber-50 text-amber-800'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                }`}
              >
                {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                <span>
                  {!isOnline ? 'Sin conexión' : 'En línea'} · {outboxPending} pendiente
                  {outboxPending === 1 ? '' : 's'}
                </span>
              </Link>

              {location.pathname !== '/inventario/nuevo' &&
                (!authSession || authSession.user.role !== 'READ_ONLY') && (
                <Link
                  to="/inventario/nuevo"
                  className="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-[#9a7b3e] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#7d622e] transition-colors"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  Registrar prenda
                </Link>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 p-4 lg:p-6 pb-24 lg:pb-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>

        {/* Mobile Bottom Navigation */}
        <nav className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-[#e7e5e0] grid grid-cols-5 px-1 py-1.5">
          {NAV_ITEMS.slice(0, 5).map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.exact}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-0.5 rounded-md py-1 text-[11px] font-medium ${
                    isActive ? 'text-[#7d622e] font-semibold' : 'text-[#5b6470]'
                  }`
                }
              >
                <Icon className="h-5 w-5" />
                <span>{item.shortLabel}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
