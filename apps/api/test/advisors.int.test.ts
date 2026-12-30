import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { startTestApp, type TestApp } from './harness';
import { makeFixture } from './work-order-fixture';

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

describe('GET /api/advisors', () => {
  test('active admin, manager and advisor users with access, sorted by name', async () => {
    const f = await makeFixture(t);
    const inactive = await t.createUser({ role: 'ADVISOR', locationIds: [f.A.id], active: false });
    const elsewhere = await t.createUser({ role: 'ADVISOR', locationIds: [f.B.id] });
    const inactiveAdmin = await t.createUser({ role: 'ADMIN', active: false });
    // ADMIN scope is "all locations" (scopeFor), so an admin with no assignment still has access.
    const expected = await t.prisma.user.findMany({
      where: { id: { in: [f.advisor.id, f.manager.id, f.admin.id] } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    for (const who of ['admin', 'manager'] as const) {
      const res = await f.http[who].get(`/api/advisors?locationId=${f.A.id}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual(expected);
      const got = res.body.map((o: { id: string }) => o.id);
      for (const x of [f.t1, inactive, elsewhere, inactiveAdmin]) expect(got).not.toContain(x.id);
    }
  });

  test('an advisor gets 403', async () => {
    const f = await makeFixture(t);
    expect((await f.http.advisor.get(`/api/advisors?locationId=${f.A.id}`)).status).toBe(403);
  });

  test('a manager asking for another location gets 404', async () => {
    const f = await makeFixture(t);
    expect((await f.http.manager.get(`/api/advisors?locationId=${f.B.id}`)).status).toBe(404);
  });
});
