import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { startTestApp } from './harness';

let t: Awaited<ReturnType<typeof startTestApp>>;

beforeAll(async () => {
  t = await startTestApp();
});
afterAll(async () => {
  await t?.stop();
});
beforeEach(async () => {
  await t.reset();
});

describe('login', () => {
  test('returns SessionUser and sets an HttpOnly SameSite=Lax asm_sid cookie', async () => {
    const u = await t.createUser({ role: 'MANAGER', email: 'm@example.com' });
    const res = await t
      .http()
      .post('/api/auth/login')
      .send({ email: u.email, password: u.password });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: u.id,
      name: expect.any(String),
      email: 'm@example.com',
      role: 'MANAGER',
      locationIds: [],
      mustChangePassword: false,
    });
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) =>
      c.startsWith('asm_sid='),
    );
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).not.toMatch(/Secure/i);
    const rows = await t.prisma.session.findMany({ where: { userId: u.id } });
    expect(rows).toHaveLength(1);
    expect(cookie).toContain(`asm_sid=${rows[0]!.id}`);
    expect(rows[0]!.id.length).toBeGreaterThanOrEqual(43);
  });

  test('normalizes email (trim, case)', async () => {
    const u = await t.createUser({ role: 'ADMIN', email: 'admin@example.com' });
    const res = await t
      .http()
      .post('/api/auth/login')
      .send({ email: '  ADMIN@Example.com ', password: u.password });
    expect(res.status).toBe(200);
  });

  test('wrong password, unknown email and inactive user give the same 401', async () => {
    const u = await t.createUser({ role: 'ADMIN', email: 'a@example.com' });
    const off = await t.createUser({ role: 'ADMIN', email: 'off@example.com', active: false });
    const bodies = [];
    for (const body of [
      { email: u.email, password: 'definitely wrong pw' },
      { email: 'nobody@example.com', password: 'definitely wrong pw' },
      { email: off.email, password: off.password },
    ]) {
      const res = await t.http().post('/api/auth/login').send(body);
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('INVALID_CREDENTIALS');
      bodies.push(res.body);
    }
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[2]).toEqual(bodies[0]);
  });

  test('6th bad attempt returns 429 RATE_LIMITED, even with the right password', async () => {
    const u = await t.createUser({ role: 'ADMIN', email: 'rl@example.com' });
    for (let i = 0; i < 5; i++) {
      const res = await t
        .http()
        .post('/api/auth/login')
        .send({ email: u.email, password: 'bad bad bad bad' });
      expect(res.status).toBe(401);
    }
    const res = await t
      .http()
      .post('/api/auth/login')
      .send({ email: u.email, password: u.password });
    expect(res.status).toBe(429);
    expect(res.body.code).toBe('RATE_LIMITED');
  });
});

test('parallel bad logins cannot bypass the email limit', async () => {
  const u = await t.createUser({ role: 'ADMIN', email: 'par@example.com' });
  const results = await Promise.all(
    Array.from({ length: 10 }, () =>
      t.http().post('/api/auth/login').send({ email: u.email, password: 'bad bad bad bad' }),
    ),
  );
  expect(results.filter((r) => r.status === 429).length).toBeGreaterThanOrEqual(5);
  expect(results.filter((r) => r.status === 401).length).toBeLessThanOrEqual(5);
});

