import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { ApiRequestError } from '../api/client';
import { TestProviders } from '../test-utils';
import { VehicleForm } from './VehicleForm';

const customerId = '3f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10';

function setup(onSubmit = vi.fn()) {
  render(
    <TestProviders>
      <VehicleForm customerId={customerId} onSubmit={onSubmit} />
    </TestProviders>,
  );
  return onSubmit;
}

function fill(vin: string) {
  fireEvent.change(screen.getByLabelText(/^VIN/), { target: { value: vin } });
  fireEvent.change(screen.getByLabelText(/^Year/), { target: { value: '2003' } });
  fireEvent.change(screen.getByLabelText(/^Make/), { target: { value: 'Honda' } });
  fireEvent.change(screen.getByLabelText(/^Model/), { target: { value: 'Accord' } });
}

const save = () => fireEvent.click(screen.getByRole('button', { name: /save vehicle/i }));

describe('VehicleForm', () => {
  test('16-character VIN shows a field error and does not submit', async () => {
    const onSubmit = setup();
    fill('1HGCM82633A00435');
    save();
    expect(await screen.findByText(/VIN must be 17 characters/i)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  test('blank VIN submits with vin null', async () => {
    const onSubmit = setup();
    fill('');
    save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ vin: null, year: 2003, customerId });
  });

  test('lowercase VIN is submitted uppercased', async () => {
    const onSubmit = setup();
    fill('1hgcm82633a004352');
    save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].vin).toBe('1HGCM82633A004352');
  });

  test('blank optional fields are omitted', async () => {
    const onSubmit = setup();
    fill('');
    save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    const v = onSubmit.mock.calls[0][0];
    expect(v.trim).toBeUndefined();
    expect(v.licensePlate).toBeUndefined();
    expect(v.lastMileage).toBeUndefined();
  });

  test('409 VIN_TAKEN shows as a field error on VIN', async () => {
    const onSubmit = vi
      .fn()
      .mockRejectedValue(
        new ApiRequestError(409, { code: 'VIN_TAKEN', message: 'VIN already exists' }),
      );
    setup(onSubmit);
    fill('1HGCM82633A004352');
    save();
    expect(await screen.findByText('VIN already exists')).toBeInTheDocument();
    expect(screen.getByLabelText(/^VIN/)).toHaveAttribute('aria-invalid', 'true');
  });
});
