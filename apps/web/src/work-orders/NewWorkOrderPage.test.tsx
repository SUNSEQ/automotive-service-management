import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { TestProviders } from '../test-utils';
import { NewWorkOrderPage } from './NewWorkOrderPage';

const locationB = '8b0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10';
const loc = { id: '5b0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10', listeners: new Set<() => void>() };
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

const ann = '6a0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10';
const me = '7a0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10';
let role = 'ADVISOR';
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    user: { id: me, name: 'Me', role, mustChangePassword: false },
  }),
}));

const customerId = '3f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10';
const vehicleId = '4f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10';
const locationId = '5b0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10';

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

type Call = { url: string; method: string; body?: string };

function mockFetch(post: () => Response) {
  const calls: Call[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body as string | undefined });
    if (method === 'POST') return Promise.resolve(post());
    if (url.startsWith('/api/advisors')) {
      const atB = url.includes(locationB);
      return Promise.resolve(
        new Response(
          JSON.stringify(
            atB
              ? [{ id: me, name: 'Me' }]
              : [
                  { id: ann, name: 'Ann Adams' },
                  { id: me, name: 'Me' },
                ],
          ),
          { status: 200 },
        ),
      );
    }
    return Promise.resolve(
      new Response(
        JSON.stringify({
          id: customerId,
          firstName: 'Ada',
          lastName: 'Lovelace',
          vehicles: [
            { id: vehicleId, year: 2003, make: 'Honda', model: 'Accord', licensePlate: 'ABC123' },
          ],
        }),
        { status: 200 },
      ),
    );
  });
  return calls;
}

