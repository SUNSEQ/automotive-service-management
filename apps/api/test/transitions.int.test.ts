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

type Order = {
  id: string;
  version: number;
  status: string;
  needsReapproval: boolean;
  approvedTotalCents: number | null;
  completedAt: string | null;
  totals: { totalCents: number };
  jobs: Array<{ id: string; partLines: Array<{ id: string }> }>;
};

const base = (o: { id: string }) => `/api/work-orders/${o.id}`;

async function orderWithJob(f: Fx, withLine: boolean): Promise<Order> {
  const created = await f.http.advisor.post('/api/work-orders').send(body(f));
  let o = created.body as Order;
  const job = await f.http.advisor
    .post(`${base(o)}/jobs`)
    .send({ version: o.version, title: 'Brakes' });
  expect(job.status).toBe(201);
  o = job.body;
  if (withLine) o = await addPart(f, o, 1000);
  return o;
}

async function addPart(f: Fx, o: Order, unitPriceCents: number): Promise<Order> {
  const res = await f.http.advisor.post(`${base(o)}/jobs/${o.jobs[0].id}/part-lines`).send({
    version: o.version,
    description: 'Pads',
    quantity: 1,
    unitPriceCents,
    unitCostCents: 1,
  });
  expect(res.status).toBe(201);
  return res.body;
}

async function go(f: Fx, o: Order, to: string, version = o.version) {
  return f.http.advisor.post(`${base(o)}/transitions`).send({ version, to });
}

describe('transitions', () => {
  test('full path bumps version and audits each step', async () => {
    const f = await makeFixture(t);
    let o = await orderWithJob(f, true);
    const total = o.totals.totalCents;
    for (const to of ['APPROVED', 'IN_PROGRESS', 'COMPLETED']) {
      const res = await go(f, o, to);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe(to);
      expect(res.body.version).toBe(o.version + 1);
      o = res.body;
      if (to === 'APPROVED') expect(o.approvedTotalCents).toBe(total);
    }
    expect(o.completedAt).not.toBeNull();
    const rows = await t.prisma.auditLog.findMany({
      where: { entityType: 'WorkOrder', entityId: o.id, action: 'UPDATE' },
      orderBy: { createdAt: 'asc' },
    });
    const ch = rows.map(
      (r) => r.changes as { before: { status: string }; after: { status: string } },
    );
    expect(ch.map((c) => c.after.status)).toEqual(['APPROVED', 'IN_PROGRESS', 'COMPLETED']);
    expect(ch[0].before.status).toBe('ESTIMATE');
  });

  test('approving with no lines is NOTHING_TO_APPROVE', async () => {
    const f = await makeFixture(t);
    const o = await orderWithJob(f, false);
    const res = await go(f, o, 'APPROVED');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('NOTHING_TO_APPROVE');
  });

  test('completing with an empty job names the job', async () => {
    const f = await makeFixture(t);
    let o = await orderWithJob(f, true);
    const job2 = await f.http.advisor
      .post(`${base(o)}/jobs`)
      .send({ version: o.version, title: 'Tune-up' });
    o = job2.body;
    for (const to of ['APPROVED', 'IN_PROGRESS']) o = (await go(f, o, to)).body;
    const res = await go(f, o, 'COMPLETED');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('COMPLETION_REQUIREMENTS_UNMET');
    expect(res.body.message).toContain('Tune-up');
  });

  test('re-approval flow', async () => {
    const f = await makeFixture(t);
    let o = await orderWithJob(f, true);
    o = (await go(f, o, 'APPROVED')).body;
    o = await addPart(f, o, 5000);
    expect(o.needsReapproval).toBe(true);
    const list = await f.http.advisor.get('/api/work-orders');
    expect(list.body.items[0].needsReapproval).toBe(true);

    o = (await go(f, o, 'IN_PROGRESS')).body;
    expect(o.status).toBe('IN_PROGRESS');
    const blocked = await go(f, o, 'COMPLETED');
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('REAPPROVAL_REQUIRED');

    const ok = await f.http.advisor.post(`${base(o)}/approve-changes`).send({ version: o.version });
    expect(ok.status).toBe(200);
    expect(ok.body.needsReapproval).toBe(false);
    expect(ok.body.approvedTotalCents).toBe(ok.body.totals.totalCents);
    expect(ok.body.version).toBe(o.version + 1);
    const audit = await t.prisma.auditLog.findFirst({
      where: { entityType: 'WorkOrder', entityId: o.id },
      orderBy: { createdAt: 'desc' },
    });
    const c = audit?.changes as {
      before: { approvedTotalCents: number };
      after: { approvedTotalCents: number };
    };
    expect(c.after).toEqual({ approvedTotalCents: ok.body.totals.totalCents });
    expect(c.before.approvedTotalCents).toBeLessThan(ok.body.totals.totalCents);

    const done = await go(f, ok.body, 'COMPLETED');
    expect(done.status).toBe(200);
  });

  test('deleting the added line clears the flag; approve-changes then has nothing to do', async () => {
    const f = await makeFixture(t);
    let o = await orderWithJob(f, true);
    o = (await go(f, o, 'APPROVED')).body;
    const nothing = await f.http.advisor
      .post(`${base(o)}/approve-changes`)
      .send({ version: o.version });
    expect(nothing.status).toBe(409);
    expect(nothing.body.code).toBe('NOTHING_TO_APPROVE');

    o = await addPart(f, o, 5000);
    const added = o.jobs[0].partLines.at(-1)!;
    const del = await f.http.advisor.delete(
      `${base(o)}/jobs/${o.jobs[0].id}/part-lines/${added.id}?version=${o.version}`,
    );
    expect(del.status).toBe(200);
    expect(del.body.needsReapproval).toBe(false);
  });

  test('invalid transition, cancel then locked, stale version', async () => {
    const f = await makeFixture(t);
    let o = await orderWithJob(f, true);
    const bad = await go(f, o, 'COMPLETED');
    expect(bad.status).toBe(409);
    expect(bad.body.code).toBe('INVALID_TRANSITION');

    const stale = await go(f, o, 'APPROVED', o.version - 1);
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('STALE_VERSION');

    o = (await go(f, o, 'APPROVED')).body;
    o = (await go(f, o, 'CANCELLED')).body;
    expect(o.status).toBe('CANCELLED');
    const edit = await f.http.advisor.post(`${base(o)}/jobs/${o.jobs[0].id}/part-lines`).send({
      version: o.version,
      description: 'X',
      quantity: 1,
      unitPriceCents: 1,
      unitCostCents: 1,
    });
    expect(edit.status).toBe(409);
    expect(edit.body.code).toBe('WORK_ORDER_LOCKED');
  });

  test('technicians cannot transition', async () => {
    const f = await makeFixture(t);
    const o = await orderWithJob(f, true);
    const res = await f.http.t1
      .post(`${base(o)}/transitions`)
      .send({ version: o.version, to: 'APPROVED' });
    expect(res.status).toBe(403);
  });
});
