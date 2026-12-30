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

async function location(code: string): Promise<string> {
  const l = await t.prisma.location.create({
    data: {
      name: `Shop ${code}`,
      code,
      address: '1 Main St',
      phone: '555-0100',
      taxRateBps: 800,
      laborRateCents: 12000,
      laborTaxable: false,
    },
  });
  return l.id;
}

const newUser = (over: Record<string, unknown> = {}) => ({
  name: 'Ann Advisor',
  email: 'advisor@shop.com',
  role: 'ADVISOR',
  locationIds: [] as string[],
  temporaryPassword: 'a-long-temp-password',
  ...over,
});

async function admin() {
  const u = await t.createUser({ role: 'ADMIN' });
  return { u, http: await t.loginAs(u) };
}

describe('users', () => {
  test('create returns user without password fields and mustChangePassword true', async () => {
    const { http } = await admin();
    const loc = await location('AAA');
    const res = await http.post('/api/users').send(newUser({ locationIds: [loc] }));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      email: 'advisor@shop.com',
      role: 'ADVISOR',
      active: true,
      mustChangePassword: true,
      locationIds: [loc],
    });
    expect(JSON.stringify(res.body)).not.toMatch(/argon2|passwordhash/i);
    expect(res.body).not.toHaveProperty('passwordHash');
    expect(res.body).not.toHaveProperty('temporaryPassword');
    const got = await http.get(`/api/users/${res.body.id}`);
    expect(got.status).toBe(200);
    expect(got.body.locationIds).toEqual([loc]);
  });

  test('duplicate email differing in case -> 409 EMAIL_TAKEN', async () => {
    const { http } = await admin();
    await http.post('/api/users').send(newUser()).expect(201);
    const res = await http.post('/api/users').send(newUser({ email: 'Advisor@Shop.com' }));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('EMAIL_TAKEN');
  });

  test('unknown location id -> 400 VALIDATION_FAILED on locationIds', async () => {
    const { http } = await admin();
    const res = await http
      .post('/api/users')
      .send(newUser({ locationIds: ['3f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10'] }));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.fieldErrors.locationIds).toBeDefined();
  });

  test('non-admin is forbidden', async () => {
    const mgr = await t.loginAs(await t.createUser({ role: 'MANAGER' }));
    expect((await mgr.get('/api/users')).status).toBe(403);
    expect((await mgr.post('/api/users').send(newUser())).status).toBe(403);
  });

  test('list paginates and searches name/email case-insensitively', async () => {
    const { http } = await admin();
    await http.post('/api/users').send(newUser({ name: 'Zed Zebra', email: 'zed@x.com' }));
    await http.post('/api/users').send(newUser({ name: 'Amy', email: 'amy@x.com' }));
    const res = await http.get('/api/users').query({ q: 'ZEBRA' });
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0].email).toBe('zed@x.com');
    const byEmail = await http.get('/api/users').query({ q: 'AMY@X' });
    expect(byEmail.body.items).toHaveLength(1);
    const paged = await http.get('/api/users').query({ page: 2, pageSize: 1 });
    expect(paged.body).toMatchObject({ total: 3, page: 2, pageSize: 1 });
    expect(paged.body.items).toHaveLength(1);
  });

  test('unknown or malformed id -> 404', async () => {
    const { http } = await admin();
    expect((await http.get('/api/users/3f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10')).status).toBe(404);
    expect((await http.get('/api/users/nope')).status).toBe(404);
  });

  test('patch replaces locations and updates fields', async () => {
    const { http } = await admin();
    const a = await location('AAA');
    const b = await location('BBB');
    const created = await http.post('/api/users').send(newUser({ locationIds: [a] }));
    const res = await http
      .patch(`/api/users/${created.body.id}`)
      .send({ locationIds: [b], name: 'New Name' });
    expect(res.status).toBe(200);
    expect(res.body.locationIds).toEqual([b]);
    expect(res.body.name).toBe('New Name');
    const bad = await http
      .patch(`/api/users/${created.body.id}`)
      .send({ locationIds: ['3f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10'] });
    expect(bad.status).toBe(400);
  });

  test('patch email to an existing one -> 409 EMAIL_TAKEN', async () => {
    const { http } = await admin();
    await http.post('/api/users').send(newUser({ email: 'one@x.com' }));
    const two = await http.post('/api/users').send(newUser({ email: 'two@x.com' }));
    const res = await http.patch(`/api/users/${two.body.id}`).send({ email: 'ONE@x.com' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('EMAIL_TAKEN');
  });

  test('deactivating a logged-in advisor kills their session', async () => {
    const { http } = await admin();
    const adv = await t.createUser({ role: 'ADVISOR' });
    const advHttp = await t.loginAs(adv);
    expect((await advHttp.get('/api/auth/me')).status).toBe(200);
    const res = await http.patch(`/api/users/${adv.id}`).send({ active: false });
    expect(res.status).toBe(200);
    expect(res.body.active).toBe(false);
    expect((await advHttp.get('/api/auth/me')).status).toBe(401);
    expect(await t.prisma.session.count({ where: { userId: adv.id } })).toBe(0);
  });

  test('admin cannot deactivate or demote self, even with another admin', async () => {
    const { u: a, http } = await admin();
    await t.createUser({ role: 'ADMIN' });
    for (const body of [{ active: false }, { role: 'MANAGER' }]) {
      const res = await http.patch(`/api/users/${a.id}`).send(body);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('LAST_ADMIN');
    }
    expect(
      (await http.patch(`/api/users/${a.id}`).send({ role: 'ADMIN', name: 'Me' })).status,
    ).toBe(200);
  });

  test('admin A can deactivate or demote admin B', async () => {
    const { http } = await admin();
    const b = await t.createUser({ role: 'ADMIN' });
    expect((await http.patch(`/api/users/${b.id}`).send({ role: 'MANAGER' })).status).toBe(200);
    const c = await t.createUser({ role: 'ADMIN' });
    expect((await http.patch(`/api/users/${c.id}`).send({ active: false })).status).toBe(200);
  });

  test('reset-password forces change on next login and kills sessions', async () => {
    const { http } = await admin();
    const adv = await t.createUser({ role: 'ADVISOR' });
    const advHttp = await t.loginAs(adv);
    const res = await http
      .post(`/api/users/${adv.id}/reset-password`)
      .send({ temporaryPassword: 'another-long-temp-pw' });
    expect(res.status).toBe(204);
    expect((await advHttp.get('/api/auth/me')).status).toBe(401);
    const login = await t
      .http()
      .post('/api/auth/login')
      .send({ email: adv.email, password: 'another-long-temp-pw' });
    expect(login.status).toBe(200);
    expect(login.body.mustChangePassword).toBe(true);
    const short = await http
      .post(`/api/users/${adv.id}/reset-password`)
      .send({ temporaryPassword: 'short' });
    expect(short.status).toBe(400);
  });

  test('create and update write audit rows without passwordHash', async () => {
    const { http } = await admin();
    const created = await http.post('/api/users').send(newUser());
    await http.patch(`/api/users/${created.body.id}`).send({ name: 'Renamed' });
    await http
      .post(`/api/users/${created.body.id}/reset-password`)
      .send({ temporaryPassword: 'another-long-temp-pw' });
    const rows = await t.prisma.auditLog.findMany({
      where: { entityType: 'User', entityId: created.body.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(rows.map((r) => r.action)).toEqual(['CREATE', 'UPDATE', 'UPDATE']);
    expect(JSON.stringify(rows.map((r) => r.changes))).not.toMatch(/passwordHash|argon2|temp/i);
    // the reset row is never empty, even when mustChangePassword was already true
    expect(rows[2].changes).toMatchObject({ after: { passwordReset: true } });
  });

  test('user search treats % and _ literally', async () => {
    const { http } = await admin();
    await t.createUser({ role: 'ADVISOR', email: 'pct%user@x.com' });
    await t.createUser({ role: 'ADVISOR', email: 'plain@x.com' });
    const pct = await http.get('/api/users').query({ q: '%' });
    expect(pct.body.items.map((u: { email: string }) => u.email)).toEqual(['pct%user@x.com']);
    const us = await http.get('/api/users').query({ q: 'n_u' });
    expect(us.body.total).toBe(0);
  });
});
