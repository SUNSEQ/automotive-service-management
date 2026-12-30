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

type Inv = {
  id: string;
  number: string;
  status: string;
  totalCents: number;
  taxCents: number;
  snapshot: {
    location: { taxRateBps: number };
    customer: { name: string };
    vehicle: { label: string };
  };
};
type Order = {
  id: string;
  version: number;
  status: string;
  completedAt: string | null;
  approvedTotalCents: number | null;
  totals: { totalCents: number };
  jobs: Array<{ id: string }>;
  invoices: Inv[];
};

const base = (o: { id: string }) => `/api/work-orders/${o.id}`;

/** A COMPLETED order with one taxable part line. */
async function completedOrder(f: Fx, over: Record<string, unknown> = {}): Promise<Order> {
  let o = (await f.http.advisor.post('/api/work-orders').send(body(f, over))).body as Order;
  o = (
    await f.http.advisor
      .post(`${base(o)}/jobs`)
      .send({ version: o.version, title: 'Brakes', technicianId: f.t1.id })
  ).body;
  const part = await f.http.advisor.post(`${base(o)}/jobs/${o.jobs[0].id}/part-lines`).send({
    version: o.version,
    description: 'Pads',
    quantity: 1,
    unitPriceCents: 10000,
    unitCostCents: 900,
  });
  expect(part.status).toBe(201);
  o = part.body;
  for (const to of ['APPROVED', 'IN_PROGRESS', 'COMPLETED']) {
    const res = await f.http.advisor
      .post(`${base(o)}/transitions`)
      .send({ version: o.version, to });
    expect(res.status).toBe(200);
    o = res.body;
  }
  return o;
}

const issue = (f: Fx, o: Order, version = o.version) =>
  f.http.advisor.post(`${base(o)}/invoices`).send({ version });

