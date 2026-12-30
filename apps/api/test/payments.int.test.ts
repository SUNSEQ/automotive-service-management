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

type Pay = { id: string; amountCents: number; method: string };
type Inv = {
  id: string;
  number: string;
  status: string;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  voidReason: string | null;
  payments: Pay[];
};
type Order = {
  id: string;
  version: number;
  status: string;
  needsReapproval?: boolean;
  jobs: Array<{ id: string }>;
  invoices: Inv[];
};

const base = (o: { id: string }) => `/api/work-orders/${o.id}`;
const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

const TOTAL = 19748;

/** An INVOICED order totalling 19748 (0% tax): 1.5 h x $95.00 + 2 x $24.99 + 1 x $5.00. */
async function invoicedOrder(f: Fx): Promise<Order> {
  await t.prisma.location.update({ where: { id: f.A.id }, data: { taxRateBps: 0 } });
  let o = (await f.http.advisor.post('/api/work-orders').send(body(f))).body as Order;
  o = (
    await f.http.advisor
      .post(`${base(o)}/jobs`)
      .send({ version: o.version, title: 'Brakes', technicianId: f.t1.id })
  ).body;
  const jobId = o.jobs[0].id;
  const steps: Array<[string, Record<string, unknown>]> = [
    ['labor-lines', { description: 'Labor', hours: 1.5, rateCents: 9500 }],
    ['part-lines', { description: 'Pads', quantity: 2, unitPriceCents: 2499, unitCostCents: 100 }],
    ['part-lines', { description: 'Clip', quantity: 1, unitPriceCents: 500, unitCostCents: 50 }],
  ];
  for (const [kind, data] of steps) {
    const r = await f.http.advisor
      .post(`${base(o)}/jobs/${jobId}/${kind}`)
      .send({ version: o.version, ...data });
    expect(r.status).toBe(201);
    o = r.body;
  }
  for (const to of ['APPROVED', 'IN_PROGRESS', 'COMPLETED']) {
    const r = await f.http.advisor.post(`${base(o)}/transitions`).send({ version: o.version, to });
    expect(r.status).toBe(200);
    o = r.body;
  }
  const inv = await f.http.advisor.post(`${base(o)}/invoices`).send({ version: o.version });
  expect(inv.status).toBe(201);
  expect(inv.body.invoices[0].totalCents).toBe(TOTAL);
  return inv.body;
}

const pay = (
  f: Fx,
  o: Order,
  over: Record<string, unknown> = {},
  who: 'advisor' | 'manager' | 't1' = 'advisor',
  version = o.version,
) =>
  f.http[who].post(`${base(o)}/invoices/${o.invoices[0].id}/payments`).send({
    version,
    method: 'CASH',
    amountCents: 5000,
    receivedOn: today(),
    ...over,
  });

describe('record payment', () => {
  test('partial payment: PARTLY_PAID, balance, audit CREATE', async () => {
    const f = await makeFixture(t);
    const o = await invoicedOrder(f);
    const res = await pay(f, o);
    expect(res.status).toBe(201);
    expect(res.body.version).toBe(o.version + 1);
    const inv = res.body.invoices[0] as Inv;
    expect(inv.paidCents).toBe(5000);
    expect(inv.balanceCents).toBe(TOTAL - 5000);
    expect(inv.status).toBe('PARTLY_PAID');
    const audit = await t.prisma.auditLog.findMany({
      where: { entityType: 'Payment', action: 'CREATE' },
    });
    expect(audit).toHaveLength(1);
  });

  test('overpayment by one cent: 409; exact balance: PAID; then any more: 409', async () => {
    const f = await makeFixture(t);
    let o = await invoicedOrder(f);
    o = (await pay(f, o, { amountCents: 5000 })).body;
    const over = await pay(f, o, { amountCents: 14749 });
    expect(over.status).toBe(409);
    expect(over.body.code).toBe('OVERPAYMENT');
    const exact = await pay(f, o, { amountCents: 14748 });
    expect(exact.status).toBe(201);
    expect(exact.body.invoices[0].status).toBe('PAID');
    expect(exact.body.invoices[0].balanceCents).toBe(0);
    const more = await pay(f, exact.body, { amountCents: 1 });
    expect(more.status).toBe(409);
    expect(more.body.code).toBe('OVERPAYMENT');
  });

  test('two concurrent full payments: one 201, one STALE_VERSION; paidCents = sum', async () => {
    const f = await makeFixture(t);
    const o = await invoicedOrder(f);
    const results = await Promise.allSettled([
      pay(f, o, { amountCents: TOTAL }),
      pay(f, o, { amountCents: TOTAL }),
    ]);
    const res = results.map(
      (r) => (r as PromiseFulfilledResult<{ status: number; body: { code?: string } }>).value,
    );
    expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(res.find((r) => r.status === 409)?.body.code).toBe('STALE_VERSION');
    const rows = await t.prisma.payment.findMany({ where: { invoiceId: o.invoices[0].id } });
    const inv = await t.prisma.invoice.findUniqueOrThrow({ where: { id: o.invoices[0].id } });
    expect(rows).toHaveLength(1);
    expect(inv.paidCents).toBe(rows.reduce((s, r) => s + r.amountCents, 0));
  });

  test('receivedOn: UTC+1 day accepted, UTC+2 days is 400 on receivedOn', async () => {
    const f = await makeFixture(t);
    const o = await invoicedOrder(f);
    const ok = await pay(f, o, { receivedOn: plusDays(1) });
    expect(ok.status).toBe(201);
    const bad = await pay(f, ok.body, { receivedOn: plusDays(2) });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('VALIDATION_FAILED');
    expect(bad.body.fieldErrors.receivedOn).toBeDefined();
  });

  test('invoice id not on this order: 404', async () => {
    const f = await makeFixture(t);
    const o = await invoicedOrder(f);
    const res = await f.http.advisor
      .post(`${base(o)}/invoices/00000000-0000-4000-8000-000000000000/payments`)
      .send({ version: o.version, method: 'CASH', amountCents: 100, receivedOn: today() });
    expect(res.status).toBe(404);
  });
});

