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

type Order = { id: string; version: number; jobs: Array<{ id: string }> };

async function orderWithLines(f: Fx): Promise<Order> {
  let o = (await f.http.advisor.post('/api/work-orders').send(body(f))).body as Order;
  o = (
    await f.http.advisor
      .post(`/api/work-orders/${o.id}/jobs`)
      .send({ version: o.version, title: 'Brakes', technicianId: f.t1.id })
  ).body;
  const res = await f.http.advisor
    .post(`/api/work-orders/${o.id}/jobs/${o.jobs[0].id}/part-lines`)
    .send({
      version: o.version,
      description: 'Pads',
      quantity: 1,
      unitPriceCents: 1000,
      unitCostCents: 1,
    });
  expect(res.status).toBe(201);
  return res.body;
}

describe('estimate pdf', () => {
  test('advisor gets a PDF', async () => {
    const f = await makeFixture(t);
    const o = await orderWithLines(f);
    const res = await f.http.advisor
      .get(`/api/work-orders/${o.id}/estimate.pdf`)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.headers['content-disposition']).toBe('inline; filename="estimate-DT-1001.pdf"');
    expect(res.headers['cache-control']).toBe('no-store');
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  }, 60_000);

  test('assigned technician gets 403', async () => {
    const f = await makeFixture(t);
    const o = await orderWithLines(f);
    const res = await f.http.t1.get(`/api/work-orders/${o.id}/estimate.pdf`);
    expect(res.status).toBe(403);
  });

  test('cancelled order is 409 ESTIMATE_UNAVAILABLE', async () => {
    const f = await makeFixture(t);
    const o = await orderWithLines(f);
    const c = await f.http.advisor
      .post(`/api/work-orders/${o.id}/transitions`)
      .send({ version: o.version, to: 'CANCELLED' });
    expect(c.status).toBe(200);
    const res = await f.http.advisor.get(`/api/work-orders/${o.id}/estimate.pdf`);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ESTIMATE_UNAVAILABLE');
  });
});
