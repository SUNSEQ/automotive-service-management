import type { WorkOrderDetail } from '@asm/shared';
import { notifications, Notifications } from '@mantine/notifications';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { TestProviders } from '../test-utils';
import { WorkOrderPage } from './WorkOrderPage';

let role = 'ADVISOR';
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1', role } }),
}));

const detail = (over: Partial<WorkOrderDetail> = {}, totalCents = 0): WorkOrderDetail => ({
  id: 'wo-1',
  number: 'MAIN-1001',
  status: 'ESTIMATE',
  locationId: 'loc-1',
  customer: { id: 'c1', name: 'Ada Lovelace' },
  vehicle: { id: 'v1', label: '2003 Honda Accord' },
  advisor: { id: 'a1', name: 'Al Advisor' },
  promisedAt: null,
  totalCents,
  needsReapproval: false,
  updatedAt: '2026-12-30T10:00:00.000Z',
  version: 3,
  mileageIn: 120000,
  complaint: 'Noise',
  completedAt: null,
  approvedTotalCents: null,
  totals: { laborCents: 14250, partsCents: 0, taxableCents: 0, taxCents: 0, totalCents },
  invoices: [],
  jobs: [
    {
      id: 'job-1',
      title: 'Brakes',
      technician: null,
      cause: null,
      correction: null,
      sortOrder: 0,
      laborLines: [],
      partLines: [
        {
          id: 'p1',
          partNumber: 'BP-1',
          description: 'Pads',
          quantity: 1,
          unitCostCents: 3000,
          unitPriceCents: 5000,
          taxable: true,
          amountCents: 5000,
        },
      ],
    },
  ],
  ...over,
});

type Call = { url: string; method: string; body?: string };
let calls: Call[];

function mockFetch(onPost: () => Response) {
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body as string | undefined });
    if (method !== 'GET') return Promise.resolve(onPost());
    if (url.startsWith('/api/technicians')) {
      return Promise.resolve(new Response('[]', { status: 200 }));
    }
    return Promise.resolve(new Response(JSON.stringify(detail()), { status: 200 }));
  });
}

function setup() {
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
}

const addLabor = async (hours: string, rate: string) => {
  fireEvent.click(await screen.findByRole('button', { name: 'Add labor' }));
  fireEvent.change(screen.getByLabelText('Labor description'), { target: { value: 'Brake job' } });
  fireEvent.change(screen.getByLabelText('Hours'), { target: { value: hours } });
  fireEvent.change(screen.getByLabelText('Rate'), { target: { value: rate } });
  fireEvent.click(screen.getByRole('button', { name: 'Save labor line' }));
};

beforeEach(() => {
  role = 'ADVISOR';
  calls = [];
});
afterEach(() => vi.restoreAllMocks());

