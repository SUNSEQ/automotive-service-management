import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { startTestApp, type TestApp } from './harness';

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

async function advisor() {
  const u = await t.createUser({ role: 'ADVISOR' });
  return { u, http: await t.loginAs(u) };
}

const cust = (over: Record<string, unknown> = {}) => ({
  firstName: 'Jane',
  lastName: 'Smith',
  phone: '(555) 0101',
  ...over,
});

async function seed(over: Record<string, unknown> = {}) {
  const { http } = await advisor();
  const res = await http.post('/api/customers').send(cust(over));
  expect(res.status).toBe(201);
  return res.body as { id: string };
}

async function search(q: string, extra = '') {
  const { http } = await advisor();
  const res = await http.get(`/api/customers?q=${encodeURIComponent(q)}${extra}`);
  expect(res.status).toBe(200);
  return res.body as { items: { firstName: string; lastName: string }[]; total: number };
}

const names = (b: { items: { firstName: string; lastName: string }[] }) =>
  b.items.map((c) => `${c.firstName} ${c.lastName}`);

describe('customers', () => {
  test('create, get and update return the customer; vehicles listed on detail', async () => {
    const { http } = await advisor();
    const created = await http.post('/api/customers').send(cust({ email: 'Jane@X.com' }));
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ firstName: 'Jane', email: 'jane@x.com' });
    expect(created.body).not.toHaveProperty('phoneDigits');
    await t.prisma.vehicle.create({
      data: { customerId: created.body.id, year: 2020, make: 'Honda', model: 'Civic' },
    });
    const got = await http.get(`/api/customers/${created.body.id}`);
    expect(got.status).toBe(200);
    expect(got.body.vehicles).toHaveLength(1);
    expect(got.body.vehicles[0]).toMatchObject({ make: 'Honda', customerId: created.body.id });
    const upd = await http
      .put(`/api/customers/${created.body.id}`)
      .send(cust({ lastName: 'Jones' }));
    expect(upd.status).toBe(200);
    expect(upd.body.lastName).toBe('Jones');
    expect(upd.body.email).toBeUndefined();
    expect((await http.get(`/api/customers/${randomId}`)).status).toBe(404);
    expect((await http.put(`/api/customers/${randomId}`).send(cust())).status).toBe(404);
    expect((await http.post('/api/customers').send({ firstName: 'x' })).status).toBe(400);
  });

  test('list includes vehicleCount', async () => {
    const c = await seed();
    await t.prisma.vehicle.createMany({
      data: [
        { customerId: c.id, year: 2020, make: 'A', model: 'B' },
        { customerId: c.id, year: 2021, make: 'C', model: 'D' },
      ],
    });
    const body = await search('');
    expect((body.items[0] as unknown as { vehicleCount: number }).vehicleCount).toBe(2);
  });

  test('search by name, full name, company, email', async () => {
    await seed();
    await seed({
      firstName: 'Bob',
      lastName: 'Jones',
      companyName: 'Acme Towing',
      email: 'b@z.io',
    });
    expect(names(await search('smi'))).toEqual(['Jane Smith']);
    expect(names(await search('JANE SMITH'))).toEqual(['Jane Smith']);
    expect(names(await search('smith jane'))).toEqual(['Jane Smith']);
    expect(names(await search('jane jones'))).toEqual([]);
    expect(names(await search('acme tow'))).toEqual(['Bob Jones']);
    expect(names(await search('B@Z'))).toEqual(['Bob Jones']);
  });

  test('search by phone digits, ignoring punctuation on both sides', async () => {
    await seed();
    await seed({ firstName: 'Bob', lastName: 'Jones', phone: '555.9999' });
    expect(names(await search('555-0101'))).toEqual(['Jane Smith']);
    expect(names(await search('(555) 9999'))).toEqual(['Bob Jones']);
    expect((await search('555')).total).toBe(2);
    // update re-derives phoneDigits
    const { http } = await advisor();
    const id = (await t.prisma.customer.findFirstOrThrow({ where: { firstName: 'Jane' } })).id;
    await http
      .put(`/api/customers/${id}`)
      .send(cust({ phone: '777-1234' }))
      .expect(200);
    expect(names(await search('7771234'))).toEqual(['Jane Smith']);
    expect(names(await search('5550101'))).toEqual([]);
  });

  test('search by vehicle plate and VIN', async () => {
    const c = await seed();
    await seed({ firstName: 'Bob', lastName: 'Jones' });
    await t.prisma.vehicle.create({
      data: {
        customerId: c.id,
        year: 2020,
        make: 'Honda',
        model: 'Civic',
        licensePlate: 'ABC123',
        vin: '1HGCM82633A004352',
      },
    });
    expect(names(await search('abc123'))).toEqual(['Jane Smith']);
    expect(names(await search('ABC123'))).toEqual(['Jane Smith']);
    expect(names(await search('3A0043'))).toEqual(['Jane Smith']);
    expect(names(await search('abc 123'))).toEqual(['Jane Smith']);
    expect(names(await search(' A B C1 23 '))).toEqual(['Jane Smith']);
  });

  test('digits inside a plate do not trigger the phone match', async () => {
    const jane = await seed({ phone: '555-0123' });
    await seed({ firstName: 'Bob', lastName: 'Jones', phone: '555-9999' });
    await t.prisma.vehicle.create({
      data: {
        customerId: jane.id,
        year: 2020,
        make: 'Honda',
        model: 'Civic',
        licensePlate: 'XYZ999',
      },
    });
    // Bob's phone contains 999 but q is a plate, not a phone number.
    expect(names(await search('XYZ999'))).toEqual(['Jane Smith']);
    expect(names(await search('XYZ 999'))).toEqual(['Jane Smith']);
    // genuine phone-looking queries still work
    expect(names(await search('555-9999'))).toEqual(['Bob Jones']);
  });

  test('%, _ and apostrophes match literally', async () => {
    await seed({ firstName: 'Pat', lastName: "O'Brien" });
    await seed({ firstName: 'Una', lastName: 'Under_score' });
    await seed({ firstName: 'Per', lastName: '100% Real' });
    await seed({ firstName: 'Plain', lastName: 'Person', phone: 'none' });
    expect(names(await search("O'Brien"))).toEqual(["Pat O'Brien"]);
    expect(names(await search('%'))).toEqual(['Per 100% Real']);
    expect(names(await search('_'))).toEqual(['Una Under_score']);
    expect(names(await search('r_s'))).toEqual(['Una Under_score']);
    expect(names(await search('under%'))).toEqual([]);
  });

  test('blank q lists everyone ordered by last name with correct total and paging', async () => {
    await seed({ firstName: 'Z', lastName: 'Zed' });
    await seed({ firstName: 'A', lastName: 'Abe' });
    await seed({ firstName: 'M', lastName: 'Moe' });
    const all = await search('');
    expect(all.total).toBe(3);
    expect(names(all)).toEqual(['A Abe', 'M Moe', 'Z Zed']);
    const p2 = await search('', '&page=2&pageSize=2');
    expect(p2.total).toBe(3);
    expect(names(p2)).toEqual(['Z Zed']);
  });

  test('technician can neither read nor write (R14)', async () => {
    const c = await seed();
    const tech = await t.createUser({ role: 'TECHNICIAN' });
    const http = await t.loginAs(tech);
    expect((await http.get('/api/customers')).status).toBe(403);
    expect((await http.get(`/api/customers/${c.id}`)).status).toBe(403);
    expect((await http.post('/api/customers').send(cust())).status).toBe(403);
    expect((await http.put(`/api/customers/${c.id}`).send(cust())).status).toBe(403);
  });

  test('create and update write audit rows', async () => {
    const { u, http } = await advisor();
    const c = await http.post('/api/customers').send(cust());
    await http
      .put(`/api/customers/${c.body.id}`)
      .send(cust({ lastName: 'Jones' }))
      .expect(200);
    const logs = await t.prisma.auditLog.findMany({
      where: { entityType: 'Customer', entityId: c.body.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(logs.map((l) => l.action)).toEqual(['CREATE', 'UPDATE']);
    expect(logs.every((l) => l.userId === u.id)).toBe(true);
    expect(logs[1]?.changes).toMatchObject({
      before: { lastName: 'Smith' },
      after: { lastName: 'Jones' },
    });
  });
});

const randomId = '3f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10';
