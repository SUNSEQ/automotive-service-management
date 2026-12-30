import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { makeFixture, type Fx } from './work-order-fixture';
import { startTestApp } from './harness';

let t: Awaited<ReturnType<typeof startTestApp>>;

beforeAll(async () => {
  t = await startTestApp();
});
afterAll(async () => {
  await t?.stop();
});
beforeEach(async () => {
  await t.reset();
});

async function makeWorkOrder(f: Fx) {
  return t.prisma.workOrder.create({
    data: {
      number: 'DT-1001',
      locationId: f.A.id,
      customerId: f.customer.id,
      vehicleId: f.vehicle.id,
      advisorId: f.advisor.id,
      mileageIn: 60000,
      complaint: 'Grinding noise',
    },
  });
}

let seq = 0;
function invoiceData(f: Fx, workOrderId: string, over: Record<string, unknown> = {}) {
  seq += 1;
  return {
    workOrderId,
    locationId: f.A.id,
    number: `DT-INV-${1000 + seq}`,
    issuedById: f.advisor.id,
    laborCents: 0,
    partsCents: 0,
    taxableCents: 0,
    taxCents: 0,
    totalCents: 0,
    taxRateBps: 825,
    snapshot: {},
    ...over,
  };
}

describe('Invoice partial unique index', () => {
  test('two active invoices for one work order are rejected with P2002', async () => {
    const f = await makeFixture(t);
    const wo = await makeWorkOrder(f);
    await t.prisma.invoice.create({ data: invoiceData(f, wo.id) });
    await expect(t.prisma.invoice.create({ data: invoiceData(f, wo.id) })).rejects.toMatchObject({
      code: 'P2002',
    });
  });

  test('a new invoice is allowed once the earlier one is voided', async () => {
    const f = await makeFixture(t);
    const wo = await makeWorkOrder(f);
    await t.prisma.invoice.create({
      data: invoiceData(f, wo.id, {
        voidedAt: new Date(),
        voidedById: f.manager.id,
        voidReason: 'wrong line',
      }),
    });
    await expect(t.prisma.invoice.create({ data: invoiceData(f, wo.id) })).resolves.toMatchObject({
      paidCents: 0,
    });
  });

  test('a payment stores receivedOn as a date and restricts invoice deletion', async () => {
    const f = await makeFixture(t);
    const wo = await makeWorkOrder(f);
    const inv = await t.prisma.invoice.create({ data: invoiceData(f, wo.id) });
    const pay = await t.prisma.payment.create({
      data: {
        invoiceId: inv.id,
        method: 'CASH',
        amountCents: 500,
        receivedOn: new Date('2026-12-30T00:00:00.000Z'),
        recordedById: f.advisor.id,
      },
    });
    expect(pay.receivedOn.toISOString()).toBe('2026-12-30T00:00:00.000Z');
    await expect(t.prisma.invoice.delete({ where: { id: inv.id } })).rejects.toBeTruthy();
  });
});
