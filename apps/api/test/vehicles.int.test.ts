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

const randomId = '3f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10';

async function advisor() {
  const u = await t.createUser({ role: 'ADVISOR' });
  return { u, http: await t.loginAs(u) };
}

async function customer(firstName = 'Jane') {
  return t.prisma.customer.create({
    data: { firstName, lastName: 'Smith', phone: '555-0101', phoneDigits: '5550101' },
  });
}

const veh = (customerId: string, over: Record<string, unknown> = {}) => ({
  customerId,
  year: 2003,
  make: 'Honda',
  model: 'Accord',
  ...over,
});

describe('vehicles', () => {
  test('create, get, update; VIN normalized; may move to another customer', async () => {
    const { http } = await advisor();
    const c1 = await customer();
    const c2 = await customer('Bob');
    const created = await http
      .post('/api/vehicles')
      .send(veh(c1.id, { vin: ' 1hgcm82633a004352 ' }));
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ vin: '1HGCM82633A004352', customerId: c1.id });
    const got = await http.get(`/api/vehicles/${created.body.id}`);
    expect(got.status).toBe(200);
    expect(got.body.make).toBe('Honda');
    const upd = await http
      .put(`/api/vehicles/${created.body.id}`)
      .send(veh(c2.id, { vin: '1HGCM82633A004352', color: 'Red' }));
    expect(upd.status).toBe(200);
    expect(upd.body).toMatchObject({ customerId: c2.id, color: 'Red' });
    expect((await http.get(`/api/vehicles/${randomId}`)).status).toBe(404);
    expect((await http.put(`/api/vehicles/${randomId}`).send(veh(c1.id))).status).toBe(404);
    expect((await http.post('/api/vehicles').send({ make: 'x' })).status).toBe(400);
  });

  test('duplicate VIN -> 409 VIN_TAKEN on create and update', async () => {
    const { http } = await advisor();
    const c = await customer();
    await http
      .post('/api/vehicles')
      .send(veh(c.id, { vin: '1HGCM82633A004352' }))
      .expect(201);
    const dup = await http.post('/api/vehicles').send(veh(c.id, { vin: '1HGCM82633A004352' }));
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('VIN_TAKEN');
    const other = await http.post('/api/vehicles').send(veh(c.id));
    const upd = await http
      .put(`/api/vehicles/${other.body.id}`)
      .send(veh(c.id, { vin: '1hgcm82633a004352' }));
    expect(upd.status).toBe(409);
    expect(upd.body.code).toBe('VIN_TAKEN');
  });

  test('blank VINs are stored as null and do not collide', async () => {
    const { http } = await advisor();
    const c = await customer();
    for (let i = 0; i < 2; i++) {
      const res = await http.post('/api/vehicles').send(veh(c.id, { vin: '' }));
      expect(res.status).toBe(201);
    }
    const rows = await t.prisma.vehicle.findMany();
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.vin === null)).toBe(true);
  });

  test('PUT with blank vin clears an existing VIN to null', async () => {
    const { http } = await advisor();
    const c = await customer();
    const v = await http
      .post('/api/vehicles')
      .send(veh(c.id, { vin: '1HGCM82633A004352' }))
      .expect(201);
    const upd = await http.put(`/api/vehicles/${v.body.id}`).send(veh(c.id, { vin: '' }));
    expect(upd.status).toBe(200);
    expect(upd.body.vin).toBeNull();
    const row = await t.prisma.vehicle.findUniqueOrThrow({ where: { id: v.body.id } });
    expect(row.vin).toBeNull();
  });

  test('malformed VINs (16 chars, containing O) -> 400 with fieldErrors.vin', async () => {
    const { http } = await advisor();
    const c = await customer();
    for (const vin of ['1HGCM82633A00435', '1HGCM82633A00435O']) {
      const res = await http.post('/api/vehicles').send(veh(c.id, { vin }));
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(res.body.fieldErrors.vin).toBeDefined();
    }
  });

  test('license plate stored uppercase without whitespace', async () => {
    const { http } = await advisor();
    const c = await customer();
    const res = await http.post('/api/vehicles').send(veh(c.id, { licensePlate: 'abc 123' }));
    expect(res.body.licensePlate).toBe('ABC123');
    const row = await t.prisma.vehicle.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(row.licensePlate).toBe('ABC123');
    const upd = await http
      .put(`/api/vehicles/${res.body.id}`)
      .send(veh(c.id, { licensePlate: ' x y\tz 9 ' }));
    expect(upd.body.licensePlate).toBe('XYZ9');
    const blank = await http
      .put(`/api/vehicles/${res.body.id}`)
      .send(veh(c.id, { licensePlate: '   ' }));
    expect(blank.body.licensePlate).toBeUndefined();
  });

  test('unknown customerId -> 400 VALIDATION_FAILED with fieldErrors', async () => {
    const { http } = await advisor();
    const c = await customer();
    const res = await http.post('/api/vehicles').send(veh(randomId));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.fieldErrors.customerId).toBeDefined();
    const ok = await http.post('/api/vehicles').send(veh(c.id));
    const upd = await http.put(`/api/vehicles/${ok.body.id}`).send(veh(randomId));
    expect(upd.status).toBe(400);
    expect(upd.body.fieldErrors.customerId).toBeDefined();
  });

  test('technician can neither read nor write (R14)', async () => {
    const c = await customer();
    const { http: adv } = await advisor();
    const v = await adv.post('/api/vehicles').send(veh(c.id));
    const tech = await t.loginAs(await t.createUser({ role: 'TECHNICIAN' }));
    expect((await tech.get(`/api/vehicles/${v.body.id}`)).status).toBe(403);
    expect((await tech.post('/api/vehicles').send(veh(c.id))).status).toBe(403);
    expect((await tech.put(`/api/vehicles/${v.body.id}`).send(veh(c.id))).status).toBe(403);
  });

  test('create and update write audit rows', async () => {
    const { u, http } = await advisor();
    const c = await customer();
    const v = await http.post('/api/vehicles').send(veh(c.id));
    await http
      .put(`/api/vehicles/${v.body.id}`)
      .send(veh(c.id, { make: 'Acura' }))
      .expect(200);
    const logs = await t.prisma.auditLog.findMany({
      where: { entityType: 'Vehicle', entityId: v.body.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(logs.map((l) => l.action)).toEqual(['CREATE', 'UPDATE']);
    expect(logs.every((l) => l.userId === u.id)).toBe(true);
    expect(logs[1]?.changes).toMatchObject({
      before: { make: 'Honda' },
      after: { make: 'Acura' },
    });
  });
});
