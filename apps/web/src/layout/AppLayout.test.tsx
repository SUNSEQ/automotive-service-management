import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, test, vi } from 'vitest';
import { TestProviders } from '../test-utils';
import { AppLayout } from './AppLayout';

let role = 'ADVISOR';
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u', name: 'U', role, mustChangePassword: false },
    logout: vi.fn(),
  }),
}));
vi.mock('../auth/LocationContext', () => ({
  useAccessibleLocations: () => [],
  useCurrentLocation: () => ({ locationId: '', setLocationId: () => undefined }),
}));

function renderLayout() {
  render(
    <TestProviders>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AppLayout />
      </MemoryRouter>
    </TestProviders>,
  );
}

describe('AppLayout nav', () => {
  test('technician sees My jobs', () => {
    role = 'TECHNICIAN';
    renderLayout();
    expect(screen.getByRole('link', { name: 'My jobs' })).toHaveAttribute('href', '/work-orders');
    expect(screen.queryByRole('link', { name: 'Work orders' })).not.toBeInTheDocument();
  });

  test('technician has no Customers link; advisor does', () => {
    role = 'TECHNICIAN';
    renderLayout();
    expect(screen.queryByRole('link', { name: 'Customers' })).not.toBeInTheDocument();
    cleanup();
    role = 'ADVISOR';
    renderLayout();
    expect(screen.getByRole('link', { name: 'Customers' })).toHaveAttribute('href', '/customers');
  });

  test('advisor sees Work orders', () => {
    role = 'ADVISOR';
    renderLayout();
    expect(screen.getByRole('link', { name: 'Work orders' })).toHaveAttribute(
      'href',
      '/work-orders',
    );
    expect(screen.queryByRole('link', { name: 'My jobs' })).not.toBeInTheDocument();
  });

  test('Invoices link shows for advisor and hides for technician', () => {
    role = 'ADVISOR';
    renderLayout();
    expect(screen.getByRole('link', { name: 'Invoices' })).toHaveAttribute('href', '/invoices');
    cleanup();
    role = 'TECHNICIAN';
    renderLayout();
    expect(screen.queryByRole('link', { name: 'Invoices' })).not.toBeInTheDocument();
  });
});
