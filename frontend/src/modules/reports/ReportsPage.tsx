import { useEffect, useState } from 'react';
import { Download, FileBarChart2 } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { Button, Surface } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/ToastContext';
import { getDashboardStats, type DashboardStats } from '../../database/repositories/inventoryRepository';
import {
  apiDownloadReportXlsx,
  apiGetReportSummary,
  type ServerReportSummary,
} from '../../services/apiClient';
import { formatCarats, formatGrams } from '../../utils/formatters';

export function ReportsPage() {
  const { authSession } = useAppContext();
  const { notify } = useToast();
  const [serverReport, setServerReport] = useState<ServerReportSummary | null>(null);
  const [localStats, setLocalStats] = useState<DashboardStats | null>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    void getDashboardStats().then(setLocalStats);
    if (authSession && !authSession.device_revoked) {
      apiGetReportSummary(authSession)
        .then(setServerReport)
        .catch(() => setServerReport(null));
    }
  }, [authSession]);

  async function handleExportExcel() {
    setDownloading(true);
    try {
      if (authSession && !authSession.device_revoked) {
        const blob = await apiDownloadReportXlsx(authSession);
        triggerDownload(blob, `reporte_inventario_${new Date().toISOString().slice(0, 10)}.xlsx`);
        notify({ tone: 'success', title: 'Reporte Excel (.xlsx) descargado' });
      } else if (localStats) {
        const lines = [
          'Seccion,Descripcion,Prendas,MetalNeto_g',
          `Total,Inventario Local,${localStats.totalItems},${localStats.totalNetMetalG}`,
          ...localStats.byCategory.map((c) => `Categoria,"${c.categoryName}",${c.count},`),
          ...localStats.byMaterial.map(
            (m) => `Material,"${m.materialName} ${m.purityLabel} ${m.finishName}",${m.count},${m.netMetalG}`,
          ),
        ];
        const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        triggerDownload(blob, `reporte_inventario_offline_${new Date().toISOString().slice(0, 10)}.csv`);
        notify({ tone: 'success', title: 'Exportación offline (.csv para Excel) descargada' });
      }
    } finally {
      setDownloading(false);
    }
  }

  function triggerDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const totalItems = serverReport?.total_items ?? localStats?.totalItems ?? 0;
  const totalMetalG = serverReport?.total_net_metal_g ?? localStats?.totalNetMetalG ?? 0;
  const totalStonesCt = serverReport?.total_stones_ct ?? localStats?.totalStonesCt ?? 0;
  const totalStonesG = serverReport?.total_stones_g ?? localStats?.totalStonesG ?? 0;

  return (
    <div className="space-y-5 animate-jc-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-[#8C8981]">
          Consolidado operativo de cantidades y pesos ({serverReport ? 'servidor central' : 'base local IndexedDB'}). Sin valoración económica automática.
        </p>
        <Button type="button" variant="primary" size="md" loading={downloading} onClick={() => void handleExportExcel()}>
          <Download className="h-4 w-4 text-[#D5C39A]" />
          {serverReport ? 'Exportar Excel (.xlsx)' : 'Exportar Excel (.csv offline)'}
        </Button>
      </div>

      {/* Unified Architectural Metrics Strip */}
      <Surface className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#EFECE4]">
        <MetricCell label="Total prendas" value={totalItems.toLocaleString('es-CO')} editorial />
        <MetricCell label="Peso neto metal" value={formatGrams(totalMetalG, 3)} />
        <MetricCell label="Piedras (quilates)" value={formatCarats(totalStonesCt, 3)} />
        <MetricCell label="Equivalente piedras" value={formatGrams(totalStonesG, 3)} sub="1 ct = 0,2 g" />
      </Surface>

      {serverReport ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <ReportTable
            title="Inventario por Estado"
            headers={['Estado', 'Prendas', 'Metal neto (g)', 'Piedras (ct)']}
            rows={serverReport.by_status.map((r) => [
              r.label,
              String(r.count),
              r.net_metal_g.toFixed(3),
              r.stones_ct.toFixed(3),
            ])}
          />
          <ReportTable
            title="Inventario por Categoría"
            headers={['Categoría', 'Prendas', 'Metal neto (g)', 'Piedras (ct)']}
            rows={serverReport.by_category.map((r) => [
              r.category_name,
              String(r.count),
              r.net_metal_g.toFixed(3),
              r.stones_ct.toFixed(3),
            ])}
          />
          <ReportTable
            title="Por Material y Pureza"
            headers={['Material', 'Pureza', 'Prendas', 'Metal neto (g)']}
            rows={serverReport.by_purity.map((r) => [
              r.material_name,
              r.purity_label,
              String(r.count),
              r.net_metal_g.toFixed(3),
            ])}
          />
          <ReportTable
            title="Por Acabado"
            headers={['Material', 'Acabado', 'Prendas', 'Metal neto (g)']}
            rows={serverReport.by_finish.map((r) => [
              r.material_name,
              r.finish_name,
              String(r.count),
              r.net_metal_g.toFixed(3),
            ])}
          />
        </div>
      ) : (
        <Surface className="p-5 flex items-center gap-3 text-xs text-[#5E5B54]">
          <FileBarChart2 className="h-4 w-4 text-[#B49A62] shrink-0" />
          <span>
            Mostrando totales desde IndexedDB local. Inicia sesión con el servidor en{' '}
            <strong>Sincronización</strong> para obtener el desglose consolidado multiusuario y exportar el libro <code>.xlsx</code> multi-hoja.
          </span>
        </Surface>
      )}
    </div>
  );
}

function MetricCell({
  label,
  value,
  sub,
  editorial = false,
}: {
  label: string;
  value: string;
  sub?: string;
  editorial?: boolean;
}) {
  return (
    <div className="p-5">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C8981]">{label}</p>
      <p
        className={`mt-1.5 font-semibold text-[#252522] tabular-nums ${
          editorial ? 'font-display text-3xl' : 'font-mono text-xl'
        }`}
      >
        {value}
      </p>
      {sub && <p className="mt-0.5 text-[10.5px] text-[#8C8981]">{sub}</p>}
    </div>
  );
}

function ReportTable({
  title,
  headers,
  rows,
}: {
  title: string;
  headers: string[];
  rows: string[][];
}) {
  return (
    <Surface className="p-5 overflow-x-auto">
      <h3 className="font-display text-xl font-semibold text-[#252522] mb-3.5">{title}</h3>
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-[#EFECE4] text-left text-[10px] font-semibold uppercase tracking-[0.09em] text-[#8C8981]">
            {headers.map((h, idx) => (
              <th key={h} className={`py-2 pr-2 ${idx >= 1 ? 'text-right' : ''}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#F4F1EA]">
          {rows.map((row, idx) => (
            <tr key={idx} className="hover:bg-[#FAF8F4]">
              {row.map((cell, ci) => (
                <td
                  key={ci}
                  className={`py-2.5 pr-2 ${
                    ci >= 1 ? 'text-right font-mono tabular-nums text-[#5E5B54]' : 'font-medium text-[#252522]'
                  }`}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Surface>
  );
}
