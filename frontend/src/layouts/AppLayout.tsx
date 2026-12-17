import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  ChevronDown,
  Database,
  FileBarChart2,
  FileSpreadsheet,
  Gem,
  HardDrive,
  LayoutDashboard,
  Menu,
  Package,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Tag,
  User,
  Users,
  X,
} from 'lucide-react';
import { useAppContext } from '../app/AppContext';
import { ConnectionSyncPill } from '../components/StatusBadges';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface NavEntry {
  to: string;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  exact: boolean;
  group: 'principal' | 'gestion' | 'sistema';
  roles: Array<'ADMIN' | 'EMPLOYEE' | 'READ_ONLY'>;
}

const NAV_ITEMS: NavEntry[] = [
  { to: '/', label: 'Inicio', shortLabel: 'Inicio', icon: LayoutDashboard, exact: true, group: 'principal', roles: ['ADMIN', 'EMPLOYEE', 'READ_ONLY'] },
  { to: '/inventario', label: 'Inventario', shortLabel: 'Inventario', icon: Package, exact: false, group: 'principal', roles: ['ADMIN', 'EMPLOYEE', 'READ_ONLY'] },
  { to: '/inventario/nuevo', label: 'Registrar prenda', shortLabel: 'Registrar', icon: Plus, exact: true, group: 'principal', roles: ['ADMIN', 'EMPLOYEE'] },
  { to: '/catalogos', label: 'Catálogos', shortLabel: 'Catálogos', icon: SlidersHorizontal, exact: false, group: 'gestion', roles: ['ADMIN'] },
  { to: '/etiquetas', label: 'Etiquetas', shortLabel: 'Etiquetas', icon: Tag, exact: false, group: 'gestion', roles: ['ADMIN', 'EMPLOYEE', 'READ_ONLY'] },
  { to: '/informes', label: 'Informes', shortLabel: 'Informes', icon: FileBarChart2, exact: false, group: 'gestion', roles: ['ADMIN', 'EMPLOYEE', 'READ_ONLY'] },
  { to: '/importar', label: 'Importación', shortLabel: 'Importar', icon: FileSpreadsheet, exact: false, group: 'gestion', roles: ['ADMIN'] },
  { to: '/usuarios', label: 'Usuarios', shortLabel: 'Usuarios', icon: Users, exact: false, group: 'gestion', roles: ['ADMIN'] },
  { to: '/respaldos', label: 'Respaldos', shortLabel: 'Respaldos', icon: HardDrive, exact: false, group: 'sistema', roles: ['ADMIN'] },
  { to: '/sincronizacion', label: 'Sincronización', shortLabel: 'Sync', icon: Database, exact: false, group: 'sistema', roles: ['ADMIN', 'EMPLOYEE', 'READ_ONLY'] },
];

