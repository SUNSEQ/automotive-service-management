import { describe, expect, test } from 'vitest';
import {
  LaborLineCreateInput,
  PartLineCreateInput,
  PartLineUpdateInput,
  TransitionInput,
  WorkOrderCreateInput,
} from './work-orders';

const id = '3f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10';

describe('work orders', () => {
  test('LaborLineCreateInput validates hours', () => {
    const base = { version: 1, description: 'Brake job' };
    expect(LaborLineCreateInput.safeParse({ ...base, hours: 1.255 }).success).toBe(false);
    expect(LaborLineCreateInput.safeParse({ ...base, hours: 0 }).success).toBe(false);
    expect(LaborLineCreateInput.safeParse({ ...base, hours: 1000 }).success).toBe(false);
    expect(LaborLineCreateInput.safeParse({ ...base, hours: 0.25 }).success).toBe(true);
  });

  test('hours accept float-prone values and boundaries, reject sub-resolution', () => {
    const base = { version: 1, description: 'Brake job' };
    for (const hours of [0.29, 1.15, 4.35, 0.01, 999.99]) {
      expect(LaborLineCreateInput.safeParse({ ...base, hours }).success).toBe(true);
    }
    for (const hours of [1e-9, 1000, 999.995]) {
      expect(LaborLineCreateInput.safeParse({ ...base, hours }).success).toBe(false);
    }
  });

  test('quantity accepts float-prone values and boundaries, rejects sub-resolution', () => {
    const base = { version: 1, description: 'Oil', unitCostCents: 500, unitPriceCents: 1299 };
    for (const quantity of [0.007, 1.005, 0.001, 99999.999]) {
      expect(PartLineCreateInput.safeParse({ ...base, quantity }).success).toBe(true);
    }
    expect(PartLineCreateInput.safeParse({ ...base, quantity: 1e-10 }).success).toBe(false);
  });

  test('blank part number is normalized to undefined', () => {
    const base = { description: 'Oil', quantity: 1, unitCostCents: 500, unitPriceCents: 1299 };
    const created = PartLineCreateInput.parse({ ...base, version: 1, partNumber: '   ' });
    expect(created.partNumber).toBeUndefined();
    const updated = PartLineUpdateInput.parse({ version: 1, partNumber: '' });
    expect(updated.partNumber).toBeUndefined();
    expect(PartLineCreateInput.parse({ ...base, version: 1, partNumber: ' A1 ' }).partNumber).toBe(
      'A1',
    );
  });

  test('PartLineUpdateInput: null clears the part number, blank means no change', () => {
    expect(PartLineUpdateInput.parse({ version: 1, partNumber: null }).partNumber).toBeNull();
    expect(PartLineUpdateInput.parse({ version: 1, partNumber: '' }).partNumber).toBeUndefined();
    expect(PartLineUpdateInput.parse({ version: 1 }).partNumber).toBeUndefined();
    expect(
      PartLineCreateInput.safeParse({
        version: 1,
        description: 'Oil',
        quantity: 1,
        unitCostCents: 1,
        unitPriceCents: 1,
        partNumber: null,
      }).success,
    ).toBe(false);
  });

  test('PartLineCreateInput validates quantity', () => {
    const base = { version: 1, description: 'Oil', unitCostCents: 500, unitPriceCents: 1299 };
    expect(PartLineCreateInput.safeParse({ ...base, quantity: 0.0005 }).success).toBe(false);
    expect(PartLineCreateInput.safeParse({ ...base, quantity: 0.333 }).success).toBe(true);
  });

  test('WorkOrderCreateInput trims complaint and rejects blank', () => {
    const base = { locationId: id, customerId: id, vehicleId: id, mileageIn: 1000 };
    const ok = WorkOrderCreateInput.parse({ ...base, complaint: '  Noise  ' });
    expect(ok.complaint).toBe('Noise');
    expect(WorkOrderCreateInput.safeParse({ ...base, complaint: '   ' }).success).toBe(false);
  });

  test('TransitionInput rejects unknown status', () => {
    expect(TransitionInput.safeParse({ version: 1, to: 'DONE' }).success).toBe(false);
    expect(TransitionInput.safeParse({ version: 1, to: 'APPROVED' }).success).toBe(true);
  });
});
