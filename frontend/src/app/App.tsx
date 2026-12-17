import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useAppContext } from './AppContext';
import { ToastProvider } from '../components/ui/ToastContext';
import { AppLayout } from '../layouts/AppLayout';
import { DashboardPage } from '../modules/dashboard/DashboardPage';
import { InventoryListPage } from '../modules/inventory/InventoryListPage';
import { JewelryFormPage } from '../modules/inventory/JewelryFormPage';
import { JewelryDetailPage } from '../modules/inventory/JewelryDetailPage';
import { CatalogsPage } from '../modules/categories/CatalogsPage';
import { LabelsPage } from '../modules/labels/LabelsPage';
import { OutboxStatusPage } from '../modules/sync/OutboxStatusPage';
import { ImportPage } from '../modules/import/ImportPage';
import { ReportsPage } from '../modules/reports/ReportsPage';
import { UsersAuditPage } from '../modules/users/UsersAuditPage';
import { BackupsPage } from '../modules/backups/BackupsPage';

function AppRoutes() {
  const { ready, error } = useAppContext();

  if (!ready) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#F8F6F1] text-xs tracking-wide text-[#8C8981]">
        <div className="h-5 w-5 rounded-full border-2 border-[#D5C39A] border-t-[#252522] animate-spin" />
        <span>Preparando bóveda local de inventario...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8F6F1] p-6">
        <div className="max-w-md rounded-xl border border-[#E8C5C2] bg-[#FBF1F0] p-6 text-sm text-[#B85C55] space-y-2">
          <h1 className="font-display text-xl font-semibold">Error de almacenamiento local</h1>
          <p className="text-xs leading-relaxed">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/inventario" element={<InventoryListPage />} />
        <Route path="/inventario/nuevo" element={<JewelryFormPage />} />
        <Route path="/inventario/:id" element={<JewelryDetailPage />} />
        <Route path="/inventario/:id/editar" element={<JewelryFormPage />} />
        <Route path="/catalogos" element={<CatalogsPage />} />
        <Route path="/etiquetas" element={<LabelsPage />} />
        <Route path="/informes" element={<ReportsPage />} />
        <Route path="/importar" element={<ImportPage />} />
        <Route path="/usuarios" element={<UsersAuditPage />} />
        <Route path="/respaldos" element={<BackupsPage />} />
        <Route path="/sincronizacion" element={<OutboxStatusPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AppProvider>
          <AppRoutes />
        </AppProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
