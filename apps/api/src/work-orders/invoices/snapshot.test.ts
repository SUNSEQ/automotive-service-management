import { describe, expect, test } from 'vitest';
import type { WorkOrderDetail } from '@asm/shared';
import { buildInvoiceSnapshot } from './snapshot';

const detail = {
  number: 'DT-1001',
  mileageIn: 60000,
  complaint: 'Grinding noise',
  customer: { id: 'c', name: 'Jane Smith (Acme)' },
  vehicle: { id: 'v', label: '2003 Honda Accord \u00b7 ABC123' },
  jobs: [
    {
      id: 'j1',
      title: 'Brakes',
      technician: null,
      cause: null,
      correction: null,
      sortOrder: 0,
      laborLines: [
        {
          id: 'l1',
          description: 'Install',
          hours: 1.5,
          rateCents: 9500,
          taxable: false,
          amountCents: 14250,
        },
      ],
      partLines: [
        {
          id: 'p1',
          partNumber: 'BP-1',
          description: 'Pads',
          quantity: 2,
          unitPriceCents: 5000,
          unitCostCents: 900,
          taxable: true,
          amountCents: 10000,
        },
      ],
    },
  ],
} as unknown as WorkOrderDetail;

describe('buildInvoiceSnapshot', () => {
  const snap = buildInvoiceSnapshot(
    detail,
    { name: 'Downtown', address: '1 Main', phone: '555-0100', taxRateBps: 825 },
    { address: '9 Elm' },
    { vin: 'VIN123' },
  );

  test('copies header fields as given', () => {
    expect(snap.location).toEqual({
      name: 'Downtown',
      address: '1 Main',
      phone: '555-0100',
      taxRateBps: 825,
    });
    expect(snap.customer).toEqual({ name: 'Jane Smith (Acme)', address: '9 Elm' });
    expect(snap.vehicle).toEqual({ label: '2003 Honda Accord \u00b7 ABC123', vin: 'VIN123' });
    expect(snap.workOrderNumber).toBe('DT-1001');
    expect(snap.mileageIn).toBe(60000);
    expect(snap.complaint).toBe('Grinding noise');
  });

  test('part lines never carry unitCostCents; no line ids', () => {
    const part = snap.jobs[0].partLines[0];
    expect('unitCostCents' in part).toBe(false);
    expect(JSON.stringify(snap)).not.toContain('unitCostCents');
    expect('id' in part).toBe(false);
    expect('id' in snap.jobs[0].laborLines[0]).toBe(false);
    expect(part.amountCents).toBe(10000);
    expect(snap.jobs[0].title).toBe('Brakes');
  });
});
