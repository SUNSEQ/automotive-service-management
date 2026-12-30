import { describe, expect, test } from 'vitest';
import {
  LaborLineCreateInput,
  PartLineCreateInput,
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
