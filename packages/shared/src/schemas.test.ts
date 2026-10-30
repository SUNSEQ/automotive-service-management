import { describe, expect, test } from 'vitest';
import {
  ChangePasswordInput,
  LocationInput,
  PageQuery,
  UserUpdateInput,
  VehicleInput,
} from './index';

const validLocation = {
  name: 'Downtown',
  code: 'DT',
  address: '1 Main St',
  phone: '555-0100',
  taxRateBps: 800,
  laborRateCents: 12000,
  laborTaxable: false,
  active: true,
};

const validVehicle = {
  customerId: '3f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10',
  year: 2003,
  make: 'Honda',
  model: 'Accord',
};

describe('PageQuery', () => {
  test('coerces string numbers', () =>
    expect(PageQuery.parse({ page: '2', pageSize: '50' })).toEqual({ page: 2, pageSize: 50 }));
  test('applies defaults', () => expect(PageQuery.parse({})).toEqual({ page: 1, pageSize: 25 }));
  test('rejects pageSize 101', () =>
    expect(PageQuery.safeParse({ pageSize: 101 }).success).toBe(false));
  test('rejects page 0', () => expect(PageQuery.safeParse({ page: 0 }).success).toBe(false));
});

describe('LocationInput', () => {
  test('accepts a valid location', () =>
    expect(LocationInput.safeParse(validLocation).success).toBe(true));
  test('rejects lowercase code', () =>
    expect(LocationInput.safeParse({ ...validLocation, code: 'dt' }).success).toBe(false));
  test('rejects taxRateBps 10001', () =>
    expect(LocationInput.safeParse({ ...validLocation, taxRateBps: 10001 }).success).toBe(false));
  test('accepts taxRateBps 0 and 10000', () => {
    expect(LocationInput.safeParse({ ...validLocation, taxRateBps: 0 }).success).toBe(true);
    expect(LocationInput.safeParse({ ...validLocation, taxRateBps: 10000 }).success).toBe(true);
  });
});

describe('VehicleInput year bounds', () => {
  const year = new Date().getFullYear();
  test('rejects 1899', () =>
    expect(VehicleInput.safeParse({ ...validVehicle, year: 1899 }).success).toBe(false));
  test('accepts currentYear + 1', () =>
    expect(VehicleInput.safeParse({ ...validVehicle, year: year + 1 }).success).toBe(true));
  test('rejects currentYear + 2', () =>
    expect(VehicleInput.safeParse({ ...validVehicle, year: year + 2 }).success).toBe(false));
});

describe('UserUpdateInput', () => {
  test('accepts empty object', () => expect(UserUpdateInput.safeParse({}).success).toBe(true));
  test('accepts { active: false }', () =>
    expect(UserUpdateInput.parse({ active: false })).toEqual({ active: false }));
});

describe('ChangePasswordInput', () => {
  test('rejects 11-char newPassword', () =>
    expect(
      ChangePasswordInput.safeParse({ currentPassword: 'old', newPassword: '12345678901' }).success,
    ).toBe(false));
  test('accepts 12-char newPassword', () =>
    expect(
      ChangePasswordInput.safeParse({ currentPassword: 'old', newPassword: '123456789012' })
        .success,
    ).toBe(true));
});