describe('session', () => {
  test('me without cookie returns 401 UNAUTHENTICATED', async () => {
    const res = await t.http().get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  test('me with an unknown session id returns 401', async () => {
    const res = await t.http().get('/api/auth/me').set('Cookie', 'asm_sid=bogus');
    expect(res.status).toBe(401);
  });

  test('idle session older than 12h returns 401 and the row is deleted', async () => {
    const u = await t.createUser({ role: 'ADVISOR' });
    const agent = await t.loginAs(u);
    await t.prisma.session.updateMany({
      where: { userId: u.id },
      data: { lastSeenAt: new Date(Date.now() - (12 * 60 + 1) * 60_000) },
    });
    const res = await agent.get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
    expect(await t.prisma.session.count({ where: { userId: u.id } })).toBe(0);
  });

  test('activity slides lastSeenAt forward', async () => {
    const u = await t.createUser({ role: 'ADVISOR' });
    const agent = await t.loginAs(u);
    const old = new Date(Date.now() - 6 * 3600_000);
    await t.prisma.session.updateMany({ where: { userId: u.id }, data: { lastSeenAt: old } });
    expect((await agent.get('/api/auth/me')).status).toBe(200);
    const row = await t.prisma.session.findFirstOrThrow({ where: { userId: u.id } });
    expect(row.lastSeenAt.getTime()).toBeGreaterThan(old.getTime() + 5 * 3600_000);
  });

  test('deactivated user with a live session is rejected and session removed', async () => {
    const u = await t.createUser({ role: 'ADVISOR' });
    const agent = await t.loginAs(u);
    await t.prisma.user.update({ where: { id: u.id }, data: { active: false } });
    expect((await agent.get('/api/auth/me')).status).toBe(401);
    expect(await t.prisma.session.count({ where: { userId: u.id } })).toBe(0);
  });

  test('me returns locationIds', async () => {
    const loc = await t.prisma.location.create({
      data: { name: 'L', code: 'L1', address: 'a', phone: 'p', taxRateBps: 0, laborRateCents: 0 },
    });
    const u = await t.createUser({ role: 'ADVISOR', locationIds: [loc.id] });
    const res = await (await t.loginAs(u)).get('/api/auth/me');
    expect(res.body.locationIds).toEqual([loc.id]);
  });

  test('logout deletes the session and clears the cookie; me is then 401', async () => {
    const u = await t.createUser({ role: 'ADVISOR' });
    const agent = await t.loginAs(u);
    const out = await agent.post('/api/auth/logout');
    expect(out.status).toBe(204);
    expect(JSON.stringify(out.headers['set-cookie'])).toMatch(/asm_sid=;/);
    expect(await t.prisma.session.count({ where: { userId: u.id } })).toBe(0);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  test('health stays public', async () => {
    expect((await t.http().get('/api/health')).status).toBe(200);
  });
});

describe('password change', () => {
  test('mustChangePassword blocks other routes until changed', async () => {
    const u = await t.createUser({ role: 'ADVISOR', mustChangePassword: true });
    const agent = await t.loginAs(u);
    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.mustChangePassword).toBe(true);
    const blocked = await agent.get('/api/__test/guarded');
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const ch = await agent
      .post('/api/auth/change-password')
      .send({ currentPassword: u.password, newPassword: 'a brand new password' });
    expect(ch.status).toBe(204);
    expect((await agent.get('/api/__test/guarded')).status).toBe(200);
    expect((await agent.get('/api/auth/me')).body.mustChangePassword).toBe(false);
  });

  test('guarded route requires auth', async () => {
    const res = await t.http().get('/api/__test/guarded');
    expect(res.status).toBe(401);
  });

  test('wrong current password returns 401 INVALID_CREDENTIALS', async () => {
    const u = await t.createUser({ role: 'ADVISOR' });
    const agent = await t.loginAs(u);
    const res = await agent
      .post('/api/auth/change-password')
      .send({ currentPassword: 'not my password!', newPassword: 'a brand new password' });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
  });

  test('new password equal to the current one returns 400 and keeps mustChangePassword', async () => {
    const u = await t.createUser({ role: 'ADVISOR', mustChangePassword: true });
    const agent = await t.loginAs(u);
    const res = await agent
      .post('/api/auth/change-password')
      .send({ currentPassword: u.password, newPassword: u.password });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.fieldErrors.newPassword).toBeDefined();
    expect((await agent.get('/api/auth/me')).body.mustChangePassword).toBe(true);
  });

  test('11-char new password returns 400 VALIDATION_FAILED', async () => {
    const u = await t.createUser({ role: 'ADVISOR' });
    const agent = await t.loginAs(u);
    const res = await agent
      .post('/api/auth/change-password')
      .send({ currentPassword: u.password, newPassword: 'elevenchars' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });

  test('change deletes other sessions, keeps current, and new password works', async () => {
    const u = await t.createUser({ role: 'ADVISOR' });
    const a = await t.loginAs(u);
    const b = await t.loginAs(u);
    const res = await a
      .post('/api/auth/change-password')
      .send({ currentPassword: u.password, newPassword: 'a brand new password' });
    expect(res.status).toBe(204);
    expect((await b.get('/api/auth/me')).status).toBe(401);
    expect((await a.get('/api/auth/me')).status).toBe(200);
    const relog = await t
      .http()
      .post('/api/auth/login')
      .send({ email: u.email, password: 'a brand new password' });
    expect(relog.status).toBe(200);
  });
});
