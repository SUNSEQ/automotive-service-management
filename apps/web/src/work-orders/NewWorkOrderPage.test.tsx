import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { TestProviders } from '../test-utils';
import { NewWorkOrderPage } from './NewWorkOrderPage';

vi.mock('../auth/LocationContext', () => ({
  useCurrentLocation: () => ({
    locationId: '5b0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10',
    setLocationId: () => undefined,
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

afterEach(() => vi.restoreAllMocks());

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
});
