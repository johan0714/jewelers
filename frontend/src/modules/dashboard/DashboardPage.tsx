import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Camera,
  Clock,
  Gem,
  HardDrive,
  Plus,
  Scale,
} from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { Button, PageLoader, Surface } from '../../components/ui/Primitives';
import {
  getDashboardStats,
  getRecentLocalActivity,
  type DashboardStats,
  type RecentActivityItem,
} from '../../database/repositories/inventoryRepository';
import {
  getPhotoStorageStats,
  type PhotoStorageStats,
} from '../../database/repositories/photoRepository';
import { formatBytes, formatCarats, formatDateTime, formatGrams } from '../../utils/formatters';

const ACTION_LABELS: Record<string, string> = {
  CREATE: 'Registro de pieza',
  UPDATE: 'Actualización',
  ARCHIVE: 'Archivado lógico',
};

export function DashboardPage() {
  const { authSession } = useAppContext();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [photoStats, setPhotoStats] = useState<PhotoStorageStats | null>(null);
  const [recentActivity, setRecentActivity] = useState<RecentActivityItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([getDashboardStats(), getPhotoStorageStats(), getRecentLocalActivity(6)])
      .then(([dash, photos, activity]) => {
        if (!active) return;
        setStats(dash);
        setPhotoStats(photos);
        setRecentActivity(activity);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading || !stats || !photoStats) {
    return <PageLoader message="Calculando balance de inventario desde IndexedDB..." />;
  }

  const total = Math.max(stats.totalItems, 1);
  const pctAvail = Math.round((stats.byStatus.AVAILABLE / total) * 100);
  const pctRes = Math.round((stats.byStatus.RESERVED / total) * 100);
  const pctSold = Math.round((stats.byStatus.SOLD / total) * 100);
  const pctArch = Math.max(0, 100 - pctAvail - pctRes - pctSold);

  const unsyncedTotal = stats.outboxPendingCount + stats.conflictCount + stats.errorCount;

  return (
    <div className="space-y-6 animate-jc-in">
      {/* Honest Unsynced Operations Strip (Discreet, Clear, Non-Intrusive) */}
      {unsyncedTotal > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#E4D3AD] bg-[#FBF8F0] px-4 py-3 text-xs">
          <div className="flex items-start sm:items-center gap-2.5 text-[#755C2A]">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#B49A62] mt-0.5 sm:mt-0" />
            <span>
              <strong>
                {stats.outboxPendingCount} operaci{stats.outboxPendingCount === 1 ? 'ón' : 'ones'} local
                {stats.outboxPendingCount === 1 ? '' : 'es'} pendiente{stats.outboxPendingCount === 1 ? '' : 's'}
              </strong>
              {stats.conflictCount > 0 ? ` y ${stats.conflictCount} conflicto(s)` : ''}. Estos cambios residen en este dispositivo hasta confirmarse en el servidor central.
            </span>
          </div>
          <Link
            to="/sincronizacion"
            className="shrink-0 inline-flex items-center gap-1 font-semibold text-[#252522] hover:text-[#B49A62] transition-colors"
          >
            Revisar cola
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {/* TOP EXECUTIVE COMPOSITION: Asymmetric 12-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Hero Panel: Inventory Portfolio & Status Hierarchy */}
        <Surface className="lg:col-span-5 p-6 relative overflow-hidden flex flex-col justify-between">
          <div className="absolute top-0 inset-x-0 h-[2px] bg-gradient-to-r from-[#B49A62] via-[#D5C39A] to-transparent" />
          <div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#8C8981]">
                  Inventario Total
                </p>
                <div className="mt-1.5 flex items-baseline gap-2.5">
                  <span className="font-display text-5xl font-semibold tracking-tight text-[#252522] tabular-nums leading-none">
                    {stats.totalItems.toLocaleString('es-CO')}
                  </span>
                  <span className="text-xs font-medium text-[#8C8981]">
                    {stats.totalItems === 1 ? 'pieza registrada' : 'piezas registradas'}
                  </span>
                </div>
              </div>
              <Link
                to="/inventario"
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D5] px-2.5 py-1.5 text-[11px] font-medium text-[#5E5B54] hover:border-[#B49A62] hover:text-[#252522] transition-colors"
              >
                Explorar
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            </div>

            {/* Proportional Status Hairline Bar */}
            <div className="mt-6">
              <div className="h-1.5 w-full rounded-full bg-[#F1EDE4] overflow-hidden flex gap-[1px]">
                {stats.totalItems > 0 && (
                  <>
                    {stats.byStatus.AVAILABLE > 0 && (
                      <div style={{ width: `${pctAvail}%` }} className="bg-[#477A65]" />
                    )}
                    {stats.byStatus.RESERVED > 0 && (
                      <div style={{ width: `${pctRes}%` }} className="bg-[#B49A62]" />
                    )}
                    {stats.byStatus.SOLD > 0 && (
                      <div style={{ width: `${pctSold}%` }} className="bg-[#4A5F72]" />
                    )}
                    {stats.byStatus.ARCHIVED > 0 && (
                      <div style={{ width: `${pctArch}%` }} className="bg-[#A6A299]" />
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Differentiated Typographic Status Strip */}
          <div className="mt-6 pt-5 border-t border-[#EFECE4] grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#5E5B54]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#477A65]" />
                Disponibles
              </p>
              <p className="mt-1 text-xl font-semibold text-[#477A65] tabular-nums">
                {stats.byStatus.AVAILABLE.toLocaleString('es-CO')}
              </p>
            </div>
            <div>
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#5E5B54]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#B49A62]" />
                Reservadas
              </p>
              <p className="mt-1 text-xl font-semibold text-[#252522] tabular-nums">
                {stats.byStatus.RESERVED.toLocaleString('es-CO')}
              </p>
            </div>
            <div>
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#5E5B54]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#4A5F72]" />
                Vendidas
              </p>
              <p className="mt-1 text-xl font-semibold text-[#252522] tabular-nums">
                {stats.byStatus.SOLD.toLocaleString('es-CO')}
              </p>
            </div>
            <div>
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#8C8981]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#A6A299]" />
                Archivadas
              </p>
              <p className="mt-1 text-xl font-medium text-[#8C8981] tabular-nums">
                {stats.byStatus.ARCHIVED.toLocaleString('es-CO')}
              </p>
            </div>
          </div>
        </Surface>

        {/* Right Architectural Ledger: Precious Metal + Stones + Photography Telemetry */}
        <Surface className="lg:col-span-7 flex flex-col justify-between overflow-hidden">
          <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[#EFECE4] flex-1">
            {/* Net Metal Weight */}
            <div className="p-6 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#8C8981]">
                  Peso Neto Total de Metal
                </span>
                <Scale className="h-4 w-4 text-[#B49A62] stroke-[1.6]" />
              </div>
              <div className="my-4">
                <p className="font-mono text-3xl sm:text-[32px] font-semibold tracking-tight text-[#252522] tabular-nums">
                  {formatGrams(stats.totalNetMetalG, 3)}
                </p>
                <p className="mt-1.5 text-xs text-[#8C8981]">
                  Suma dinámica de composiciones metálicas registradas
                </p>
              </div>
              <div className="text-[11px] text-[#5E5B54]">
                {stats.byMaterial.length} combinaci{stats.byMaterial.length === 1 ? 'ón' : 'ones'} activa
                {stats.byMaterial.length === 1 ? '' : 's'} de material y acabado
              </div>
            </div>

            {/* Stones Weight */}
            <div className="p-6 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#8C8981]">
                  Peso Total de Piedras
                </span>
                <Gem className="h-4 w-4 text-[#B49A62] stroke-[1.6]" />
              </div>
              <div className="my-4">
                <p className="font-mono text-3xl sm:text-[32px] font-semibold tracking-tight text-[#252522] tabular-nums">
                  {formatCarats(stats.totalStonesCt, 3)}
                </p>
                <p className="mt-1.5 text-xs text-[#8C8981]">
                  Equivalente exacto:{' '}
                  <strong className="font-mono text-[#252522] font-medium">
                    {formatGrams(stats.totalStonesG, 3)}
                  </strong>{' '}
                  (1 ct = 0,2 g)
                </p>
              </div>
              <div className="text-[11px] text-[#5E5B54]">
                Cálculo exacto por modalidad individual o grupo
              </div>
            </div>
          </div>

          {/* Refined Bottom Telemetry Bar */}
          <div className="border-t border-[#EFECE4] bg-[#FAF8F4] px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[#5E5B54]">
              <span className="inline-flex items-center gap-1.5">
                <Camera className="h-3.5 w-3.5 text-[#B49A62]" />
                <strong className="text-[#252522] tabular-nums">{photoStats.totalActivePhotos}</strong>{' '}
                fotografías ({photoStats.pendingPhotos} pend.)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <HardDrive className="h-3.5 w-3.5 text-[#8C8981]" />
                Almacenamiento local:{' '}
                <strong className="font-mono text-[#252522]">
                  {formatBytes(photoStats.localPhotoBytes)}
                </strong>
              </span>
            </div>
            <Link
              to="/informes"
              className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#8E6F32] hover:text-[#252522] transition-colors"
            >
              Ver informes →
            </Link>
          </div>
        </Surface>
      </div>

      {/* LOWER ANALYTICAL & ACTIVITY SECTION: 12-Column Balanced Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Materials Distribution Ledger */}
        <Surface className="lg:col-span-5 p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display text-xl font-semibold text-[#252522]">
                Distribución por Materiales
              </h3>
              <p className="text-[11px] text-[#8C8981]">
                Desglose por material, pureza y acabado
              </p>
            </div>
          </div>

          {stats.byMaterial.length === 0 ? (
            <div className="py-8 text-center space-y-3">
              <p className="text-xs text-[#8C8981]">
                Aún no hay piezas registradas en el inventario local.
              </p>
              {(!authSession || authSession.user.role !== 'READ_ONLY') && (
                <Link to="/inventario/nuevo">
                  <Button variant="primary" size="sm">
                    <Plus className="h-3.5 w-3.5 text-[#D5C39A]" />
                    Registrar primera prenda
                  </Button>
                </Link>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#EFECE4] text-left text-[10px] font-semibold uppercase tracking-[0.08em] text-[#8C8981]">
                    <th className="pb-2.5 pr-2">Composición</th>
                    <th className="pb-2.5 px-2 text-right">Piezas</th>
                    <th className="pb-2.5 pl-2 text-right">Metal neto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4F1EA]">
                  {stats.byMaterial.map((row) => (
                    <tr key={row.key} className="hover:bg-[#FAF8F4] transition-colors">
                      <td className="py-2.5 pr-2">
                        <span className="font-semibold text-[#252522]">{row.materialName}</span>
                        <span className="text-[#8C8981]">
                          {' '}
                          · {row.purityLabel} · {row.finishName}
                        </span>
                      </td>
                      <td className="py-2.5 px-2 text-right font-medium tabular-nums text-[#252522]">
                        {row.count}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-mono tabular-nums text-[#5E5B54]">
                        {formatGrams(row.netMetalG, 3)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Surface>

        {/* Category Distribution */}
        <Surface className="lg:col-span-4 p-6">
          <div className="mb-4">
            <h3 className="font-display text-xl font-semibold text-[#252522]">
              Por Categoría
            </h3>
            <p className="text-[11px] text-[#8C8981]">Proporción sobre el inventario registrado</p>
          </div>

          {stats.byCategory.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#8C8981]">
              Las categorías aparecerán aquí en cuanto registres piezas.
            </p>
          ) : (
            <div className="space-y-3.5">
              {stats.byCategory.map((cat) => {
                const pct = stats.totalItems > 0 ? Math.round((cat.count / stats.totalItems) * 100) : 0;
                return (
                  <div key={cat.categoryId}>
                    <div className="flex items-baseline justify-between text-xs mb-1.5">
                      <span className="font-medium text-[#252522]">{cat.categoryName}</span>
                      <span className="tabular-nums text-[#8C8981]">
                        <strong className="text-[#252522] font-semibold">{cat.count}</strong> · {pct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#F1EDE4] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#B49A62] transition-all duration-300"
                        style={{ width: `${Math.max(pct, 3)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Surface>

        {/* Recent Local Activity & Sync Queue */}
        <Surface className="lg:col-span-3 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-display text-xl font-semibold text-[#252522]">
                  Actividad Reciente
                </h3>
                <p className="text-[11px] text-[#8C8981]">Últimos registros locales</p>
              </div>
              <Clock className="h-4 w-4 text-[#B49A62]" />
            </div>

            {recentActivity.length === 0 ? (
              <p className="py-6 text-xs text-[#8C8981]">
                Sin movimientos registrados todavía en este dispositivo.
              </p>
            ) : (
              <ol className="space-y-3">
                {recentActivity.map((ev) => (
                  <li
                    key={ev.id}
                    className="relative pl-3.5 border-l border-[#E5E0D5] text-xs space-y-0.5"
                  >
                    <span className="absolute -left-[3.5px] top-1.5 h-1.5 w-1.5 rounded-full bg-[#B49A62]" />
                    <div className="flex items-center justify-between gap-2">
                      {ev.code ? (
                        <Link
                          to={`/inventario/${ev.entityId}`}
                          className="font-mono font-semibold text-[#252522] hover:text-[#B49A62]"
                        >
                          {ev.code}
                        </Link>
                      ) : (
                        <span className="font-semibold text-[#252522]">Movimiento</span>
                      )}
                      <span className="text-[10px] text-[#8C8981] whitespace-nowrap">
                        {formatDateTime(ev.timestamp)}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#5E5B54]">
                      {ACTION_LABELS[ev.action] ?? ev.action}
                      {ev.fieldName ? ` · ${ev.fieldName}` : ''}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="mt-5 pt-4 border-t border-[#EFECE4] flex items-center justify-between text-[11px]">
            <span className="text-[#8C8981]">
              Cola Outbox:{' '}
              <strong className="text-[#252522] tabular-nums">{stats.outboxPendingCount}</strong>
            </span>
            <Link
              to="/sincronizacion"
              className="font-semibold text-[#8E6F32] hover:text-[#252522]"
            >
              Ver estado →
            </Link>
          </div>
        </Surface>
      </div>
    </div>
  );
}
