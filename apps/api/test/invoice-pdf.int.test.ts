import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { Invoice } from '@asm/shared';
import { renderInvoiceHtml } from '../src/work-orders/invoices/invoice-html';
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

type Order = { id: string; version: number; jobs: Array<{ id: string }>; invoices: Invoice[] };
const base = (o: { id: string }) => `/api/work-orders/${o.id}`;

/** An INVOICED order totalling 19748 cents (0% tax). */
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
  return inv.body;
}

const binary = (r: NodeJS.ReadableStream, cb: (e: Error | null, b: Buffer) => void) => {
  const chunks: Buffer[] = [];
  r.on('data', (c: Buffer) => chunks.push(c));
  r.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe('invoice pdf', () => {
  test('advisor gets a PDF; technician gets 403', async () => {
    const f = await makeFixture(t);
    const o = await invoicedOrder(f);
    const url = `${base(o)}/invoices/${o.invoices[0].id}/invoice.pdf`;
    const res = await f.http.advisor
      .get(url)
      .buffer(true)
      .parse(binary as never);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.headers['content-disposition']).toBe('inline; filename="invoice-DT-INV-1001.pdf"');
    expect(res.headers['cache-control']).toBe('no-store');
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await f.http.t1.get(url)).status).toBe(403);
  }, 60_000);

  test('a void invoice still renders; unknown invoice is 404', async () => {
    const f = await makeFixture(t);
    const o = await invoicedOrder(f);
    const v = await f.http.manager
      .post(`${base(o)}/invoices/${o.invoices[0].id}/void`)
      .send({ version: o.version, reason: 'Mistake' });
    expect(v.status).toBe(200);
    const res = await f.http.advisor
      .get(`${base(o)}/invoices/${o.invoices[0].id}/invoice.pdf`)
      .buffer(true)
      .parse(binary as never);
    expect(res.status).toBe(200);
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const missing = await f.http.advisor.get(
      `${base(o)}/invoices/00000000-0000-4000-8000-000000000000/invoice.pdf`,
    );
    expect(missing.status).toBe(404);
  }, 60_000);

  test('after the customer is renamed the invoice still shows the old name', async () => {
    const f = await makeFixture(t);
    const o = await invoicedOrder(f);
    await t.prisma.customer.update({
      where: { id: f.customer.id },
      data: { firstName: 'Renamed', lastName: 'Person' },
    });
    const detail = await f.http.advisor.get(base(o));
    expect(detail.status).toBe(200);
    const html = renderInvoiceHtml((detail.body as Order).invoices[0], new Date(), 'UTC');
    expect(html).toContain('Jane Smith');
    expect(html).not.toContain('Renamed');
  });
});