describe('delete payment', () => {
  const delUrl = (o: Order, paymentId: string) =>
    `${base(o)}/invoices/${o.invoices[0].id}/payments/${paymentId}/delete`;

  test('advisor 403; manager 200, paidCents drops, DELETE audit has full payment and reason', async () => {
    const f = await makeFixture(t);
    let o = await invoicedOrder(f);
    o = (await pay(f, o, { amountCents: 7000, method: 'CARD', reference: 'R-1' })).body;
    const p = o.invoices[0].payments[0];
    const row = await t.prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
    const denied = await f.http.advisor
      .post(delUrl(o, p.id))
      .send({ version: o.version, reason: 'Duplicate' });
    expect(denied.status).toBe(403);
    const res = await f.http.manager
      .post(delUrl(o, p.id))
      .send({ version: o.version, reason: '  Entered twice  ' });
    expect(res.status).toBe(200);
    expect(res.body.version).toBe(o.version + 1);
    expect(res.body.invoices[0].paidCents).toBe(0);
    expect(res.body.invoices[0].payments).toHaveLength(0);
    expect(res.body.invoices[0].status).toBe('UNPAID');
    const audit = await t.prisma.auditLog.findMany({
      where: { entityType: 'Payment', entityId: p.id, action: 'DELETE' },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0].userId).toBe(f.manager.id);
    const changes = audit[0].changes as {
      before: Record<string, unknown>;
      after: Record<string, unknown>;
    };
    expect(changes.before).toEqual({
      invoiceId: o.invoices[0].id,
      method: 'CARD',
      amountCents: 7000,
      reference: 'R-1',
      receivedOn: today(),
      recordedById: f.advisor.id,
      createdAt: row.createdAt.toISOString(),
    });
    expect(changes.after).toEqual({ reason: 'Entered twice' });
  });

  test('blank or missing reason: 400, nothing deleted', async () => {
    const f = await makeFixture(t);
    let o = await invoicedOrder(f);
    o = (await pay(f, o)).body;
    const p = o.invoices[0].payments[0];
    const blank = await f.http.manager
      .post(delUrl(o, p.id))
      .send({ version: o.version, reason: '   ' });
    expect(blank.status).toBe(400);
    expect(blank.body.code).toBe('VALIDATION_FAILED');
    const missing = await f.http.manager.post(delUrl(o, p.id)).send({ version: o.version });
    expect(missing.status).toBe(400);
    expect(await t.prisma.payment.count({ where: { id: p.id } })).toBe(1);
  });

  test('the old DELETE route is gone: 404', async () => {
    const f = await makeFixture(t);
    let o = await invoicedOrder(f);
    o = (await pay(f, o)).body;
    const p = o.invoices[0].payments[0];
    const res = await f.http.manager.delete(
      `${base(o)}/invoices/${o.invoices[0].id}/payments/${p.id}?version=${o.version}`,
    );
    expect(res.status).toBe(404);
    expect(await t.prisma.payment.count({ where: { id: p.id } })).toBe(1);
  });

  test('payment not on this invoice: 404', async () => {
    const f = await makeFixture(t);
    const o = await invoicedOrder(f);
    const res = await f.http.manager
      .post(delUrl(o, '00000000-0000-4000-8000-000000000000'))
      .send({ version: o.version, reason: 'x' });
    expect(res.status).toBe(404);
  });
});

