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

describe('class-level @Roles', () => {
  test('class roles apply to a handler without its own @Roles', async () => {
    const advisor = await t.loginAs(await t.createUser({ role: 'ADVISOR' }));
    const denied = await advisor.get('/api/__test/class-roles/a');
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('FORBIDDEN');
    const manager = await t.loginAs(await t.createUser({ role: 'MANAGER' }));
    expect((await manager.get('/api/__test/class-roles/a')).status).toBe(200);
  });

  test('method-level @Roles overrides the class', async () => {
    const manager = await t.loginAs(await t.createUser({ role: 'MANAGER' }));
    expect((await manager.get('/api/__test/class-roles/b')).status).toBe(403);
    const admin = await t.loginAs(await t.createUser({ role: 'ADMIN' }));
    expect((await admin.get('/api/__test/class-roles/b')).status).toBe(200);
  });
});

describe('empty location scope', () => {
  test('a MANAGER with no locations lists none and gets 404 for an existing one', async () => {
    const loc = await t.prisma.location.create({
      data: {
        name: 'Alpha',
        code: 'AAA',
        address: '1 Main St',
        phone: '555-0100',
        taxRateBps: 800,
        laborRateCents: 12000,
        laborTaxable: false,
        active: true,
      },
    });
    const manager = await t.loginAs(await t.createUser({ role: 'MANAGER', locationIds: [] }));
    const list = await manager.get('/api/locations');
    expect(list.status).toBe(200);
    expect(list.body).toEqual([]);
    expect((await manager.get(`/api/locations/${loc.id}`)).status).toBe(404);
  });
});
