import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { AppRoutes } from '../routes';
import { TestProviders } from '../test-utils';

const session = { id: 'u', name: 'U', role: 'TECHNICIAN', mustChangePassword: true };

vi.mock('../api/client', async (orig) => ({
  ...(await orig<typeof import('../api/client')>()),
  api: vi.fn(async () => undefined),
}));
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    user: session,
    ready: true,
    logout: vi.fn(),
    refresh: async () => {
      session.mustChangePassword = false;
    },
  }),
}));
vi.mock('../auth/LocationContext', () => ({
  useAccessibleLocations: () => [],
  useCurrentLocation: () => ({ locationId: '', setLocationId: () => undefined }),
}));
vi.mock('../work-orders/WorkOrdersPage', () => ({
  WorkOrdersPage: () => <h1>Work orders page</h1>,
}));
vi.mock('../customers/CustomersPage', () => ({ CustomersPage: () => <h1>Customers page</h1> }));

describe('change password redirect', () => {
  beforeEach(() => {
    session.mustChangePassword = true;
  });

  test.each([
    ['TECHNICIAN', 'Work orders page'],
    ['ADVISOR', 'Customers page'],
  ])('%s lands on their home page', async (role, heading) => {
    session.role = role;
    render(
      <TestProviders>
        <MemoryRouter
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          initialEntries={['/change-password']}
        >
          <AppRoutes />
        </MemoryRouter>
      </TestProviders>,
    );
    fireEvent.change(screen.getByLabelText('Current password'), {
      target: { value: 'Old-Password-123' },
    });
    fireEvent.change(screen.getByLabelText('New password (min 12 characters)'), {
      target: { value: 'New-Password-1234' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: heading })).toBeTruthy());
    expect(screen.queryByText("You don't have access to this page")).toBeNull();
  });
});
