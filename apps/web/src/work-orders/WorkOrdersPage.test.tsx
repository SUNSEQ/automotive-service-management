import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { TestProviders } from '../test-utils';
import { WorkOrdersPage } from './WorkOrdersPage';

const loc = { id: 'loc-1', listeners: new Set<() => void>() };
const switchLocation = (id: string) => {
  loc.id = id;
  loc.listeners.forEach((l) => l());
};
vi.mock('../auth/LocationContext', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    useCurrentLocation: () => ({
      locationId: useSyncExternalStore(
        (cb) => {
          loc.listeners.add(cb);
          return () => loc.listeners.delete(cb);
        },
        () => loc.id,
      ),
      setLocationId: switchLocation,
    }),
  };
});

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1', role: 'ADVISOR' } }),
}));

const row = (id: string, number: string, totalCents: number, needsReapproval: boolean) => ({
  id,
  number,
  status: 'APPROVED',
  locationId: 'loc-1',
  customer: { id: 'c1', name: 'Ada Lovelace' },
  vehicle: { id: 'v1', label: '2003 Honda Accord' },
  advisor: { id: 'a1', name: 'Al Advisor' },
  promisedAt: null,
  totalCents,
  needsReapproval,
  updatedAt: '2026-12-30T10:00:00.000Z',
});

afterEach(() => {
  vi.restoreAllMocks();
  loc.id = 'loc-1';
});

describe('WorkOrdersPage', () => {
  test('renders rows, flags only the re-approval row, formats totals', async () => {
    const urls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      urls.push(String(input));
      return Promise.resolve(
        new Response(
          JSON.stringify({
            items: [row('1', 'MAIN-1001', 20129, true), row('2', 'MAIN-1002', 5000, false)],
            total: 2,
            page: 1,
            pageSize: 25,
          }),
          { status: 200 },
        ),
      );
    });
    render(
      <TestProviders>
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <WorkOrdersPage />
        </MemoryRouter>
      </TestProviders>,
    );
    expect(await screen.findByText('MAIN-1001')).toBeInTheDocument();
    expect(screen.getByText('MAIN-1002')).toBeInTheDocument();
    expect(screen.getByText('$201.29')).toBeInTheDocument();
    expect(screen.getAllByText('Needs re-approval')).toHaveLength(1);
    await waitFor(() => expect(urls[0]).toContain('locationId=loc-1'));
  });

  test('switching location resets to page 1', async () => {
    const urls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      urls.push(String(input));
      return Promise.resolve(
        new Response(
          JSON.stringify({
            items: [row('1', 'MAIN-1001', 20129, false)],
            total: 60,
            page: 1,
            pageSize: 25,
          }),
          { status: 200 },
        ),
      );
    });
    render(
      <TestProviders>
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <WorkOrdersPage />
        </MemoryRouter>
      </TestProviders>,
    );
    await screen.findByText('MAIN-1001');
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    await waitFor(() => expect(urls.some((u) => u.includes('page=2'))).toBe(true));
    act(() => switchLocation('loc-2'));
    await waitFor(() => {
      const last = urls[urls.length - 1] ?? '';
      expect(last).toContain('locationId=loc-2');
      expect(last).toContain('page=1');
    });
  });
});