function resolveSectionTitle(pathname: string): { title: string; eyebrow: string } {
  if (pathname === '/') return { title: 'Resumen de Inventario', eyebrow: 'Panel Ejecutivo' };
  if (pathname === '/inventario') return { title: 'Catálogo de Piezas', eyebrow: 'Inventario' };
  if (pathname === '/inventario/nuevo') return { title: 'Registrar Prenda', eyebrow: 'Alta de Inventario' };
  if (pathname.endsWith('/editar')) return { title: 'Editar Prenda', eyebrow: 'Actualización' };
  if (pathname.startsWith('/inventario/')) return { title: 'Ficha Técnica de Joya', eyebrow: 'Detalle de Pieza' };
  if (pathname.startsWith('/catalogos')) return { title: 'Catálogos y Parámetros', eyebrow: 'Configuración' };
  if (pathname.startsWith('/etiquetas')) return { title: 'Etiquetas de Piezas', eyebrow: 'QR y Code128' };
  if (pathname.startsWith('/informes')) return { title: 'Informes Operativos', eyebrow: 'Consolidado' };
  if (pathname.startsWith('/importar')) return { title: 'Importación Masiva', eyebrow: 'Excel y CSV' };
  if (pathname.startsWith('/usuarios')) return { title: 'Usuarios y Auditoría', eyebrow: 'Gobernanza' };
  if (pathname.startsWith('/respaldos')) return { title: 'Respaldos y Recuperación', eyebrow: 'Protección de Datos' };
  if (pathname.startsWith('/sincronizacion')) return { title: 'Sincronización y Dispositivos', eyebrow: 'Estado Offline' };
  return { title: 'Joyería Central', eyebrow: 'Inventario' };
}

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
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const section = resolveSectionTitle(location.pathname);

  const allowedItems = NAV_ITEMS.filter(
    (item) => !authSession || item.roles.includes(authSession.user.role),
  );
  const principalItems = allowedItems.filter((i) => i.group === 'principal');
  const gestionItems = allowedItems.filter((i) => i.group === 'gestion');
  const sistemaItems = allowedItems.filter((i) => i.group === 'sistema');

  const canCreate = !authSession || authSession.user.role !== 'READ_ONLY';
  const userName = authSession?.user.full_name ?? config?.local_user_name ?? 'Operador Local';
  const userInitials = userName
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  useEffect(() => {
    setMobileMoreOpen(false);
    setUserMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  return (
    <div className="min-h-screen bg-[#F8F6F1] text-[#252522] flex flex-col lg:flex-row">
      {/* Desktop Sidebar — Compact & Refined */}
      <aside className="no-print hidden lg:flex lg:w-60 lg:flex-col lg:fixed lg:inset-y-0 bg-[#FFFFFF] border-r border-[#E5E0D5]">
        {/* Brand Identity */}
        <Link
          to="/"
          className="flex items-center gap-3 px-5 h-16 border-b border-[#EFECE4] group"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#252522] text-[#D5C39A] shadow-sm transition-transform duration-150 group-hover:scale-[1.02]">
            <Gem className="h-4 w-4 stroke-[1.75]" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-[19px] font-semibold tracking-tight text-[#252522] leading-none">
              Joyería Central
            </h1>
            <p className="mt-1 text-[9.5px] font-semibold uppercase tracking-[0.18em] text-[#B49A62]">
              Gestión de Inventario
            </p>
          </div>
        </Link>

        {/* Navigation Groups */}
        <nav className="flex-1 px-3 py-5 space-y-5 overflow-y-auto">
          <NavGroup label="Principal" items={principalItems} />
          <NavGroup label="Operación" items={gestionItems} />
          <NavGroup
            label="Respaldo y Sync"
            items={sistemaItems}
            badgeCount={outboxPending + outboxConflict + outboxError}
            hasAlert={outboxConflict > 0 || outboxError > 0 || Boolean(authSession?.device_revoked)}
          />
        </nav>

        {/* Compact Device Signature Footer */}
        <div className="border-t border-[#EFECE4] px-4 py-3.5 bg-[#FAF8F4]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[#252522] truncate">
              {authSession?.device.device_name ?? config?.device_name ?? 'Dispositivo local'}
            </span>
            <span className="shrink-0 rounded bg-[#F5F0E3] px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-[#8E6F32]">
              {authSession ? authSession.user.role : 'LOCAL'}
            </span>
          </div>
          <p className="mt-0.5 text-[10.5px] text-[#8C8981] truncate">
            Tallaje {config?.ring_size_system ?? 'US'} · Bóveda IndexedDB
          </p>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col lg:pl-60 min-w-0">
        {/* Top Refined Header */}
        <header className="no-print sticky top-0 z-30 h-16 bg-[#FFFFFF]/92 backdrop-blur-md border-b border-[#E5E0D5] px-4 lg:px-8 flex items-center justify-between gap-3">
          {/* Left: Mobile Brand or Desktop Section Title */}
          <div className="flex items-center gap-3 min-w-0">
            <Link to="/" className="flex items-center gap-2 lg:hidden shrink-0">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#252522] text-[#D5C39A]">
                <Gem className="h-4 w-4 stroke-[1.75]" />
              </div>
            </Link>
            <div className="min-w-0">
              <p className="hidden sm:block text-[10px] font-semibold uppercase tracking-[0.14em] text-[#B49A62] leading-none">
                {section.eyebrow}
              </p>
              <h2 className="font-display text-lg sm:text-[22px] font-semibold text-[#252522] leading-tight truncate">
                {section.title}
              </h2>
            </div>
          </div>

          {/* Right: Discreet Sync Status + Quick Register + User Menu */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <Link to="/sincronizacion" className="transition-opacity hover:opacity-85">
              <ConnectionSyncPill
                isOnline={isOnline}
                syncing={syncing}
                pending={outboxPending}
                conflict={outboxConflict}
                error={outboxError}
                revoked={Boolean(authSession?.device_revoked)}
                connectedToServer={Boolean(authSession)}
              />
            </Link>

            {authSession && isOnline && !authSession.device_revoked && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => void triggerSync()}
                title="Sincronizar ahora"
                aria-label="Sincronizar ahora"
                className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E0D5] bg-white text-[#5E5B54] hover:border-[#B49A62] hover:text-[#252522] transition-colors disabled:opacity-40"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              </button>
            )}

            {canCreate && location.pathname !== '/inventario/nuevo' && (
              <Link
                to="/inventario/nuevo"
                className="hidden md:inline-flex items-center gap-1.5 rounded-lg bg-[#252522] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#3B3A35] transition-colors shadow-xs"
              >
                <Plus className="h-3.5 w-3.5 text-[#D5C39A]" />
                <span>Registrar prenda</span>
              </Link>
            )}

            {/* User Menu Dropdown */}
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((v) => !v)}
                aria-label="Menú de usuario"
                className="inline-flex items-center gap-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] pl-1.5 pr-2 py-1 hover:border-[#D5C39A] transition-colors"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#252522] text-[10px] font-semibold text-[#D5C39A]">
                  {userInitials || <User className="h-3.5 w-3.5" />}
                </span>
                <span className="hidden xl:block text-xs font-medium text-[#252522] max-w-[110px] truncate">
                  {userName}
                </span>
                <ChevronDown className="h-3 w-3 text-[#8C8981]" />
              </button>

              {userMenuOpen && (
                <div className="animate-jc-in absolute right-0 mt-2 w-60 rounded-xl border border-[#E5E0D5] bg-white p-2 shadow-[0_12px_32px_-8px_rgba(37,37,34,0.16)] z-40">
                  <div className="px-3 py-2 border-b border-[#EFECE4]">
                    <p className="text-xs font-semibold text-[#252522] truncate">{userName}</p>
                    <p className="text-[11px] text-[#8C8981] truncate">
                      {authSession
                        ? `${authSession.user.role} · ${authSession.device.device_name}`
                        : `Sesión offline · ${config?.device_name ?? 'Local'}`}
                    </p>
                  </div>
                  <div className="pt-1 space-y-0.5 text-xs">
                    <Link
                      to="/sincronizacion"
                      className="flex items-center gap-2 rounded-lg px-3 py-2 text-[#252522] hover:bg-[#F8F6F1]"
                    >
                      <Database className="h-3.5 w-3.5 text-[#B49A62]" />
                      Estado de sincronización y sesión
                    </Link>
                    {(!authSession || authSession.user.role === 'ADMIN') && (
                      <Link
                        to="/catalogos"
                        className="flex items-center gap-2 rounded-lg px-3 py-2 text-[#252522] hover:bg-[#F8F6F1]"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5 text-[#B49A62]" />
                        Catálogos y configuración
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main View Canvas */}
        <main className="flex-1 px-4 lg:px-8 py-6 pb-24 lg:pb-10 max-w-[1360px] w-full mx-auto">
          <Outlet />
        </main>

        {/* Mobile Bottom Navigation Bar — Compact & High-Craft */}
        <nav className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#FFFFFF]/96 backdrop-blur-md border-t border-[#E5E0D5] px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))]">
          <div className="grid grid-cols-5 items-center max-w-md mx-auto">
            <MobileNavLink to="/" icon={LayoutDashboard} label="Inicio" exact />
            <MobileNavLink to="/inventario" icon={Package} label="Inventario" />

            {canCreate ? (
              <Link
                to="/inventario/nuevo"
                aria-label="Registrar prenda"
                className="flex flex-col items-center justify-center"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#252522] text-[#D5C39A] shadow-md -mt-3 border-2 border-[#F8F6F1]">
                  <Plus className="h-5 w-5" />
                </span>
                <span className="text-[10px] font-semibold text-[#252522] mt-0.5">Nueva</span>
              </Link>
            ) : (
              <MobileNavLink to="/informes" icon={FileBarChart2} label="Informes" />
            )}

            <MobileNavLink to="/etiquetas" icon={Tag} label="Etiquetas" />

            <button
              type="button"
              onClick={() => setMobileMoreOpen(true)}
              className="flex flex-col items-center justify-center gap-0.5 py-1 text-[10px] font-medium text-[#8C8981]"
            >
              <Menu className="h-4 w-4" />
              <span>Más</span>
            </button>
          </div>
        </nav>

        {/* Mobile "Más" Drawer Sheet */}
        {mobileMoreOpen && (
          <div
            onClick={() => setMobileMoreOpen(false)}
            className="no-print lg:hidden fixed inset-0 z-50 bg-[#252522]/45 backdrop-blur-[2px] flex items-end"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="animate-jc-in w-full rounded-t-2xl bg-white border-t border-[#E5E0D5] p-5 pb-8 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-[#EFECE4] pb-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#B49A62]">
                    Joyería Central
                  </p>
                  <h3 className="font-display text-lg font-semibold text-[#252522]">Módulos</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMoreOpen(false)}
                  aria-label="Cerrar menú"
                  className="p-1.5 text-[#8C8981]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {allowedItems
                  .filter((i) => !['/', '/inventario', '/inventario/nuevo', '/etiquetas'].includes(i.to))
                  .map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.to}
                        to={item.to}
                        className="flex items-center gap-2.5 rounded-xl border border-[#E5E0D5] bg-[#FAF8F4] px-3.5 py-3 text-xs font-semibold text-[#252522]"
                      >
                        <Icon className="h-4 w-4 text-[#B49A62]" />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function NavGroup({
  label,
  items,
  badgeCount = 0,
  hasAlert = false,
}: {
  label: string;
  items: NavEntry[];
  badgeCount?: number;
  hasAlert?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#A29E95]">
        {label}
      </p>
      <div className="space-y-0.5">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.exact}
              className={({ isActive }) =>
                `relative flex items-center justify-between rounded-lg px-3 py-2 text-[13px] transition-all duration-150 ${
                  isActive
                    ? 'bg-[#F5F0E3] text-[#252522] font-semibold before:content-[""] before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r before:bg-[#B49A62]'
                    : 'text-[#5E5B54] font-medium hover:bg-[#FAF8F4] hover:text-[#252522]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`h-4 w-4 stroke-[1.75] ${
                        isActive ? 'text-[#B49A62]' : 'text-[#8C8981]'
                      }`}
                    />
                    <span>{item.label}</span>
                  </span>
                  {item.to === '/sincronizacion' && badgeCount > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                        hasAlert
                          ? 'bg-[#FBF1F0] text-[#B85C55]'
                          : 'bg-[#F8F2E4] text-[#8E6F32]'
                      }`}
                    >
                      {badgeCount}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          );
        })}
      </div>
    </div>
  );
}

function MobileNavLink({
  to,
  icon: Icon,
  label,
  exact = false,
}: {
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  exact?: boolean;
}) {
  return (
    <NavLink
      to={to}
      end={exact}
      className={({ isActive }) =>
        `flex flex-col items-center justify-center gap-0.5 py-1 text-[10px] transition-colors ${
          isActive ? 'text-[#252522] font-semibold' : 'text-[#8C8981] font-medium'
        }`
      }
    >
      {({ isActive }) => (
        <>
          <Icon className={`h-4 w-4 ${isActive ? 'text-[#B49A62]' : ''}`} />
          <span>{label}</span>
        </>
      )}
    </NavLink>
  );
}
