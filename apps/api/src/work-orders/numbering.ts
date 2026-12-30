import type { Prisma } from '@prisma/client';

export type NumberKind = 'WORK_ORDER' | 'INVOICE';

/**
 * Allocates the next per-location sequence number (first value 1001) in a single
 * atomic upsert. Concurrent callers serialize on the counter row lock until the
 * surrounding transaction ends, so numbers are unique and gapless on commit
 * (a rolled-back transaction releases its number).
 *
 * Relies on the default READ COMMITTED isolation; under REPEATABLE READ or
 * SERIALIZABLE, concurrent upserts raise serialization errors. The row lock is
 * held until the caller's transaction ends, so allocate as late in the create
 * transaction as practical.
 */
export async function allocateNumber(
  tx: Prisma.TransactionClient,
  locationId: string,
  kind: NumberKind,
): Promise<number> {
  const rows = await tx.$queryRaw<{ value: number | bigint }[]>`
    INSERT INTO "LocationCounter" ("locationId", kind, next) VALUES (${locationId}::uuid, ${kind}, 1002)
    ON CONFLICT ("locationId", kind) DO UPDATE SET next = "LocationCounter".next + 1, "updatedAt" = now()
    RETURNING next - 1 AS value`;
  return Number(rows[0].value);
}
