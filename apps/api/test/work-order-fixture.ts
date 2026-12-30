import type { TestApp } from './harness';

export async function makeFixture(t: TestApp) {
  const A = await t.prisma.location.create({
    data: {
      name: 'Downtown',
      code: 'DT',
      address: '1 Main',
      phone: '555-0100',
      taxRateBps: 825,
      laborRateCents: 9500,
      laborTaxable: false,
    },
  });
  const B = await t.prisma.location.create({
    data: {
      name: 'Uptown',
      code: 'UT',
      address: '2 Main',
      phone: '555-0200',
      taxRateBps: 700,
      laborRateCents: 9000,
      laborTaxable: false,
    },
  });
  const advisor = await t.createUser({ role: 'ADVISOR', locationIds: [A.id] });
  const manager = await t.createUser({ role: 'MANAGER', locationIds: [A.id] });
  const admin = await t.createUser({ role: 'ADMIN' });
  const t1 = await t.createUser({ role: 'TECHNICIAN', locationIds: [A.id] });
  const t2 = await t.createUser({ role: 'TECHNICIAN', locationIds: [A.id] });
  const t3 = await t.createUser({ role: 'TECHNICIAN', locationIds: [B.id] });
  const http = {
    advisor: await t.loginAs(advisor),
    manager: await t.loginAs(manager),
    admin: await t.loginAs(admin),
    t1: await t.loginAs(t1),
    t2: await t.loginAs(t2),
    t3: await t.loginAs(t3),
  };
  const customer = await t.prisma.customer.create({
    data: { firstName: 'Jane', lastName: 'Smith', phone: '555-0101', phoneDigits: '5550101' },
  });
  const vehicle = await t.prisma.vehicle.create({
    data: {
      customerId: customer.id,
      year: 2003,
      make: 'Honda',
      model: 'Accord',
      lastMileage: 50000,
    },
  });
  return { A, B, advisor, manager, admin, t1, t2, t3, http, customer, vehicle };
}
export type Fx = Awaited<ReturnType<typeof makeFixture>>;

export const body = (f: Fx, over: Record<string, unknown> = {}) => ({
  locationId: f.A.id,
  customerId: f.customer.id,
  vehicleId: f.vehicle.id,
  mileageIn: 60000,
  complaint: 'Grinding noise',
  ...over,
});
