import { describe, expect, test } from 'vitest';
import { normalizeVin, VehicleInput } from './vehicles';

const validVehicle = {
  customerId: '3f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10',
  vin: '1HGCM82633A004352',
  year: 2003,
  make: 'Honda',
  model: 'Accord',
};

describe('vehicles', () => {
  test('normalizeVin uppercases and trims', () =>
    expect(normalizeVin('  1hgcm82633a004352 ')).toBe('1HGCM82633A004352'));

  test('normalizeVin maps blank to null', () => {
    expect(normalizeVin('')).toBeNull();
    expect(normalizeVin('   ')).toBeNull();
    expect(normalizeVin(undefined)).toBeNull();
  });

  test('VehicleInput rejects VIN with I/O/Q or wrong length', () => {
    expect(VehicleInput.safeParse({ ...validVehicle, vin: '1HGCM82633A00435' }).success).toBe(
      false,
    );
    expect(VehicleInput.safeParse({ ...validVehicle, vin: '1HGCM82633A00435O' }).success).toBe(
      false,
    );
  });

  test('VehicleInput accepts missing VIN', () =>
    expect(VehicleInput.parse({ ...validVehicle, vin: '' }).vin).toBeNull());

  test('VehicleInput normalizes a valid lowercase VIN', () =>
    expect(VehicleInput.parse({ ...validVehicle, vin: '1hgcm82633a004352' }).vin).toBe(
      '1HGCM82633A004352',
    ));
});
