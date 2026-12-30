import { Route, Routes } from 'react-router-dom';
import { HomeRedirect } from './auth/home';
import { RequireAuth } from './auth/RequireAuth';
import { AppLayout } from './layout/AppLayout';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { LoginPage } from './pages/LoginPage';
import { LocationsPage } from './admin/LocationsPage';
import { UsersPage } from './admin/UsersPage';
import { CustomerDetailPage } from './customers/CustomerDetailPage';
import { CustomersPage } from './customers/CustomersPage';
import { InvoicesPage } from './invoices/InvoicesPage';
import { NewWorkOrderPage } from './work-orders/NewWorkOrderPage';
import { WorkOrderPage } from './work-orders/WorkOrderPage';
import { WorkOrdersPage } from './work-orders/WorkOrdersPage';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route path="/change-password" element={<ChangePasswordPage />} />
          <Route element={<RequireAuth roles={['ADMIN', 'MANAGER', 'ADVISOR']} />}>
            <Route path="/customers" element={<CustomersPage />} />
            <Route path="/customers/:id" element={<CustomerDetailPage />} />
          </Route>
          <Route path="/work-orders" element={<WorkOrdersPage />} />
          <Route path="/work-orders/:id" element={<WorkOrderPage />} />
          <Route element={<RequireAuth roles={['ADMIN', 'MANAGER', 'ADVISOR']} />}>
            <Route path="/work-orders/new" element={<NewWorkOrderPage />} />
          </Route>
          <Route element={<RequireAuth roles={['ADMIN', 'MANAGER', 'ADVISOR']} />}>
            <Route path="/invoices" element={<InvoicesPage />} />
          </Route>
          <Route element={<RequireAuth roles={['ADMIN']} />}>
            <Route path="/admin/locations" element={<LocationsPage />} />
            <Route path="/admin/users" element={<UsersPage />} />
          </Route>
        </Route>
      </Route>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  );
}
