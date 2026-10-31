import { Navigate, Route, Routes } from 'react-router-dom';
import { RequireAuth } from './auth/RequireAuth';
import { AppLayout } from './layout/AppLayout';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { LoginPage } from './pages/LoginPage';
import { LocationsPage } from './admin/LocationsPage';
import { UsersPage } from './admin/UsersPage';
import { Placeholder } from './pages/Placeholder';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route path="/change-password" element={<ChangePasswordPage />} />
          <Route path="/customers" element={<Placeholder title="Customers" />} />
          <Route path="/customers/:id" element={<Placeholder title="Customer" />} />
          <Route element={<RequireAuth roles={['ADMIN']} />}>
            <Route path="/admin/locations" element={<LocationsPage />} />
            <Route path="/admin/users" element={<UsersPage />} />
          </Route>
        </Route>
      </Route>
      <Route path="/" element={<Navigate to="/customers" replace />} />
      <Route path="*" element={<Navigate to="/customers" replace />} />
    </Routes>
  );
}
