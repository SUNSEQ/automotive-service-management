import { expect, test, vi } from 'vitest';
import { AuthService } from './auth.service';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';

function setup() {
  const deleteMany = vi.fn();
  const prisma = { session: { deleteMany } } as unknown as PrismaService;
  return { svc: new AuthService(prisma, {} as AuditService), deleteMany };
}

test('logout without a session id throws 401 and deletes nothing', async () => {
  const { svc, deleteMany } = setup();
  await expect(svc.logout(undefined)).rejects.toMatchObject({
    status: 401,
    code: 'UNAUTHENTICATED',
  });
  expect(deleteMany).not.toHaveBeenCalled();
});
test('changePassword without a session id throws 401 and deletes nothing', async () => {
  const { svc, deleteMany } = setup();
  await expect(svc.changePassword('u', undefined, 'a', 'b')).rejects.toMatchObject({
    status: 401,
  });
  expect(deleteMany).not.toHaveBeenCalled();
});
