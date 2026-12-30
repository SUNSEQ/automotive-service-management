import type { Invoice, WorkOrderDetail } from '@asm/shared';
import { Notifications } from '@mantine/notifications';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { TestProviders } from '../../test-utils';
import { WorkOrderPage } from '../WorkOrderPage';

let role = 'ADVISOR';
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1', role } }),
}));

const invoice = (over: Partial<Invoice> = {}): Invoice => ({
  id: 'inv-1',
  number: 'MAIN-INV-1001',
  issuedAt: '2026-12-30T10:00:00.000Z',
  issuedBy: { id: 'u1', name: 'Al Advisor' },
  laborCents: 14250,
  partsCents: 5000,
  taxCents: 498,
  totalCents: 19748,
  paidCents: 0,
  balanceCents: 19748,
  status: 'UNPAID',
  voidedAt: null,
  voidedBy: null,
  voidReason: null,
  snapshot: {
    location: { name: 'Main', address: '1 St', phone: '555', taxRateBps: 825 },
    customer: { name: 'Ada', address: null },
    vehicle: { label: 'Accord', vin: null },
    workOrderNumber: 'MAIN-1001',
    mileageIn: 1,
    complaint: 'x',
    jobs: [],
  },
  payments: [],
  ...over,
});

const partly = invoice({
  paidCents: 5000,
  balanceCents: 14748,
  status: 'PARTLY_PAID',
  payments: [
    {
      id: 'pay-1',
      method: 'CASH',
      amountCents: 5000,
      reference: 'R1',
      receivedOn: '2026-12-30',
      recordedBy: { id: 'u1', name: 'Al Advisor' },
      createdAt: '2026-12-30T10:00:00.000Z',
    },
  ],
});

const detail = (over: Partial<WorkOrderDetail> = {}): WorkOrderDetail => ({
  id: 'wo-1',
  number: 'MAIN-1001',
  status: 'INVOICED',
  locationId: 'loc-1',
  customer: { id: 'c1', name: 'Ada Lovelace' },
  vehicle: { id: 'v1', label: '2003 Honda Accord' },
  advisor: { id: 'a1', name: 'Al Advisor' },
  promisedAt: null,
  totalCents: 19748,
  needsReapproval: false,
  updatedAt: '2026-12-30T10:00:00.000Z',
  version: 9,
  mileageIn: 120000,
  complaint: 'Noise',
  completedAt: null,
  approvedTotalCents: null,
  totals: { laborCents: 1, partsCents: 1, taxableCents: 0, taxCents: 1, totalCents: 3 },
  jobs: [],
  invoices: [],
  ...over,
});

type Call = { url: string; method: string; body?: string };
let calls: Call[];

function mockFetch(current: WorkOrderDetail) {
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body as string | undefined });
    return Promise.resolve(new Response(JSON.stringify(current), { status: 200 }));
  });
}