describe('issue invoice', () => {
  test('advisor issues; number, totals, snapshot, audit', async () => {
    const f = await makeFixture(t);
    const o = await completedOrder(f);
    const res = await issue(f, o);
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('INVOICED');
    expect(res.body.version).toBe(o.version + 1);
    const inv = res.body.invoices[0] as Inv;
    expect(res.body.invoices).toHaveLength(1);
    expect(inv.number).toBe('DT-INV-1001');
    expect(inv.status).toBe('UNPAID');
    expect(inv.totalCents).toBe(o.totals.totalCents);
    expect(inv.snapshot.location.taxRateBps).toBe(825);
    expect(JSON.stringify(inv.snapshot)).not.toContain('unitCostCents');
    const audit = await t.prisma.auditLog.findMany({
      where: { entityType: 'Invoice', entityId: inv.id, action: 'CREATE' },
    });
    expect(audit).toHaveLength(1);
    const woAudit = await t.prisma.auditLog.findMany({
      where: { entityType: 'WorkOrder', entityId: o.id, action: 'UPDATE' },
    });
    expect(
      woAudit.some((r) => (r.changes as { after: { status: string } }).after.status === 'INVOICED'),
    ).toBe(true);
  });

  test('IN_PROGRESS order: 409 INVALID_TRANSITION', async () => {
    const f = await makeFixture(t);
    const o = await completedOrder(f);
    const re = await f.http.advisor
      .post(`${base(o)}/transitions`)
      .send({ version: o.version, to: 'IN_PROGRESS' });
    const res = await issue(f, re.body);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INVALID_TRANSITION');
  });

  test('issuing twice: 409 INVALID_TRANSITION', async () => {
    const f = await makeFixture(t);
    const o = await completedOrder(f);
    const first = await issue(f, o);
    const second = await issue(f, first.body);
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('INVALID_TRANSITION');
  });

  test('stale version: 409 STALE_VERSION', async () => {
    const f = await makeFixture(t);
    const o = await completedOrder(f);
    const res = await issue(f, o, o.version - 1);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('STALE_VERSION');
  });

  test('later customer, vehicle and tax edits leave the invoice unchanged', async () => {
    const f = await makeFixture(t);
    const o = await completedOrder(f);
    const before = (await issue(f, o)).body.invoices[0] as Inv;
    await t.prisma.customer.update({
      where: { id: f.customer.id },
      data: { firstName: 'Renamed' },
    });
    await t.prisma.vehicle.update({
      where: { id: f.vehicle.id },
      data: { licensePlate: 'NEWPLT' },
    });
    await t.prisma.location.update({ where: { id: f.A.id }, data: { taxRateBps: 0 } });
    const got = await f.http.advisor.get(base(o));
    expect(got.status).toBe(200);
    const after = got.body.invoices[0] as Inv;
    expect(after.snapshot).toEqual(before.snapshot);
    expect(after.totalCents).toBe(before.totalCents);
    expect(after.taxCents).toBe(before.taxCents);
    expect(after.snapshot.customer.name).toContain('Jane');
    // the live order total did change, proving the snapshot is what is protected
    expect(got.body.totals.totalCents).not.toBe(before.totalCents);
  });

  test('transitions to INVOICED is refused', async () => {
    const f = await makeFixture(t);
    const o = await completedOrder(f);
    const res = await f.http.advisor
      .post(`${base(o)}/transitions`)
      .send({ version: o.version, to: 'INVOICED' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INVALID_TRANSITION');
  });

  test('reopen clears completedAt, keeps approvedTotalCents, lines editable', async () => {
    const f = await makeFixture(t);
    const o = await completedOrder(f);
    expect(o.completedAt).not.toBeNull();
    const res = await f.http.advisor
      .post(`${base(o)}/transitions`)
      .send({ version: o.version, to: 'IN_PROGRESS' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('IN_PROGRESS');
    expect(res.body.completedAt).toBeNull();
    expect(res.body.approvedTotalCents).toBe(o.approvedTotalCents);
    const add = await f.http.advisor.post(`${base(o)}/jobs/${o.jobs[0].id}/labor-lines`).send({
      version: res.body.version,
      description: 'Extra',
      hours: 1,
      rateCents: 9500,
    });
    expect(add.status).toBe(201);
  });

  test('technician: 403 on issue, and sees invoices: []', async () => {
    const f = await makeFixture(t);
    const o = await completedOrder(f);
    const denied = await f.http.t1.post(`${base(o)}/invoices`).send({ version: o.version });
    expect(denied.status).toBe(403);
    await issue(f, o);
    const got = await f.http.t1.get(base(o));
    expect(got.status).toBe(200);
    expect(got.body.status).toBe('INVOICED');
    expect(got.body.invoices).toEqual([]);
  });

  test('ten concurrent issues get DT-INV-1001..1010', async () => {
    const f = await makeFixture(t);
    const orders: Order[] = [];
    for (let i = 0; i < 10; i++) orders.push(await completedOrder(f));
    const results = await Promise.all(orders.map((o) => issue(f, o)));
    expect(results.map((r) => r.status)).toEqual(Array(10).fill(201));
    const numbers = results.map((r) => (r.body.invoices[0] as Inv).number).sort();
    const expected = Array.from({ length: 10 }, (_, i) => `DT-INV-${1001 + i}`).sort();
    expect(numbers).toEqual(expected);
  }, 60_000);

  test('reopen then a higher total still needs re-approval to complete', async () => {
    const f = await makeFixture(t);
    const o = await completedOrder(f);
    const re = await f.http.advisor
      .post(`${base(o)}/transitions`)
      .send({ version: o.version, to: 'IN_PROGRESS' });
    const add = await f.http.advisor.post(`${base(o)}/jobs/${o.jobs[0].id}/part-lines`).send({
      version: re.body.version,
      description: 'More',
      quantity: 1,
      unitPriceCents: 5000,
      unitCostCents: 1,
    });
    expect(add.status).toBe(201);
    const done = await f.http.advisor
      .post(`${base(o)}/transitions`)
      .send({ version: add.body.version, to: 'COMPLETED' });
    expect(done.status).toBe(409);
    expect(done.body.code).toBe('REAPPROVAL_REQUIRED');
  });

  test('two concurrent issues on one order: one 201, one STALE_VERSION, one active invoice', async () => {
    const f = await makeFixture(t);
    const o = await completedOrder(f);
    const results = await Promise.allSettled([issue(f, o), issue(f, o)]);
    const res = results.map(
      (r) => (r as PromiseFulfilledResult<{ status: number; body: { code?: string } }>).value,
    );
    expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(res.find((r) => r.status === 409)?.body.code).toBe('STALE_VERSION');
    const active = await t.prisma.invoice.count({ where: { workOrderId: o.id, voidedAt: null } });
    expect(active).toBe(1);
  });
});