function setup() {
  render(
    <TestProviders>
      <MemoryRouter
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        initialEntries={[`/work-orders/new?customerId=${customerId}&vehicleId=${vehicleId}`]}
      >
        <Routes>
          <Route path="/work-orders/new" element={<NewWorkOrderPage />} />
          <Route path="/work-orders/:id" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
}

const fill = (mileage: string, complaint: string) => {
  fireEvent.change(screen.getByLabelText(/^Mileage in/), { target: { value: mileage } });
  fireEvent.change(screen.getByLabelText(/^Complaint/), { target: { value: complaint } });
};
const submit = () => fireEvent.click(screen.getByRole('button', { name: /create work order/i }));

afterEach(() => {
  vi.restoreAllMocks();
  loc.id = locationId;
  role = 'ADVISOR';
});

describe('NewWorkOrderPage', () => {
  test('vehicle option shows the license plate', async () => {
    mockFetch(() => new Response('{}', { status: 201 }));
    setup();
    expect(await screen.findByDisplayValue('2003 Honda Accord \u00b7 ABC123')).toBeTruthy();
  });

  test('whitespace-only complaint shows a field error and does not POST', async () => {
    const calls = mockFetch(() => new Response('{}', { status: 201 }));
    setup();
    fill('85000', '   ');
    submit();
    expect(await screen.findByText(/at least 1 character/i)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  test('valid submit POSTs location, numeric mileage and trimmed complaint, then navigates', async () => {
    const calls = mockFetch(
      () => new Response(JSON.stringify({ id: 'new-id', version: 1 }), { status: 201 }),
    );
    setup();
    fill('85000', '  Brakes squeal  ');
    submit();
    await waitFor(() =>
      expect(screen.getByTestId('where')).toHaveTextContent('/work-orders/new-id'),
    );
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe('/api/work-orders');
    expect(JSON.parse(post.body!)).toEqual({
      locationId,
      customerId,
      vehicleId,
      mileageIn: 85000,
      complaint: 'Brakes squeal',
    });
  });

  test('400 fieldErrors.vehicleId shows on the vehicle field', async () => {
    mockFetch(
      () =>
        new Response(
          JSON.stringify({
            code: 'VALIDATION_FAILED',
            message: 'Invalid',
            fieldErrors: { vehicleId: ['Vehicle does not belong to customer'] },
          }),
          { status: 400 },
        ),
    );
    setup();
    fill('85000', 'Noise');
    submit();
    expect(await screen.findByText('Vehicle does not belong to customer')).toBeInTheDocument();
  });

  test('manager sees an Advisor select defaulting to self; choosing another sends advisorId', async () => {
    role = 'MANAGER';
    const calls = mockFetch(
      () => new Response(JSON.stringify({ id: 'new-id', version: 1 }), { status: 201 }),
    );
    setup();
    const select = await screen.findByRole('textbox', { name: 'Advisor' });
    await waitFor(() => expect(select).toHaveValue('Me'));
    expect(calls.some((c) => c.url === `/api/advisors?locationId=${locationId}`)).toBe(true);
    fireEvent.click(select);
    fireEvent.click(await screen.findByRole('option', { name: 'Ann Adams' }));
    fill('85000', 'Noise');
    submit();
    await waitFor(() =>
      expect(screen.getByTestId('where')).toHaveTextContent('/work-orders/new-id'),
    );
    const post = calls.find((c) => c.method === 'POST')!;
    expect(JSON.parse(post.body!).advisorId).toBe(ann);
  });

  test('advisor has no Advisor select, no advisors request and no advisorId', async () => {
    const calls = mockFetch(
      () => new Response(JSON.stringify({ id: 'new-id', version: 1 }), { status: 201 }),
    );
    setup();
    await screen.findByDisplayValue('2003 Honda Accord \u00b7 ABC123');
    expect(screen.queryByLabelText('Advisor')).toBeNull();
    fill('85000', 'Noise');
    submit();
    await waitFor(() =>
      expect(screen.getByTestId('where')).toHaveTextContent('/work-orders/new-id'),
    );
    expect(calls.some((c) => c.url.includes('/advisors'))).toBe(false);
    expect(JSON.parse(calls.find((c) => c.method === 'POST')!.body!)).not.toHaveProperty(
      'advisorId',
    );
  });

  test('Promised time is sent as a Z ISO string when filled and omitted when empty', async () => {
    const calls = mockFetch(
      () => new Response(JSON.stringify({ id: 'new-id', version: 1 }), { status: 201 }),
    );
    setup();
    fill('85000', 'Noise');
    fireEvent.change(screen.getByLabelText('Promised'), { target: { value: '2027-01-05T14:30' } });
    submit();
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const body = JSON.parse(calls.find((c) => c.method === 'POST')!.body!);
    expect(body.promisedAt).toBe(new Date('2027-01-05T14:30').toISOString());
    expect(body.promisedAt).toMatch(/Z$/);
  });

  test('empty Promised time omits promisedAt', async () => {
    const calls = mockFetch(
      () => new Response(JSON.stringify({ id: 'new-id', version: 1 }), { status: 201 }),
    );
    setup();
    fill('85000', 'Noise');
    submit();
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(calls.find((c) => c.method === 'POST')!.body!)).not.toHaveProperty(
      'promisedAt',
    );
  });

  test('switching location never submits the previous location advisor', async () => {
    role = 'MANAGER';
    const calls = mockFetch(
      () => new Response(JSON.stringify({ id: 'new-id', version: 1 }), { status: 201 }),
    );
    setup();
    const select = await screen.findByRole('textbox', { name: 'Advisor' });
    await waitFor(() => expect(select).toHaveValue('Me'));
    fireEvent.click(select);
    fireEvent.click(await screen.findByRole('option', { name: 'Ann Adams' }));
    await waitFor(() => expect(select).toHaveValue('Ann Adams'));
    act(() => switchLocation(locationB));
    await waitFor(() =>
      expect(calls.some((c) => c.url === `/api/advisors?locationId=${locationB}`)).toBe(true),
    );
    await waitFor(() => expect(select).toHaveValue('Me'));
    fill('85000', 'Noise');
    submit();
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const body = JSON.parse(calls.find((c) => c.method === 'POST')!.body!);
    expect(body.locationId).toBe(locationB);
    expect(body.advisorId).toBe(me);
  });
});
