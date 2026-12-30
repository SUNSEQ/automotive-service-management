import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { allocateNumber } from '../src/work-orders/numbering';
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

let seq = 0;
async function makeLocation(): Promise<string> {
  seq += 1;
  const loc = await t.prisma.location.create({
    data: {
      name: `Shop ${seq}`,
      code: `N${seq}`,
      address: '1 Main St',
      phone: '555-0100',
      taxRateBps: 800,
      laborRateCents: 9500,
    },
  });
  return loc.id;
}

describe('allocateNumber', () => {
  test('sequential calls return 1001 then 1002', async () => {
    const a = await makeLocation();
    const first = await t.prisma.$transaction((tx) => allocateNumber(tx, a, 'WORK_ORDER'));
    const second = await t.prisma.$transaction((tx) => allocateNumber(tx, a, 'WORK_ORDER'));
    expect([first, second]).toEqual([1001, 1002]);
  });

  test('each location has its own sequence', async () => {
    const a = await makeLocation();
    const b = await makeLocation();
    await t.prisma.$transaction((tx) => allocateNumber(tx, a, 'WORK_ORDER'));
    const firstForB = await t.prisma.$transaction((tx) => allocateNumber(tx, b, 'WORK_ORDER'));
    expect(firstForB).toBe(1001);
  });

  test('INVOICE counter is independent of WORK_ORDER', async () => {
    const a = await makeLocation();
    await t.prisma.$transaction((tx) => allocateNumber(tx, a, 'WORK_ORDER'));
    await t.prisma.$transaction((tx) => allocateNumber(tx, a, 'WORK_ORDER'));
    const invoice = await t.prisma.$transaction((tx) => allocateNumber(tx, a, 'INVOICE'));
    expect(invoice).toBe(1001);
  });

  test('ten concurrent allocations yield exactly 1001..1010', async () => {
    const a = await makeLocation();
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        t.prisma.$transaction(async (tx) => {
          const n = await allocateNumber(tx, a, 'WORK_ORDER');
          await tx.$executeRaw`SELECT pg_sleep(0.05)`; // hold the row lock so the others queue
          return n;
        }),
      ),
    );
    const counter = await t.prisma.locationCounter.findUniqueOrThrow({
      where: { locationId_kind: { locationId: a, kind: 'WORK_ORDER' } },
    });
    expect(counter.next).toBe(1011);
    expect([...results].sort((x, y) => x - y)).toEqual(
      Array.from({ length: 10 }, (_, i) => 1001 + i),
    );
  });

  test('a rolled-back transaction does not consume a number', async () => {
    const a = await makeLocation();
    await expect(
      t.prisma.$transaction(async (tx) => {
        await allocateNumber(tx, a, 'WORK_ORDER');
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');
    const n = await t.prisma.$transaction((tx) => allocateNumber(tx, a, 'WORK_ORDER'));
    expect(n).toBe(1001);
  });
});
