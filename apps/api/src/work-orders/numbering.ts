import type { Prisma } from '@prisma/client';

export type NumberKind = 'WORK_ORDER' | 'INVOICE';

/**
 * Allocates the next per-location sequence number (first value 1001) in a single
 * atomic upsert. Concurrent callers serialize on the counter row lock until the
 * surrounding transaction ends, so numbers are unique and gapless on commit.
 */
export async function allocateNumber(
  tx: Prisma.TransactionClient,
  locationId: string,
  kind: NumberKind,
): Promise<number> {
  const rows = await tx.$queryRaw<{ value: number | bigint }[]>`
    INSERT INTO "LocationCounter" ("locationId", kind, next) VALUES (${locationId}::uuid, ${kind}, 1002)
    ON CONFLICT ("locationId", kind) DO UPDATE SET next = "LocationCounter".next + 1
    RETURNING next - 1 AS value`;
  return Number(rows[0].value);
}