async function setup(current: WorkOrderDetail) {
  mockFetch(current);
  render(
    <TestProviders>
      <Notifications />
      <MemoryRouter
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        initialEntries={['/work-orders/wo-1']}
      >
        <Routes>
          <Route path="/work-orders/:id" element={<WorkOrderPage />} />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
  await screen.findByText('MAIN-1001');
}

const posts = () => calls.filter((c) => c.method !== 'GET');

// West of UTC, 23:30 local is already tomorrow in UTC, so a toISOString() date would be wrong.
const originalTZ = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'America/Los_Angeles';
});
afterAll(() => {
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

beforeEach(() => {
  role = 'ADVISOR';
  calls = [];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('InvoicePanel', () => {
  test('partly paid invoice defaults the amount to the balance and posts local today', async () => {
    await setup(detail({ invoices: [partly] }));
    expect(await screen.findByText('Balance due: $147.48')).toBeTruthy();
    expect(screen.getByText('Partly paid')).toBeTruthy();
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('147.48');
    expect((screen.getByLabelText('Method') as HTMLSelectElement).value).toBe('CARD');
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]!.url).toBe('/api/work-orders/wo-1/invoices/inv-1/payments');
    expect(JSON.parse(posts()[0]!.body!)).toEqual({
      method: 'CARD',
      amountCents: 14748,
      receivedOn: today,
      version: 9,
    });
  });

  test('receivedOn defaults to the local date near midnight, and max is the local date', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 30, 23, 30, 0));
    // Fails loudly if the TZ pin stops working (west of UTC has a positive offset).
    expect(new Date(2026, 11, 30, 23, 30).getTimezoneOffset()).toBeGreaterThan(0);
    await setup(detail({ invoices: [invoice()] }));
    const input = (await screen.findByLabelText('Received on')) as HTMLInputElement;
    expect(input.value).toBe('2026-12-30');
    expect(input.max).toBe('2026-12-30');
  });

  test('shows panel details with the invoice money fields and a print link', async () => {
    await setup(detail({ invoices: [partly] }));
    expect(await screen.findByText('Total: $197.48')).toBeTruthy();
    expect(screen.getByText('Labor: $142.50')).toBeTruthy();
    expect(screen.getByText('R1')).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Cash' })).toBeTruthy();
    expect(screen.queryByRole('cell', { name: 'CASH' })).toBeNull();
    const link = screen.getByRole('link', { name: 'Print invoice' });
    expect(link.getAttribute('href')).toBe('/api/work-orders/wo-1/invoices/inv-1/invoice.pdf');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener');
  });

  test('an advisor sees no delete or void controls', async () => {
    await setup(detail({ invoices: [partly] }));
    await screen.findByText('Balance due: $147.48');
    expect(screen.queryByRole('button', { name: /Delete payment/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Void invoice' })).toBeNull();
  });

  test('a manager cannot void while payments exist, and deletes a payment with a reason', async () => {
    role = 'MANAGER';
    await setup(detail({ invoices: [partly] }));
    const voidBtn = (await screen.findByRole('button', {
      name: 'Void invoice',
    })) as HTMLButtonElement;
    expect(voidBtn.disabled).toBe(true);
    expect(screen.getByText('Delete payments before voiding')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete payment $50.00 on 2026-12-30' }));
    expect(posts()).toHaveLength(0);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm delete' }));
    expect(await screen.findByText('Reason is required')).toBeTruthy();
    expect(posts()).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: '  Entered twice ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]!.method).toBe('POST');
    expect(posts()[0]!.url).toBe('/api/work-orders/wo-1/invoices/inv-1/payments/pay-1/delete');
    expect(JSON.parse(posts()[0]!.body!)).toEqual({ version: 9, reason: 'Entered twice' });
  });

  test('each delete button names its payment', async () => {
    role = 'MANAGER';
    const two = invoice({
      paidCents: 7000,
      balanceCents: 12748,
      status: 'PARTLY_PAID',
      payments: [
        partly.payments[0]!,
        { ...partly.payments[0]!, id: 'pay-2', amountCents: 2000, receivedOn: '2026-12-29' },
      ],
    });
    await setup(detail({ invoices: [two] }));
    expect(
      await screen.findByRole('button', { name: 'Delete payment $50.00 on 2026-12-30' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Delete payment $20.00 on 2026-12-29' }),
    ).toBeTruthy();
  });

  test('cancelling the delete-payment modal clears its reason and error', async () => {
    role = 'MANAGER';
    await setup(detail({ invoices: [partly] }));
    const open = async () =>
      fireEvent.click(
        await screen.findByRole('button', { name: 'Delete payment $50.00 on 2026-12-30' }),
      );
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm delete' }));
    expect(await screen.findByText('Reason is required')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'typo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Keep payment' }));
    await waitFor(() => expect(screen.queryByLabelText('Reason')).toBeNull());
    await open();
    expect(((await screen.findByLabelText('Reason')) as HTMLTextAreaElement).value).toBe('');
    expect(screen.queryByText('Reason is required')).toBeNull();
    expect(posts()).toHaveLength(0);
  });

  test('cancelling the void modal clears its reason and error', async () => {
    role = 'MANAGER';
    await setup(detail({ invoices: [invoice()] }));
    fireEvent.click(await screen.findByRole('button', { name: 'Void invoice' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm void' }));
    expect(await screen.findByText('Reason is required')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'typo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Keep invoice' }));
    await waitFor(() => expect(screen.queryByLabelText('Reason')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Void invoice' }));
    expect(((await screen.findByLabelText('Reason')) as HTMLTextAreaElement).value).toBe('');
    expect(screen.queryByText('Reason is required')).toBeNull();
    expect(posts()).toHaveLength(0);
  });

  test('a manager voids an unpaid invoice with a reason', async () => {
    role = 'MANAGER';
    await setup(detail({ invoices: [invoice()] }));
    fireEvent.click(await screen.findByRole('button', { name: 'Void invoice' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm void' }));
    expect(await screen.findByText('Reason is required')).toBeTruthy();
    expect(posts()).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Wrong customer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm void' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]!.url).toBe('/api/work-orders/wo-1/invoices/inv-1/void');
    expect(JSON.parse(posts()[0]!.body!)).toEqual({ version: 9, reason: 'Wrong customer' });
  });

  test('a COMPLETED order shows Issue invoice and Reopen, and issuing posts the version', async () => {
    await setup(detail({ status: 'COMPLETED' }));
    expect(screen.getByRole('button', { name: 'Reopen' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Issue invoice' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]!.url).toBe('/api/work-orders/wo-1/invoices');
    expect(JSON.parse(posts()[0]!.body!)).toEqual({ version: 9 });
  });

  test('Reopen posts a transition to IN_PROGRESS', async () => {
    await setup(detail({ status: 'COMPLETED' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]!.url).toBe('/api/work-orders/wo-1/transitions');
    expect(JSON.parse(posts()[0]!.body!)).toEqual({ version: 9, to: 'IN_PROGRESS' });
  });

  test('a void invoice appears in the history with its reason, beside Issue and Reopen', async () => {
    const v = invoice({
      status: 'VOID',
      balanceCents: 0,
      voidedAt: '2026-12-30T11:00:00.000Z',
      voidedBy: { id: 'm1', name: 'Mo Manager' },
      voidReason: 'Wrong customer',
    });
    await setup(detail({ status: 'COMPLETED', invoices: [v] }));
    expect(await screen.findByText('Wrong customer')).toBeTruthy();
    expect(screen.getByText('Mo Manager')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Issue invoice' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reopen' })).toBeTruthy();
    expect(screen.queryByText(/Balance due/)).toBeNull();
  });

  test('a technician sees no invoice panel, payment form or Issue invoice', async () => {
    role = 'TECHNICIAN';
    await setup(detail({ status: 'COMPLETED', invoices: [partly] }));
    expect(screen.queryByText(/Balance due/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Record payment' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Print invoice' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Issue invoice' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reopen' })).toBeNull();
  });
});
