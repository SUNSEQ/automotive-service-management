import { MantineProvider } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext';
import { LocationProvider } from './auth/LocationContext';
import { AppRoutes } from './routes';

export function App() {
  return (
    <MantineProvider>
      <Notifications />
      <BrowserRouter>
        <AuthProvider>
          <LocationProvider>
            <AppRoutes />
          </LocationProvider>
        </AuthProvider>
      </BrowserRouter>
    </MantineProvider>
  );
}