describe('WorkOrderPage', () => {
  test('adding a labor line sends cents and shows the server totals', async () => {
    mockFetch(() => new Response(JSON.stringify(detail({}, 14250)), { status: 200 }));
    setup();
    await addLabor('1.5', '95.00');
    await waitFor(() => expect(screen.getByTestId('total-total').textContent).toBe('$142.50'));
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe('/api/work-orders/wo-1/jobs/job-1/labor-lines');
    expect(JSON.parse(post.body!)).toEqual({
      description: 'Brake job',
      hours: 1.5,
      rateCents: 9500,
      version: 3,
    });
  }, 15_000);

  test('an untouched taxable box is omitted so the location default applies; a touched one is sent', async () => {
    mockFetch(() => new Response(JSON.stringify(detail()), { status: 200 }));
    setup();
    await addLabor('1', '10');
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(calls.find((c) => c.method === 'POST')!.body!)).not.toHaveProperty('taxable');

    calls = [];
    fireEvent.click(await screen.findByRole('button', { name: 'Add labor' }));
    fireEvent.change(screen.getByLabelText('Labor description'), { target: { value: 'Again' } });
    fireEvent.change(screen.getByLabelText('Hours'), { target: { value: '1' } });
    fireEvent.click(screen.getByLabelText('Labor taxable'));
    fireEvent.click(screen.getByRole('button', { name: 'Save labor line' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(calls.find((c) => c.method === 'POST')!.body!).taxable).toBe(true);
  });

  test('clearing the part number on an existing line sends null', async () => {
    mockFetch(() => new Response(JSON.stringify(detail()), { status: 200 }));
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Pads' }));
    fireEvent.change(screen.getByLabelText('Part number'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save part line' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(JSON.parse(calls.find((c) => c.method === 'PATCH')!.body!).partNumber).toBeNull();
  });

  test('a mutation that fails unexpectedly does not stop later mutations', async () => {
    mockFetch(() => new Response('null', { status: 500 }));
    vi.spyOn(notifications, 'show').mockImplementationOnce(() => {
      throw new Error('boom');
    });
    setup();
    await addLabor('1', '10');
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1));
    // The form stays open after a failure; saving again must still reach the server.
    fireEvent.click(screen.getByRole('button', { name: 'Save labor line' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2));
  });

  test('advisor sees the customer as a link, technician as plain text', async () => {
    mockFetch(() => new Response('{}', { status: 200 }));
    setup();
    expect(await screen.findByRole('link', { name: 'Ada Lovelace' })).toHaveAttribute(
      'href',
      '/customers/c1',
    );
    cleanup();
    role = 'TECHNICIAN';
    setup();
    expect(await screen.findByText(/Customer: Ada Lovelace/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Ada Lovelace' })).toBeNull();
  });

  test.each([
    ['0.29', 29],
    ['19.99', 1999],
  ])('rate %s is sent as %i cents', async (rate, cents) => {
    mockFetch(() => new Response(JSON.stringify(detail()), { status: 200 }));
    setup();
    await addLabor('1', rate);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(calls.find((c) => c.method === 'POST')!.body!).rateCents).toBe(cents);
  });

  test('STALE_VERSION shows the reload modal and Reload refetches', async () => {
    mockFetch(
      () =>
        new Response(JSON.stringify({ code: 'STALE_VERSION', message: 'stale' }), { status: 409 }),
    );
    setup();
    await addLabor('1', '10');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('This work order was changed by someone else.')).toBeTruthy();
    const before = calls.filter(
      (c) => c.method === 'GET' && c.url.endsWith('/work-orders/wo-1'),
    ).length;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reload' }));
    await waitFor(() =>
      expect(
        calls.filter((c) => c.method === 'GET' && c.url.endsWith('/work-orders/wo-1')).length,
      ).toBe(before + 1),
    );
  });

  test('other 409s show the server message in a notification', async () => {
    mockFetch(
      () =>
        new Response(JSON.stringify({ code: 'WORK_ORDER_LOCKED', message: 'Order is locked' }), {
          status: 409,
        }),
    );
    setup();
    await addLabor('1', '10');
    expect(await screen.findByText('Order is locked')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('locked orders hide edit controls', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(detail({ status: 'COMPLETED' })), { status: 200 }),
    );
    setup();
    await screen.findByText('MAIN-1001');
    expect(screen.queryByRole('button', { name: 'Add job' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add labor' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
  });

  test('technicians get a read-only page with no cost column', async () => {
    role = 'TECHNICIAN';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify(
          detail({
            jobs: [
              {
                ...detail().jobs[0]!,
                partLines: [{ ...detail().jobs[0]!.partLines[0]!, unitCostCents: undefined }],
              },
            ],
          }),
        ),
        { status: 200 },
      ),
    );
    setup();
    await screen.findByText('Pads');
    expect(screen.queryByRole('button', { name: 'Add job' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Edit|Delete|Add)/ })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Cost' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByText('Print estimate')).toBeNull();
  });

  test('advisors see the cost column and Add job', async () => {
    mockFetch(() => new Response('{}', { status: 200 }));
    setup();
    expect(await screen.findByRole('columnheader', { name: 'Cost' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add job' })).toBeTruthy();
  });

  test('two quick mutations each send the latest version, with no stale modal', async () => {
    let serverVersion = 3;
    const sent: number[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'GET') {
        const body = url.startsWith('/api/technicians') ? [] : detail({ version: serverVersion });
        return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
      }
      const v = init?.body
        ? (JSON.parse(init.body as string).version as number)
        : Number(new URL(url, 'http://x').searchParams.get('version'));
      sent.push(v);
      if (v !== serverVersion) {
        return Promise.resolve(
          new Response(JSON.stringify({ code: 'STALE_VERSION', message: 'stale' }), {
            status: 409,
          }),
        );
      }
      serverVersion += 1;
      return new Promise((resolve) =>
        setTimeout(
          () =>
            resolve(
              new Response(JSON.stringify(detail({ version: serverVersion })), { status: 200 }),
            ),
          30,
        ),
      );
    });
    setup();
    const cause = await screen.findByLabelText('Cause');
    fireEvent.change(cause, { target: { value: 'Worn' } });
    fireEvent.blur(cause);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Pads' }));
    await waitFor(() => expect(sent).toEqual([3, 4]));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('Reload closes open editors and the dialog only after the refetch', async () => {
    mockFetch(
      () =>
        new Response(JSON.stringify({ code: 'STALE_VERSION', message: 'stale' }), { status: 409 }),
    );
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    expect(screen.getByRole('button', { name: 'Save details' })).toBeTruthy();
    await addLabor('1', '10');
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Save details' })).toBeNull();
    expect(screen.queryByLabelText('Labor description')).toBeNull();
  });

  test('deleting a job asks for confirmation first', async () => {
    mockFetch(() => new Response(JSON.stringify(detail()), { status: 200 }));
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete job Brakes' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm delete job' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
  });

  test('a 400 notification shows the first field error', async () => {
    mockFetch(
      () =>
        new Response(
          JSON.stringify({
            code: 'VALIDATION_FAILED',
            message: 'Request validation failed',
            fieldErrors: { hours: ['Hours can have at most 2 decimals'] },
          }),
          { status: 400 },
        ),
    );
    setup();
    await addLabor('1', '10');
    expect(await screen.findByText(/Hours can have at most 2 decimals/)).toBeTruthy();
  });
});
