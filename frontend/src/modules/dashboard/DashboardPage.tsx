import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  Camera,
  CheckCircle2,
  Clock,
  Gem,
  HardDrive,
  Package,
  PlusCircle,
  Scale,
} from 'lucide-react';
import { getDashboardStats, type DashboardStats } from '../../database/repositories/inventoryRepository';
import { getPhotoStorageStats, type PhotoStorageStats } from '../../database/repositories/photoRepository';
import { formatBytes, formatCarats, formatGrams } from '../../utils/formatters';

export function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [photoStats, setPhotoStats] = useState<PhotoStorageStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([getDashboardStats(), getPhotoStorageStats()])
      .then(([dash, photos]) => {
        if (!active) return;
        setStats(dash);
        setPhotoStats(photos);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading || !stats || !photoStats) {
    return (
      <div className="rounded-xl border border-[#e7e5e0] bg-white p-8 text-center text-sm text-[#5b6470]">
        Cargando métricas desde IndexedDB local...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#1e242b]">Panel de Control de Inventario</h2>
          <p className="text-sm text-[#5b6470]">
            Resumen calculado en tiempo real desde la base local del dispositivo.
          </p>
        </div>
        <Link
          to="/inventario/nuevo"
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#9a7b3e] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#7d622e]"
        >
          <PlusCircle className="h-4 w-4" />
          Nueva prenda
        </Link>
      </div>

      {/* Honest Offline Backup Warning */}
      {stats.outboxPendingCount > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700 mt-0.5" />
          <div className="flex-1">
            <p className="font-semibold">
              {stats.outboxPendingCount} operaci{stats.outboxPendingCount === 1 ? 'ón' : 'ones'} local
              {stats.outboxPendingCount === 1 ? '' : 'es'} pendiente
              {stats.outboxPendingCount === 1 ? '' : 's'} de sincronización
            </p>
            <p className="text-xs text-amber-800 mt-0.5">
              Los cambios están guardados en este dispositivo (IndexedDB) y aún no han sido confirmados por un servidor central ni cubiertos por los respaldos diarios (Fase 2–3).
            </p>
          </div>
          <Link
            to="/sincronizacion"
            className="shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            Ver cola
          </Link>
        </div>
      )}

      {/* Main KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <KpiCard label="Total prendas" value={String(stats.totalItems)} icon={Package} />
        <KpiCard
          label="Disponibles"
          value={String(stats.byStatus.AVAILABLE)}
          icon={CheckCircle2}
          accent="text-emerald-700"
        />
        <KpiCard
          label="Reservadas"
          value={String(stats.byStatus.RESERVED)}
          icon={Clock}
          accent="text-amber-700"
        />
        <KpiCard
          label="Vendidas"
          value={String(stats.byStatus.SOLD)}
          icon={Gem}
          accent="text-sky-700"
        />
        <KpiCard
          label="Archivadas"
          value={String(stats.byStatus.ARCHIVED)}
          icon={Archive}
          accent="text-stone-600"
        />
      </div>

      {/* Calculated Weight & Sync Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl border border-[#e7e5e0] bg-white p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#5b6470]">
            <span>Peso neto total de metal</span>
            <Scale className="h-4 w-4 text-[#9a7b3e]" />
          </div>
          <p className="mt-2 text-2xl font-bold">{formatGrams(stats.totalNetMetalG, 3)}</p>
          <p className="mt-1 text-xs text-[#5b6470]">
            Calculado dinámicamente sumando composiciones metálicas.
          </p>
        </div>

        <div className="rounded-xl border border-[#e7e5e0] bg-white p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#5b6470]">
            <span>Peso total de piedras</span>
            <Gem className="h-4 w-4 text-[#9a7b3e]" />
          </div>
          <p className="mt-2 text-2xl font-bold">{formatCarats(stats.totalStonesCt, 3)}</p>
          <p className="mt-1 text-xs text-[#5b6470]">
            Equivalente: <strong>{formatGrams(stats.totalStonesG, 3)}</strong> (1 ct = 0,2 g)
          </p>
        </div>

        <div className="rounded-xl border border-[#e7e5e0] bg-white p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#5b6470]">
            <span>Fotografías y almacenamiento</span>
            <Camera className="h-4 w-4 text-[#9a7b3e]" />
          </div>
          <p className="mt-2 text-2xl font-bold">{photoStats.totalActivePhotos} fotos</p>
          <p className="mt-1 text-xs text-[#5b6470] flex items-center gap-1.5">
            <HardDrive className="h-3.5 w-3.5" />
            Local: {formatBytes(photoStats.localPhotoBytes)} · {photoStats.pendingPhotos} pendientes
          </p>
        </div>
      </div>

      {/* Distributions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-[#e7e5e0] bg-white p-5">
          <h3 className="text-sm font-bold text-[#1e242b] mb-3">Distribución por Material</h3>
          {stats.byMaterial.length === 0 ? (
            <p className="text-sm text-[#5b6470]">
              Aún no hay prendas registradas. Crea la primera prenda para ver la distribución por material.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#e7e5e0] text-left text-xs uppercase text-[#5b6470]">
                    <th className="py-2 pr-2">Material · Pureza · Acabado</th>
                    <th className="py-2 px-2 text-right">Prendas</th>
                    <th className="py-2 pl-2 text-right">Metal neto</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.byMaterial.map((row) => (
                    <tr key={row.key} className="border-b border-[#f1efea] last:border-0">
                      <td className="py-2.5 pr-2 font-medium">
                        {row.materialName} · {row.purityLabel} · {row.finishName}
                      </td>
                      <td className="py-2.5 px-2 text-right">{row.count}</td>
                      <td className="py-2.5 pl-2 text-right font-mono text-xs">
                        {formatGrams(row.netMetalG, 3)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[#e7e5e0] bg-white p-5">
          <h3 className="text-sm font-bold text-[#1e242b] mb-3">Distribución por Categoría</h3>
          {stats.byCategory.length === 0 ? (
            <p className="text-sm text-[#5b6470]">
              Sin registros todavía. Puedes iniciar registrando prendas desde el botón "Nueva prenda".
            </p>
          ) : (
            <div className="space-y-2.5">
              {stats.byCategory.map((cat) => {
                const pct = stats.totalItems > 0 ? Math.round((cat.count / stats.totalItems) * 100) : 0;
                return (
                  <div key={cat.categoryId}>
                    <div className="flex justify-between text-sm mb-1">
                      <span className="font-medium">{cat.categoryName}</span>
                      <span className="text-[#5b6470]">
                        {cat.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#f1efea] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#9a7b3e]"
                        style={{ width: `${Math.max(pct, 3)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  icon: Icon,
  accent = 'text-[#1e242b]',
}: {
  label: string;
  value: string;
  icon: React.ComponentType<{ className?: string }>;
  accent?: string;
}) {
  return (
    <div className="rounded-xl border border-[#e7e5e0] bg-white p-4">
      <div className="flex items-center justify-between text-xs font-medium text-[#5b6470]">
        <span>{label}</span>
        <Icon className="h-4 w-4 text-[#9a7b3e]" />
      </div>
      <p className={`mt-2 text-2xl font-bold ${accent}`}>{value}</p>
    </div>
  );
}