describe('void invoice', () => {
  const voidUrl = (o: Order) => `${base(o)}/invoices/${o.invoices[0].id}/void`;

  test('with payments: INVOICE_HAS_PAYMENTS; after deleting them: void ok, then guards', async () => {
    const f = await makeFixture(t);
    let o = await invoicedOrder(f);
    o = (await pay(f, o)).body;
    const blocked = await f.http.manager.post(voidUrl(o)).send({ version: o.version, reason: 'x' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('INVOICE_HAS_PAYMENTS');
    o = (
      await f.http.manager
        .post(
          `${base(o)}/invoices/${o.invoices[0].id}/payments/${o.invoices[0].payments[0].id}/delete`,
        )
        .send({ version: o.version, reason: 'Wrong invoice' })
    ).body;
    const res = await f.http.manager
      .post(voidUrl(o))
      .send({ version: o.version, reason: '  Wrong customer  ' });
    expect(res.status).toBeLessThan(300);
    expect(res.body.status).toBe('COMPLETED');
    expect(res.body.invoices[0].status).toBe('VOID');
    expect(res.body.invoices[0].voidReason).toBe('Wrong customer');
    expect(res.body.invoices[0].balanceCents).toBe(0);
    const invAudit = await t.prisma.auditLog.findMany({
      where: { entityType: 'Invoice', entityId: o.invoices[0].id, action: 'UPDATE' },
    });
    expect(invAudit).toHaveLength(1);
    const again = await f.http.manager
      .post(voidUrl(o))
      .send({ version: res.body.version, reason: 'again' });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('INVOICE_VOID');
    const late = await pay(f, res.body);
    expect(late.status).toBe(409);
    expect(late.body.code).toBe('INVOICE_VOID');
  });

  test('advisor 403; blank reason 400', async () => {
    const f = await makeFixture(t);
    const o = await invoicedOrder(f);
    const denied = await f.http.advisor.post(voidUrl(o)).send({ version: o.version, reason: 'x' });
    expect(denied.status).toBe(403);
    const blank = await f.http.manager.post(voidUrl(o)).send({ version: o.version, reason: '   ' });
    expect(blank.status).toBe(400);
  });

  test('void, reopen, add part, complete, re-issue: DT-INV-1002 UNPAID, DT-INV-1001 VOID', async () => {
    const f = await makeFixture(t);
    let o = await invoicedOrder(f);
    o = (await f.http.manager.post(voidUrl(o)).send({ version: o.version, reason: 'Fix' })).body;
    const call = async (path: string, data: Record<string, unknown>, status: number) => {
      const r = await f.http.advisor
        .post(`${base(o)}${path}`)
        .send({ version: o.version, ...data });
      expect(r.status).toBe(status);
      o = r.body;
    };
    await call('/transitions', { to: 'IN_PROGRESS' }, 200);
    await call(
      `/jobs/${o.jobs[0].id}/part-lines`,
      { description: 'Extra', quantity: 1, unitPriceCents: 1000, unitCostCents: 1 },
      201,
    );
    if (o.needsReapproval) await call('/approve-changes', {}, 200);
    await call('/transitions', { to: 'COMPLETED' }, 200);
    await call('/invoices', {}, 201);
    expect(o.status).toBe('INVOICED');
    expect(o.invoices).toHaveLength(2);
    const newest = o.invoices.find((i) => i.number === 'DT-INV-1002');
    const older = o.invoices.find((i) => i.number === 'DT-INV-1001');
    expect(newest?.status).toBe('UNPAID');
    expect(older?.status).toBe('VOID');
  });
});

describe('technician', () => {
  test('403 on payment, delete and void', async () => {
    const f = await makeFixture(t);
    const o = await invoicedOrder(f);
    const inv = `${base(o)}/invoices/${o.invoices[0].id}`;
    expect((await pay(f, o, {}, 't1')).status).toBe(403);
    expect(
      (
        await f.http.t1
          .post(`${inv}/payments/00000000-0000-4000-8000-000000000000/delete`)
          .send({ version: o.version, reason: 'x' })
      ).status,
    ).toBe(403);
    expect(
      (await f.http.t1.post(`${inv}/void`).send({ version: o.version, reason: 'x' })).status,
    ).toBe(403);
  });
});
