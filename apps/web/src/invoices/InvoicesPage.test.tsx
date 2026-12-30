import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { TestProviders } from '../test-utils';
import { InvoicesPage } from './InvoicesPage';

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

const row = (n: number, balanceCents: number, status: string) => ({
  id: `i${n}`,
  number: `MAIN-INV-${1000 + n}`,
  issuedAt: '2026-12-30T10:00:00.000Z',
  workOrder: { id: `w${n}`, number: `MAIN-${1000 + n}` },
  customerName: 'Ada Lovelace',
  totalCents: 20000,
  balanceCents,
  status,
});

afterEach(() => {
  vi.restoreAllMocks();
  loc.id = 'loc-1';
});

function setup(total: number) {
  const urls: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    urls.push(String(input));
    return Promise.resolve(
      new Response(
        JSON.stringify({
          items: [row(1, 14748, 'PARTLY_PAID'), row(2, 0, 'PAID')],
          total,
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
        <InvoicesPage />
      </MemoryRouter>
    </TestProviders>,
  );
  return urls;
}

describe('InvoicesPage', () => {
  test('renders rows with links, money and status badges; defaults to Outstanding', async () => {
    const urls = setup(2);
    expect(await screen.findByText('MAIN-INV-1001')).toBeInTheDocument();
    expect(screen.getByText('$147.48')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('Partly paid')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'MAIN-1001' })).toHaveAttribute(
      'href',
      '/work-orders/w1',
    );
    await waitFor(() => expect(urls[0]).toContain('status=OUTSTANDING'));
    expect(urls[0]).toContain('locationId=loc-1');
  });

  test('changing status to Paid refetches with status=PAID on page 1', async () => {
    const urls = setup(60);
    await screen.findByText('MAIN-INV-1001');
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    await waitFor(() => expect(urls.some((u) => u.includes('page=2'))).toBe(true));
    fireEvent.click(screen.getByRole('textbox', { name: 'Status' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Paid' }));
    await waitFor(() => {
      const last = urls[urls.length - 1] ?? '';
      expect(last).toContain('status=PAID');
      expect(last).toContain('page=1');
    });
  });

  test('switching location resets to page 1 and keeps the status filter', async () => {
    const urls = setup(60);
    await screen.findByText('MAIN-INV-1001');
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    await waitFor(() => expect(urls.some((u) => u.includes('page=2'))).toBe(true));
    act(() => switchLocation('loc-2'));
    await waitFor(() => {
      const last = urls[urls.length - 1] ?? '';
      expect(last).toContain('locationId=loc-2');
      expect(last).toContain('page=1');
      expect(last).toContain('status=OUTSTANDING');
    });
  });
});
