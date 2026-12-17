import { useEffect, useState } from 'react';
import { Download, FileBarChart2 } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { getDashboardStats, type DashboardStats } from '../../database/repositories/inventoryRepository';
import {
  apiDownloadReportXlsx,
  apiGetReportSummary,
  type ServerReportSummary,
} from '../../services/apiClient';
import { formatCarats, formatGrams } from '../../utils/formatters';

export function ReportsPage() {
  const { authSession } = useAppContext();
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
      } else if (localStats) {
        // Offline CSV export directly readable by Excel when disconnected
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
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#1e242b]">Informes de Inventario</h2>
          <p className="text-sm text-[#5b6470]">
            Totales operativos de prendas y pesos ({serverReport ? 'datos centrales del servidor' : 'datos locales IndexedDB'}). Sin valoración económica automática.
          </p>
        </div>
        <button
          type="button"
          disabled={downloading}
          onClick={() => void handleExportExcel()}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#9a7b3e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#7d622e] disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          {downloading
            ? 'Generando...'
            : serverReport
              ? 'Exportar a Excel (.xlsx)'
              : 'Exportar para Excel (.csv offline)'}
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <SummaryCard label="Total prendas" value={String(totalItems)} />
        <SummaryCard label="Peso neto metal" value={formatGrams(totalMetalG, 3)} />
        <SummaryCard label="Piedras (quilates)" value={formatCarats(totalStonesCt, 3)} />
        <SummaryCard label="Piedras (gramos · 1ct=0,2g)" value={formatGrams(totalStonesG, 3)} />
      </div>

      {serverReport ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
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
        <div className="rounded-xl border border-[#e7e5e0] bg-white p-5 text-xs text-[#5b6470] flex items-center gap-2">
          <FileBarChart2 className="h-4 w-4 text-[#9a7b3e]" />
          <span>
            Mostrando totales desde IndexedDB local. Conéctate al servidor para obtener el desglose consolidado multiusuario y la exportación <code>.xlsx</code> multi-hoja.
          </span>
        </div>
      )}
    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[#e7e5e0] bg-white p-4">
      <p className="text-xs font-semibold uppercase text-[#5b6470]">{label}</p>
      <p className="mt-2 text-xl font-bold font-mono">{value}</p>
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
    <div className="rounded-xl border border-[#e7e5e0] bg-white p-5 overflow-x-auto">
      <h3 className="text-sm font-bold mb-3">{title}</h3>
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-[#e7e5e0] text-left uppercase text-[#5b6470]">
            {headers.map((h) => (
              <th key={h} className="py-2 pr-2">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={idx} className="border-b border-[#f1efea] last:border-0">
              {row.map((cell, ci) => (
                <td key={ci} className={`py-2 pr-2 ${ci >= 1 ? 'font-mono' : 'font-medium'}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
