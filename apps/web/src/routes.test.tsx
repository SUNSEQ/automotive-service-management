import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, test, vi } from 'vitest';
import { AppRoutes } from './routes';
import { TestProviders } from './test-utils';

let role = 'TECHNICIAN';
vi.mock('./auth/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u', name: 'U', role, mustChangePassword: false },
    ready: true,
    logout: vi.fn(),
  }),
}));
vi.mock('./auth/LocationContext', () => ({
  useAccessibleLocations: () => [],
  useCurrentLocation: () => ({ locationId: '', setLocationId: () => undefined }),
}));

describe('customer routes', () => {
  test.each(['/customers', '/customers/abc'])('technician is denied %s', (path) => {
    role = 'TECHNICIAN';
    render(
      <TestProviders>
        <MemoryRouter
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          initialEntries={[path]}
        >
          <AppRoutes />
        </MemoryRouter>
      </TestProviders>,
    );
    expect(screen.getByText("You don't have access to this page")).toBeTruthy();
  });
});

describe('invoice routes', () => {
  test('technician is denied /invoices', () => {
    role = 'TECHNICIAN';
    render(
      <TestProviders>
        <MemoryRouter
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          initialEntries={['/invoices']}
        >
          <AppRoutes />
        </MemoryRouter>
      </TestProviders>,
    );
    expect(screen.getByText("You don't have access to this page")).toBeTruthy();
  });
});
