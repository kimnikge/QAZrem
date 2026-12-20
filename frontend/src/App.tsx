import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LocationProvider } from './context/LocationContext';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { ReportsPage } from './pages/ReportsPage';
import { CatalogPage } from './pages/CatalogPage';
import { ClientsPage } from './pages/ClientsPage';
import { SettingsPage } from './pages/SettingsPage';
import { DashboardPage } from './pages/DashboardPage';
import { CreateOrderPage } from './pages/CreateOrderPage';
import { OrderDetailPage } from './pages/OrderDetailPage';
import { PartsPage } from './pages/PartsPage';
import { ServicesPage } from './pages/ServicesPage';
import { CommissionRulesPage } from './pages/CommissionRulesPage';
import { PayrollPage } from './pages/PayrollPage';
import { PrintOrderPage } from './pages/PrintOrderPage';
import { FinancePage } from './pages/FinancePage';
import { WarehouseCategoriesPage } from './pages/WarehouseCategories';
import { WarehouseInventoryPage } from './pages/WarehouseInventory';
import { AdminPermissionsPage } from './pages/AdminPermissionsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { WarehouseLayout } from './pages/warehouse/WarehouseLayout';
import { StockDocumentsPage } from './pages/warehouse/StockDocumentsPage';
import { StockDocumentCardPage } from './pages/warehouse/StockDocumentCardPage';
import { StockDocumentPrintPage } from './pages/warehouse/StockDocumentPrintPage';
import { WarehouseInventoryPrintPage } from './pages/warehouse/WarehouseInventoryPrintPage';
import { WarehouseLabelsPage } from './pages/warehouse/WarehouseLabelsPage';
import { WarehouseLabelPrintPage } from './pages/warehouse/WarehouseLabelPrintPage';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, initialized } = useAuth();
  if (!initialized) return null;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function AdminRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, initialized, user } = useAuth();
  if (!initialized) return null;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (user?.role !== 'admin') return <Navigate to="/" replace />;
  return <>{children}</>;
}

/** Создание заказов: admin и приёмщик (мастер только ведёт существующие). */
function CreateOrderRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, initialized, user } = useAuth();
  if (!initialized) return null;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (user?.role === 'master') return <Navigate to="/" replace />;
  return <>{children}</>;
}

/** Финансы: admin — полностью, master — только свой расчёт; приёмщику закрыто. */
function FinanceRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, initialized, user } = useAuth();
  if (!initialized) return null;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (user?.role === 'reception') return <Navigate to="/" replace />;
  return <>{children}</>;
}

function AppRoutes() {
  const { isAuthenticated } = useAuth();

  return (
    <Routes>
      <Route path="/login" element={isAuthenticated ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route path="/warehouse/documents/:id/print" element={<ProtectedRoute><StockDocumentPrintPage /></ProtectedRoute>} />
      <Route path="/warehouse/inventory/:id/print" element={<AdminRoute><WarehouseInventoryPrintPage /></AdminRoute>} />
      <Route path="/warehouse/labels/print/:partId" element={<ProtectedRoute><WarehouseLabelPrintPage /></ProtectedRoute>} />
      <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/create-order" element={<CreateOrderRoute><><DashboardPage /><CreateOrderPage /></></CreateOrderRoute>} />
        <Route path="/orders/:id" element={<ProtectedRoute><><DashboardPage /><OrderDetailPage /></></ProtectedRoute>} />
        <Route path="/print-order/:id" element={<PrintOrderPage />} />
        <Route path="/parts" element={<Navigate to="/warehouse/stock" replace />} />
        <Route path="/warehouse" element={<WarehouseLayout />}>
          <Route index element={<Navigate to="stock" replace />} />
          <Route path="stock" element={<PartsPage />} />
          <Route path="receipts" element={<StockDocumentsPage type="receipt" />} />
          <Route path="writeoffs" element={<StockDocumentsPage type="writeoff" />} />
          <Route path="transfers" element={<StockDocumentsPage type="transfer" />} />
          <Route path="supplier-returns" element={<StockDocumentsPage type="supplier_return" />} />
          <Route path="documents/:id" element={<StockDocumentCardPage />} />
          <Route path="labels" element={<WarehouseLabelsPage />} />
        </Route>
        <Route path="/catalog" element={<CatalogPage />} />
        <Route path="/clients" element={<ClientsPage />} />
        <Route path="/services" element={<ServicesPage />} />
        <Route path="/commission-rules" element={<AdminRoute><CommissionRulesPage /></AdminRoute>} />
        <Route path="/payroll" element={<AdminRoute><PayrollPage /></AdminRoute>} />
        <Route path="/finance" element={<FinanceRoute><FinancePage /></FinanceRoute>} />
        <Route path="/analytics" element={<AdminRoute><AnalyticsPage /></AdminRoute>} />
        <Route path="/reports" element={<AdminRoute><ReportsPage /></AdminRoute>} />
        <Route path="/warehouse/categories" element={<AdminRoute><WarehouseCategoriesPage /></AdminRoute>} />
        <Route path="/warehouse/inventory" element={<AdminRoute><WarehouseInventoryPage /></AdminRoute>} />
        <Route path="/permissions" element={<AdminRoute><AdminPermissionsPage /></AdminRoute>} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/settings" element={<AdminRoute><SettingsPage /></AdminRoute>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <LocationProvider>
          <AppRoutes />
        </LocationProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
