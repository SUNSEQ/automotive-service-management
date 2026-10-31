import { Prisma } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { seed } from '../prisma/seed';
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

async function makeCustomer() {
  return t.prisma.customer.create({
    data: { firstName: 'Ada', lastName: 'Lovelace', phone: '555-0100', phoneDigits: '5550100' },
  });
}
const vehicleBase = { year: 2020, make: 'Toyota', model: 'Corolla' };

test('two vehicles with null VIN are allowed', async () => {
  const c = await makeCustomer();
  await t.prisma.vehicle.create({ data: { ...vehicleBase, customerId: c.id, vin: null } });
  await t.prisma.vehicle.create({ data: { ...vehicleBase, customerId: c.id, vin: null } });
  expect(await t.prisma.vehicle.count()).toBe(2);
});

test('duplicate VIN throws P2002', async () => {
  const c = await makeCustomer();
  const vin = '1HGCM82633A004352';
  await t.prisma.vehicle.create({ data: { ...vehicleBase, customerId: c.id, vin } });
  const err = await t.prisma.vehicle
    .create({ data: { ...vehicleBase, customerId: c.id, vin } })
    .catch((e: unknown) => e);
  expect(err).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
  expect((err as Prisma.PrismaClientKnownRequestError).code).toBe('P2002');
});

test('seed run twice creates exactly one admin, one location and one link', async () => {
  const env = {
    SEED_ADMIN_EMAIL: 'Admin@Example.com',
    SEED_ADMIN_PASSWORD: 'ChangeMe-Admin-1',
    SEED_LOCATION_NAME: 'Main',
    SEED_LOCATION_CODE: 'MN',
  };
  await seed(t.prisma, env);
  await seed(t.prisma, env);
  const users = await t.prisma.user.findMany();
  expect(users).toHaveLength(1);
  expect(users[0]).toMatchObject({
    email: 'admin@example.com',
    role: 'ADMIN',
    mustChangePassword: true,
    active: true,
  });
  expect(users[0].passwordHash).toMatch(/^\$argon2id\$/);
  expect(await t.prisma.location.count()).toBe(1);
  expect(await t.prisma.userLocation.count()).toBe(1);
});

test('seed fails clearly when env is missing', async () => {
  await expect(seed(t.prisma, {})).rejects.toThrow(/SEED_ADMIN_EMAIL/);
});
