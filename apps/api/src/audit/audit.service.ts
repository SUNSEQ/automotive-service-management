import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export type AuditEntry = {
  userId: string;
  entityType: string;
  entityId: string;
  action: 'CREATE' | 'UPDATE' | 'DELETE';
  before?: object;
  after?: object;
};

const SENSITIVE_KEYS = new Set(['passwordHash']);

function strip(obj: object | undefined): Record<string, unknown> | undefined {
  if (!obj) return undefined;
  return Object.fromEntries(Object.entries(obj).filter(([k]) => !SENSITIVE_KEYS.has(k)));
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

@Injectable()
export class AuditService {
  async record(tx: Prisma.TransactionClient, entry: AuditEntry): Promise<void> {
    let before = strip(entry.before);
    let after = strip(entry.after);
    if (entry.action === 'UPDATE' && before && after) {
      const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
      const changed = [...keys].filter((k) => !same(before?.[k], after?.[k]));
      before = Object.fromEntries(
        changed.filter((k) => k in (before ?? {})).map((k) => [k, before?.[k]]),
      );
      after = Object.fromEntries(
        changed.filter((k) => k in (after ?? {})).map((k) => [k, after?.[k]]),
      );
    }
    await tx.auditLog.create({
      data: {
        userId: entry.userId,
        entityType: entry.entityType,
        entityId: entry.entityId,
        action: entry.action,
        changes: { before: before ?? null, after: after ?? null } as Prisma.InputJsonValue,
      },
    });
  }
}
