import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { AuditService } from '../src/audit/audit.service';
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

describe('roles', () => {
  test('admin-only route: 403 for ADVISOR, 200 for ADMIN, 401 anonymous', async () => {
    const advisor = await t.loginAs(await t.createUser({ role: 'ADVISOR' }));
    const res = await advisor.get('/api/__test/admin-only');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
    const admin = await t.loginAs(await t.createUser({ role: 'ADMIN' }));
    expect((await admin.get('/api/__test/admin-only')).status).toBe(200);
    expect((await t.http().get('/api/__test/admin-only')).status).toBe(401);
  });

  test('route without @Roles allows any authenticated user', async () => {
    const tech = await t.loginAs(await t.createUser({ role: 'TECHNICIAN' }));
    expect((await tech.get('/api/__test/guarded')).status).toBe(200);
  });
});

describe('audit', () => {
  const run = (entry: Parameters<AuditService['record']>[1]) =>
    t.prisma.$transaction((tx) => t.app.get(AuditService).record(tx, entry));

  test('UPDATE stores only changed keys', async () => {
    const u = await t.createUser({ role: 'ADMIN' });
    await run({
      userId: u.id,
      entityType: 'Customer',
      entityId: 'e1',
      action: 'UPDATE',
      before: { name: 'A', phone: '1' },
      after: { name: 'B', phone: '1' },
    });
    const row = await t.prisma.auditLog.findFirstOrThrow({ where: { entityId: 'e1' } });
    expect(row.action).toBe('UPDATE');
    expect(row.changes).toEqual({ before: { name: 'A' }, after: { name: 'B' } });
  });

  test('passwordHash is never stored', async () => {
    const u = await t.createUser({ role: 'ADMIN' });
    await run({
      userId: u.id,
      entityType: 'User',
      entityId: 'e2',
      action: 'UPDATE',
      before: { passwordHash: 'old', name: 'A' },
      after: { passwordHash: 'new', name: 'B' },
    });
    await run({
      userId: u.id,
      entityType: 'User',
      entityId: 'e3',
      action: 'CREATE',
      after: { passwordHash: 'secret', name: 'C' },
    });
    const rows = await t.prisma.auditLog.findMany();
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows.map((r) => r.changes))).not.toContain('passwordHash');
  });

  test('change-password writes an audit row without passwordHash', async () => {
    const u = await t.createUser({ role: 'ADVISOR', mustChangePassword: true });
    const agent = await t.loginAs(u);
    const res = await agent
      .post('/api/auth/change-password')
      .send({ currentPassword: u.password, newPassword: 'a brand new password' });
    expect(res.status).toBe(204);
    const row = await t.prisma.auditLog.findFirstOrThrow({
      where: { entityType: 'User', entityId: u.id, action: 'UPDATE' },
    });
    expect(row.userId).toBe(u.id);
    expect(row.changes).toEqual({
      before: { mustChangePassword: true },
      after: { mustChangePassword: false, passwordChanged: true },
    });
    expect(JSON.stringify(row.changes)).not.toContain('passwordHash');
  });
});
