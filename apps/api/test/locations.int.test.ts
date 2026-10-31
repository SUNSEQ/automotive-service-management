import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { LocationsService } from '../src/locations/locations.service';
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

const body = (code: string, name = `Shop ${code}`) => ({
  name,
  code,
  address: '1 Main St',
  phone: '555-0100',
  taxRateBps: 800,
  laborRateCents: 12000,
  laborTaxable: false,
  active: true,
});

async function twoLocations(): Promise<{ a: string; b: string }> {
  const a = await t.prisma.location.create({ data: body('AAA', 'Alpha') });
  const b = await t.prisma.location.create({ data: body('BBB', 'Bravo') });
  return { a: a.id, b: b.id };
}

describe('LocationsService.exists', () => {
  test('empty, duplicate, unknown and malformed ids', async () => {
    const { a } = await twoLocations();
    const svc = t.app.get(LocationsService);
    expect(await svc.exists([])).toBe(true);
    expect(await svc.exists([a, a])).toBe(true);
    expect(await svc.exists(['3f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10'])).toBe(false);
    expect(await svc.exists([a, 'not-a-uuid'])).toBe(false);
  });
});

describe('locations', () => {
  test('advisor sees only assigned location; 404 for others', async () => {
    const { a, b } = await twoLocations();
    const advisor = await t.loginAs(await t.createUser({ role: 'ADVISOR', locationIds: [a] }));
    const list = await advisor.get('/api/locations');
    expect(list.status).toBe(200);
    expect(list.body.map((l: { id: string }) => l.id)).toEqual([a]);
    expect(typeof list.body[0].createdAt).toBe('string');
    expect((await advisor.get(`/api/locations/${a}`)).status).toBe(200);
    const res = await advisor.get(`/api/locations/${b}`);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });

  test('malformed id is 404', async () => {
    const admin = await t.loginAs(await t.createUser({ role: 'ADMIN' }));
    expect((await admin.get('/api/locations/not-a-uuid')).status).toBe(404);
    expect((await admin.put('/api/locations/not-a-uuid').send(body('ZZ'))).status).toBe(404);
  });

  test('admin sees all, ordered by name', async () => {
    const { a, b } = await twoLocations();
    const admin = await t.loginAs(await t.createUser({ role: 'ADMIN' }));
    const list = await admin.get('/api/locations');
    expect(list.body.map((l: { id: string }) => l.id)).toEqual([a, b]);
  });

  test('advisor cannot POST or PUT', async () => {
    const { a } = await twoLocations();
    const advisor = await t.loginAs(await t.createUser({ role: 'ADVISOR', locationIds: [a] }));
    expect((await advisor.post('/api/locations').send(body('DT'))).status).toBe(403);
    expect((await advisor.put(`/api/locations/${a}`).send(body('AAA'))).status).toBe(403);
  });

  test('lowercase code is rejected with 400', async () => {
    const admin = await t.loginAs(await t.createUser({ role: 'ADMIN' }));
    const res = await admin.post('/api/locations').send(body('dt'));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });

  test('admin creates; duplicate code is 409', async () => {
    const admin = await t.loginAs(await t.createUser({ role: 'ADMIN' }));
    const ok = await admin.post('/api/locations').send(body('DT'));
    expect(ok.status).toBe(201);
    expect(ok.body.code).toBe('DT');
    const dup = await admin.post('/api/locations').send(body('DT', 'Other'));
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('LOCATION_CODE_TAKEN');
  });

  test('update changing code to an existing one is 409; 404 for unknown id', async () => {
    const { a } = await twoLocations();
    const admin = await t.loginAs(await t.createUser({ role: 'ADMIN' }));
    const dup = await admin.put(`/api/locations/${a}`).send(body('BBB'));
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('LOCATION_CODE_TAKEN');
    const missing = await admin
      .put('/api/locations/3f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10')
      .send(body('CCC'));
    expect(missing.status).toBe(404);
  });

  test('create and update each write one audit row', async () => {
    const adminUser = await t.createUser({ role: 'ADMIN' });
    const admin = await t.loginAs(adminUser);
    const created = await admin.post('/api/locations').send(body('DT'));
    const id = created.body.id as string;
    const upd = await admin.put(`/api/locations/${id}`).send({ ...body('DT'), taxRateBps: 900 });
    expect(upd.status).toBe(200);
    expect(upd.body.taxRateBps).toBe(900);
    const rows = await t.prisma.auditLog.findMany({
      where: { entityType: 'Location', entityId: id },
      orderBy: { createdAt: 'asc' },
    });
    expect(rows.map((r) => r.action)).toEqual(['CREATE', 'UPDATE']);
    expect(rows[0]?.userId).toBe(adminUser.id);
    expect(rows[1]?.changes).toEqual({ before: { taxRateBps: 800 }, after: { taxRateBps: 900 } });
  });
});
