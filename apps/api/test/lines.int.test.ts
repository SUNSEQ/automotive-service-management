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

type Agent = Awaited<ReturnType<TestApp['loginAs']>>;
type Order = {
  id: string;
  version: number;
  totals: Record<string, number>;
  jobs: Array<{ id: string }>;
};

async function createOrder(f: Fx): Promise<Order> {
  const res = await f.http.advisor.post('/api/work-orders').send(body(f));
  expect(res.status).toBe(201);
  return res.body;
}

async function addJob(http: Agent, o: { id: string; version: number }, over = {}) {
  const res = await http
    .post(`/api/work-orders/${o.id}/jobs`)
    .send({ version: o.version, title: 'Brakes', ...over });
  expect(res.status).toBe(201);
  return res.body as Order;
}

const line = (id: string, jobId: string, kind: 'labor-lines' | 'part-lines') =>
  `/api/work-orders/${id}/jobs/${jobId}/${kind}`;

async function orderWithJob(f: Fx) {
  const o = await createOrder(f);
  const withJob = await addJob(f.http.advisor, o);
  return { orderId: o.id, jobId: withJob.jobs[0].id as string, version: withJob.version };
}

describe('jobs and lines', () => {
  test('labor defaults from location, parts add up, version counts every mutation', async () => {
    const f = await makeFixture(t);
    const { orderId, jobId, version } = await orderWithJob(f);
    expect(version).toBe(2);
    const labor = await f.http.advisor
      .post(line(orderId, jobId, 'labor-lines'))
      .send({ version, description: 'Replace pads', hours: 1.5 });
    expect(labor.status).toBe(201);
    expect(labor.body.jobs[0].laborLines[0]).toMatchObject({
      rateCents: 9500,
      taxable: false,
      amountCents: 14250,
      hours: 1.5,
    });
    const p1 = await f.http.advisor.post(line(orderId, jobId, 'part-lines')).send({
      version: labor.body.version,
      description: 'Oil',
      quantity: 0.333,
      unitPriceCents: 1299,
      unitCostCents: 800,
    });
    expect(p1.status).toBe(201);
    const p2 = await f.http.advisor.post(line(orderId, jobId, 'part-lines')).send({
      version: p1.body.version,
      description: 'Pads',
      quantity: 2,
      unitPriceCents: 2499,
      unitCostCents: 1500,
    });
    expect(p2.body.totals).toEqual({
      laborCents: 14250,
      partsCents: 5431,
      taxableCents: 5431,
      taxCents: 448,
      totalCents: 20129,
    });
    expect(p2.body.version).toBe(5);
    expect(p2.body.jobs[0].partLines.map((p: { taxable: boolean }) => p.taxable)).toEqual([
      true,
      true,
    ]);
    const rows = await t.prisma.partLine.findMany({ orderBy: { sortOrder: 'asc' } });
    expect(rows.map((r) => r.sortOrder)).toEqual([1, 2]);
    const audits = await t.prisma.auditLog.findMany({ where: { entityType: 'PartLine' } });
    expect(audits).toHaveLength(2);
    expect(JSON.stringify(audits[0].changes)).toContain(orderId);
  });

  test('stale version: second writer gets 409 and no line is added', async () => {
    const f = await makeFixture(t);
    const { orderId, jobId, version } = await orderWithJob(f);
    const payload = { version, description: 'Replace pads', hours: 1 };
    const first = await f.http.advisor.post(line(orderId, jobId, 'labor-lines')).send(payload);
    expect(first.status).toBe(201);
    const second = await f.http.manager
      .post(line(orderId, jobId, 'labor-lines'))
      .send({ ...payload, description: 'Other' });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('STALE_VERSION');
    expect(await t.prisma.laborLine.count()).toBe(1);
  });

  test('technicianId must be an active technician at the order location', async () => {
    const f = await makeFixture(t);
    const { orderId, jobId, version } = await orderWithJob(f);
    const url = `/api/work-orders/${orderId}/jobs/${jobId}`;
    const bad = await f.http.advisor.patch(url).send({ version, technicianId: f.t3.id });
    expect(bad.status).toBe(400);
    expect(bad.body.fieldErrors.technicianId).toBeDefined();
    const notTech = await f.http.advisor.patch(url).send({ version, technicianId: f.manager.id });
    expect(notTech.status).toBe(400);
    const ok = await f.http.advisor.patch(url).send({ version, technicianId: f.t1.id });
    expect(ok.status).toBe(200);
    expect(ok.body.jobs[0].technician.id).toBe(f.t1.id);
    expect((await f.http.t1.get(`/api/work-orders/${orderId}`)).status).toBe(200);
    const inactive = await t.createUser({
      role: 'TECHNICIAN',
      locationIds: [f.A.id],
      active: false,
    });
    const res = await f.http.advisor
      .patch(url)
      .send({ version: ok.body.version, technicianId: inactive.id });
    expect(res.status).toBe(400);
  });

  test('deleting a job removes its lines and audits the delete', async () => {
    const f = await makeFixture(t);
    const { orderId, jobId, version } = await orderWithJob(f);
    const labor = await f.http.advisor
      .post(line(orderId, jobId, 'labor-lines'))
      .send({ version, description: 'Work', hours: 1, taxable: true });
    expect(labor.body.totals.totalCents).toBe(9500 + 784);
    const del = await f.http.advisor.delete(
      `/api/work-orders/${orderId}/jobs/${jobId}?version=${labor.body.version}`,
    );
    expect(del.status).toBe(200);
    expect(del.body.jobs).toEqual([]);
    expect(del.body.totals.totalCents).toBe(0);
    expect(await t.prisma.laborLine.count()).toBe(0);
    const audit = await t.prisma.auditLog.findMany({
      where: { entityType: 'WorkOrderJob', action: 'DELETE' },
    });
    expect(audit).toHaveLength(1);
  });

  test('line update and delete; partNumber null clears it', async () => {
    const f = await makeFixture(t);
    const { orderId, jobId, version } = await orderWithJob(f);
    const added = await f.http.advisor.post(line(orderId, jobId, 'part-lines')).send({
      version,
      partNumber: 'A-1',
      description: 'Filter',
      quantity: 1,
      unitPriceCents: 1000,
      unitCostCents: 500,
    });
    expect(added.body.jobs[0].partLines[0].partNumber).toBe('A-1');
    const lineId = added.body.jobs[0].partLines[0].id;
    const url = `${line(orderId, jobId, 'part-lines')}/${lineId}`;
    const same = await f.http.advisor
      .patch(url)
      .send({ version: added.body.version, partNumber: '' });
    expect(same.body.jobs[0].partLines[0].partNumber).toBe('A-1');
    const cleared = await f.http.advisor
      .patch(url)
      .send({ version: same.body.version, partNumber: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.jobs[0].partLines[0].partNumber).toBeNull();
    const upd = await f.http.advisor
      .patch(url)
      .send({ version: cleared.body.version, quantity: 3 });
    expect(upd.body.totals.partsCents).toBe(3000);
    const del = await f.http.advisor.delete(`${url}?version=${upd.body.version}`);
    expect(del.status).toBe(200);
    expect(del.body.jobs[0].partLines).toEqual([]);
    const lurl = line(orderId, jobId, 'labor-lines');
    const l = await f.http.advisor
      .post(lurl)
      .send({ version: del.body.version, description: 'L', hours: 2 });
    const lid = l.body.jobs[0].laborLines[0].id;
    const lupd = await f.http.advisor
      .patch(`${lurl}/${lid}`)
      .send({ version: l.body.version, hours: 1, rateCents: 1000 });
    expect(lupd.body.jobs[0].laborLines[0].amountCents).toBe(1000);
    const ldel = await f.http.advisor.delete(`${lurl}/${lid}?version=${lupd.body.version}`);
    expect(ldel.body.jobs[0].laborLines).toEqual([]);
  });

  test('locked orders refuse changes', async () => {
    const f = await makeFixture(t);
    const { orderId, jobId, version } = await orderWithJob(f);
    await t.prisma.workOrder.update({ where: { id: orderId }, data: { status: 'COMPLETED' } });
    const res = await f.http.advisor
      .post(line(orderId, jobId, 'labor-lines'))
      .send({ version, description: 'Late', hours: 1 });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('WORK_ORDER_LOCKED');
    expect(await t.prisma.laborLine.count()).toBe(0);
    expect((await t.prisma.workOrder.findUniqueOrThrow({ where: { id: orderId } })).version).toBe(
      version,
    );
  });

  test('ids from another order or job are 404', async () => {
    const f = await makeFixture(t);
    const a = await orderWithJob(f);
    const b = await orderWithJob(f);
    const l = await f.http.advisor
      .post(line(b.orderId, b.jobId, 'labor-lines'))
      .send({ version: b.version, description: 'X', hours: 1 });
    const lineId = l.body.jobs[0].laborLines[0].id;
    const cross = await f.http.advisor
      .patch(`${line(a.orderId, a.jobId, 'labor-lines')}/${lineId}`)
      .send({ version: a.version, hours: 2 });
    expect(cross.status).toBe(404);
    const crossJob = await f.http.advisor.delete(
      `/api/work-orders/${a.orderId}/jobs/${b.jobId}?version=${a.version}`,
    );
    expect(crossJob.status).toBe(404);
    const wrongKind = await f.http.advisor.delete(
      `${line(b.orderId, b.jobId, 'part-lines')}/${lineId}?version=${l.body.version}`,
    );
    expect(wrongKind.status).toBe(404);
  });

  test('technicians get 403 on every route', async () => {
    const f = await makeFixture(t);
    const { orderId, jobId, version } = await orderWithJob(f);
    const id = '3f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10';
    const j = `/api/work-orders/${orderId}/jobs`;
    const calls = [
      f.http.t1.post(j).send({ version, title: 'x' }),
      f.http.t1.patch(`${j}/${jobId}`).send({ version, title: 'x' }),
      f.http.t1.delete(`${j}/${jobId}?version=${version}`),
      f.http.t1
        .post(line(orderId, jobId, 'labor-lines'))
        .send({ version, description: 'x', hours: 1 }),
      f.http.t1.patch(`${line(orderId, jobId, 'labor-lines')}/${id}`).send({ version }),
      f.http.t1.delete(`${line(orderId, jobId, 'labor-lines')}/${id}?version=${version}`),
      f.http.t1.post(line(orderId, jobId, 'part-lines')).send({ version }),
      f.http.t1.patch(`${line(orderId, jobId, 'part-lines')}/${id}`).send({ version }),
      f.http.t1.delete(`${line(orderId, jobId, 'part-lines')}/${id}?version=${version}`),
    ];
    for (const res of await Promise.all(calls)) expect(res.status).toBe(403);
  });

  test('hours with 3 decimals is a 400 on hours', async () => {
    const f = await makeFixture(t);
    const { orderId, jobId, version } = await orderWithJob(f);
    const res = await f.http.advisor
      .post(line(orderId, jobId, 'labor-lines'))
      .send({ version, description: 'x', hours: 1.255 });
    expect(res.status).toBe(400);
    expect(res.body.fieldErrors.hours).toBeDefined();
  });
  test('labor line without taxable keeps the location laborTaxable=false (tax unchanged)', async () => {
    const f = await makeFixture(t);
    const { orderId, jobId, version } = await orderWithJob(f);
    const p = await f.http.advisor.post(line(orderId, jobId, 'part-lines')).send({
      version,
      description: 'Pad',
      quantity: 1,
      unitCostCents: 1000,
      unitPriceCents: 10000,
    });
    expect(p.status).toBe(201);
    const taxBefore = p.body.totals.taxCents as number;
    expect(taxBefore).toBeGreaterThan(0);
    const l = await f.http.advisor
      .post(line(orderId, jobId, 'labor-lines'))
      .send({ version: p.body.version, description: 'Replace pads', hours: 2 });
    expect(l.status).toBe(201);
    expect(l.body.jobs[0].laborLines[0].taxable).toBe(false);
    expect(l.body.totals.taxCents).toBe(taxBefore);
  });

  describe('amount caps (M3)', () => {
    test('a labor line over $1,000,000 is a 400 on create and update', async () => {
      const f = await makeFixture(t);
      const { orderId, jobId, version } = await orderWithJob(f);
      const url = line(orderId, jobId, 'labor-lines');
      const big = await f.http.advisor
        .post(url)
        .send({ version, description: 'x', hours: 999.99, rateCents: 10_000_000 });
      expect(big.status).toBe(400);
      expect(big.body.code).toBe('VALIDATION_FAILED');
      expect(big.body.fieldErrors.hours ?? big.body.fieldErrors.rateCents).toBeDefined();
      const ok = await f.http.advisor
        .post(url)
        .send({ version, description: 'x', hours: 1, rateCents: 10_000 });
      expect(ok.status).toBe(201);
      const upd = await f.http.advisor
        .patch(`${url}/${ok.body.jobs[0].laborLines[0].id}`)
        .send({ version: ok.body.version, hours: 999.99, rateCents: 10_000_000 });
      expect(upd.status).toBe(400);
      expect(upd.body.code).toBe('VALIDATION_FAILED');
    });

    test('a part line over $1,000,000 is a 400 on create and update', async () => {
      const f = await makeFixture(t);
      const { orderId, jobId, version } = await orderWithJob(f);
      const url = line(orderId, jobId, 'part-lines');
      const part = { description: 'x', unitCostCents: 0 };
      const big = await f.http.advisor
        .post(url)
        .send({ version, ...part, quantity: 99999.999, unitPriceCents: 10_000_000 });
      expect(big.status).toBe(400);
      expect(big.body.code).toBe('VALIDATION_FAILED');
      expect(big.body.fieldErrors.quantity ?? big.body.fieldErrors.unitPriceCents).toBeDefined();
      const ok = await f.http.advisor
        .post(url)
        .send({ version, ...part, quantity: 1, unitPriceCents: 100 });
      const upd = await f.http.advisor
        .patch(`${url}/${ok.body.jobs[0].partLines[0].id}`)
        .send({ version: ok.body.version, quantity: 99999.999, unitPriceCents: 10_000_000 });
      expect(upd.status).toBe(400);
      expect(upd.body.code).toBe('VALIDATION_FAILED');
    });

    test('lines that would push the order total past 2,000,000,000 cents are refused', async () => {
      const f = await makeFixture(t);
      const { orderId, jobId, version: v0 } = await orderWithJob(f);
      const url = line(orderId, jobId, 'part-lines');
      let version = v0;
      // 19 x $1,000,000 = 1.9e9 cents (+8.25% tax = 2.057e9 would exceed), so use untaxed lines.
      for (let i = 0; i < 20; i++) {
        const r = await f.http.advisor.post(url).send({
          version,
          description: `p${i}`,
          quantity: 10,
          unitCostCents: 0,
          unitPriceCents: 10_000_000,
          taxable: false,
        });
        expect(r.status).toBe(201);
        version = r.body.version;
      }
      const over = await f.http.advisor.post(url).send({
        version,
        description: 'over',
        quantity: 1,
        unitCostCents: 0,
        unitPriceCents: 1,
        taxable: false,
      });
      expect(over.status).toBe(400);
      expect(over.body.code).toBe('VALIDATION_FAILED');
      expect(over.body.message).toMatch(/total/i);
      const approve = await f.http.advisor
        .post(`/api/work-orders/${orderId}/transitions`)
        .send({ version, to: 'APPROVED' });
      expect(approve.status).toBe(200);
    });
  });
});
