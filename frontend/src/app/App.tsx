import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useAppContext } from './AppContext';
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

function AppRoutes() {
  const { ready, error } = useAppContext();

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#faf9f7] text-sm text-[#5b6470]">
        Inicializando base de datos local IndexedDB...
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#faf9f7] p-6">
        <div className="max-w-md rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800 space-y-2">
          <h1 className="font-bold">Error al inicializar almacenamiento local</h1>
          <p>{error}</p>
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
        <Route path="/sincronizacion" element={<OutboxStatusPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <AppRoutes />
      </AppProvider>
    </BrowserRouter>
  );
}
