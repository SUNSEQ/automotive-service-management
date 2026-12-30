import type { WorkOrderDetail } from '@asm/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { TestProviders } from '../test-utils';
import { StatusActions } from './StatusActions';

const order = (over: Partial<WorkOrderDetail> = {}): WorkOrderDetail => ({
  id: 'wo-1',
  number: 'MAIN-1001',
  status: 'ESTIMATE',
  locationId: 'loc-1',
  customer: { id: 'c1', name: 'Ada' },
  vehicle: { id: 'v1', label: 'Accord' },
  advisor: { id: 'a1', name: 'Al' },
  promisedAt: null,
  totalCents: 0,
  needsReapproval: false,
  updatedAt: '2026-12-30T10:00:00.000Z',
  version: 7,
  mileageIn: 1,
  complaint: 'x',
  completedAt: null,
  approvedTotalCents: null,
  totals: { laborCents: 0, partsCents: 0, taxableCents: 0, taxCents: 0, totalCents: 0 },
  jobs: [],
  invoices: [],
  ...over,
});

const run = vi.fn((fn: (version: number) => Promise<WorkOrderDetail>) => fn(7).then(() => true));
const setup = (o: WorkOrderDetail) =>
  render(
    <TestProviders>
      <StatusActions order={o} run={run} />
    </TestProviders>,
  );
const button = (name: string) => screen.queryByRole('button', { name });

afterEach(() => vi.restoreAllMocks());

describe('StatusActions', () => {
  test('ESTIMATE shows Approve and Cancel, not Start or Complete', () => {
    setup(order());
    expect(button('Approve')).not.toBeNull();
    expect(button('Cancel')).not.toBeNull();
    expect(button('Start work')).toBeNull();
    expect(button('Complete')).toBeNull();
    expect(screen.getByRole('link', { name: 'Print estimate' }).getAttribute('href')).toBe(
      '/api/work-orders/wo-1/estimate.pdf',
    );
  });

  test('IN_PROGRESS shows Complete', () => {
    setup(order({ status: 'IN_PROGRESS' }));
    expect(button('Complete')).not.toBeNull();
    expect(button('Approve')).toBeNull();
  });

  test('CANCELLED shows no buttons and no Print estimate', () => {
    setup(order({ status: 'CANCELLED' }));
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByText('Print estimate')).toBeNull();
  });

  test('Cancel asks for confirmation before transitioning', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify(order()), { status: 200 }));
    setup(order());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm cancel' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const init = fetchMock.mock.calls[0]![1]!;
    expect(String(fetchMock.mock.calls[0]![0])).toBe('/api/work-orders/wo-1/transitions');
    expect(JSON.parse(init.body as string)).toEqual({ version: 7, to: 'CANCELLED' });
  });

  test('re-approval banner shows the difference and approves with the current version', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify(order()), { status: 200 }));
    setup(
      order({
        status: 'APPROVED',
        needsReapproval: true,
        approvedTotalCents: 20000,
        totals: { laborCents: 0, partsCents: 0, taxableCents: 0, taxCents: 0, totalCents: 20563 },
      }),
    );
    expect(screen.getByText(/\$5\.63 above/)).toBeTruthy();
    expect(screen.getByText(/\(\$200\.00\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Customer approved changes' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(String(fetchMock.mock.calls[0]![0])).toBe('/api/work-orders/wo-1/approve-changes');
    expect(JSON.parse(fetchMock.mock.calls[0]![1]!.body as string)).toEqual({ version: 7 });
  });
});
