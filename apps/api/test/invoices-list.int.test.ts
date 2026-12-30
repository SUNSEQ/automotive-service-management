import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { startTestApp, type TestApp } from './harness';
import { body, makeFixture, type Fx } from './work-order-fixture';

let t: TestApp;
beforeAll(async () => {
  t = await startTestApp();
}, 120_000);
afterAll(async () => {
  await t.stop();
});
beforeEach(async () => {
  await t.reset();
});

type Row = {
  id: string;
  number: string;
  status: string;
  customerName: string;
  totalCents: number;
  balanceCents: number;
  workOrder: { id: string; number: string };
};

/** Creates an order through the API and attaches an invoice row directly (state under test). */
async function invoice(
  f: Fx,
  n: number,
  paidCents: number,
  voided: boolean,
  issuedAt: Date,
  locationId = f.A.id,
  totalCents = 10000,
) {
  const res = await f.http.advisor.post('/api/work-orders').send(body(f));
  expect(res.status).toBe(201);
  return t.prisma.invoice.create({
    data: {
      workOrderId: res.body.id,
      locationId,
      number: `DT-INV-${1000 + n}`,
      issuedAt,
      issuedById: f.advisor.id,
      laborCents: 0,
      partsCents: totalCents,
      taxableCents: totalCents,
      taxCents: 0,
      totalCents,
      taxRateBps: 0,
      paidCents,
      snapshot: { customer: { name: 'Jane Smith', address: null } },
      ...(voided ? { voidedAt: new Date(), voidedById: f.manager.id, voidReason: 'x' } : {}),
    },
  });
}

async function seed(f: Fx) {
  const unpaid = await invoice(f, 1, 0, false, new Date('2026-01-04T10:00:00Z'));
  const partly = await invoice(f, 2, 4000, false, new Date('2026-01-03T10:00:00Z'));
  const paid = await invoice(f, 3, 10000, false, new Date('2026-01-02T10:00:00Z'));
  const voided = await invoice(f, 4, 0, true, new Date('2026-01-01T10:00:00Z'));
  return { unpaid, partly, paid, voided };
}

const list = (f: Fx, q = '', who: 'advisor' | 'manager' | 'admin' | 't1' = 'advisor') =>
  f.http[who].get(`/api/invoices?locationId=${f.A.id}${q}`);
const ids = (r: { body: { items: Row[] } }) => r.body.items.map((i) => i.id);

describe('GET /api/invoices', () => {
  test('defaults to OUTSTANDING, newest issued first', async () => {
    const f = await makeFixture(t);
    const s = await seed(f);
    const res = await list(f);
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([s.unpaid.id, s.partly.id]);
    expect(res.body).toMatchObject({ total: 2, page: 1 });
  });

  test('each filter returns exactly its rows; ALL returns 4', async () => {
    const f = await makeFixture(t);
    const s = await seed(f);
    expect(ids(await list(f, '&status=OUTSTANDING'))).toEqual([s.unpaid.id, s.partly.id]);
    expect(ids(await list(f, '&status=UNPAID'))).toEqual([s.unpaid.id]);
    expect(ids(await list(f, '&status=PARTLY_PAID'))).toEqual([s.partly.id]);
    expect(ids(await list(f, '&status=PAID'))).toEqual([s.paid.id]);
    expect(ids(await list(f, '&status=VOID'))).toEqual([s.voided.id]);
    const all = await list(f, '&status=ALL');
    expect(ids(all)).toEqual([s.unpaid.id, s.partly.id, s.paid.id, s.voided.id]);
    expect(all.body.total).toBe(4);
  });

  test('a $0 invoice is PAID: listed under PAID and ALL only', async () => {
    const f = await makeFixture(t);
    const s = await seed(f);
    const zero = await invoice(f, 5, 0, false, new Date('2026-01-05T10:00:00Z'), f.A.id, 0);
    expect(ids(await list(f, '&status=OUTSTANDING'))).toEqual([s.unpaid.id, s.partly.id]);
    expect(ids(await list(f, '&status=UNPAID'))).toEqual([s.unpaid.id]);
    expect(ids(await list(f, '&status=PARTLY_PAID'))).toEqual([s.partly.id]);
    expect(ids(await list(f, '&status=VOID'))).toEqual([s.voided.id]);
    const paid = await list(f, '&status=PAID');
    expect(ids(paid)).toEqual([zero.id, s.paid.id]);
    expect(paid.body.items[0].status).toBe('PAID');
    expect(ids(await list(f, '&status=ALL'))).toEqual([
      zero.id,
      s.unpaid.id,
      s.partly.id,
      s.paid.id,
      s.voided.id,
    ]);
  });

  test('summary carries customerName, workOrder number, status and balance', async () => {
    const f = await makeFixture(t);
    const s = await seed(f);
    const res = await list(f, '&status=PARTLY_PAID', 'manager');
    const row = res.body.items[0] as Row;
    const wo = await t.prisma.workOrder.findUniqueOrThrow({ where: { id: s.partly.workOrderId } });
    expect(row).toEqual({
      id: s.partly.id,
      number: 'DT-INV-1002',
      issuedAt: '2026-01-03T10:00:00.000Z',
      workOrder: { id: wo.id, number: wo.number },
      customerName: 'Jane Smith',
      totalCents: 10000,
      balanceCents: 6000,
      status: 'PARTLY_PAID',
    });
    const v = (await list(f, '&status=VOID', 'admin')).body.items[0] as Row;
    expect(v.balanceCents).toBe(0);
    expect(v.status).toBe('VOID');
  });

  test('paginates', async () => {
    const f = await makeFixture(t);
    const s = await seed(f);
    const res = await list(f, '&status=ALL&page=2&pageSize=3');
    expect(ids(res)).toEqual([s.voided.id]);
    expect(res.body).toMatchObject({ total: 4, page: 2, pageSize: 3 });
  });

  test('only the requested location is listed', async () => {
    const f = await makeFixture(t);
    await seed(f);
    const res = await f.http.admin.get(`/api/invoices?locationId=${f.B.id}&status=ALL`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
  });

  test('a manager scoped to another location gets 404', async () => {
    const f = await makeFixture(t);
    await seed(f);
    const other = await t.loginAs(await t.createUser({ role: 'MANAGER', locationIds: [f.B.id] }));
    expect((await other.get(`/api/invoices?locationId=${f.A.id}`)).status).toBe(404);
  });

  test('a technician gets 403', async () => {
    const f = await makeFixture(t);
    expect((await list(f, '', 't1')).status).toBe(403);
  });
});
