import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { VehiclesService } from '../src/vehicles/vehicles.service';
import { WorkOrdersService } from '../src/work-orders/work-orders.service';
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

type Agent = Awaited<ReturnType<TestApp['loginAs']>>;

async function fixture() {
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
type Fx = Awaited<ReturnType<typeof fixture>>;

const body = (f: Fx, over: Record<string, unknown> = {}) => ({
  locationId: f.A.id,
  customerId: f.customer.id,
  vehicleId: f.vehicle.id,
  mileageIn: 60000,
  complaint: 'Grinding noise',
  ...over,
});

async function createOrder(f: Fx, http: Agent = f.http.advisor, over = {}) {
  const res = await http.post('/api/work-orders').send(body(f, over));
  expect(res.status).toBe(201);
  return res.body as { id: string; version: number };
}

async function addJob(orderId: string, technicianId: string | null) {
  return t.prisma.workOrderJob.create({
    data: { workOrderId: orderId, title: 'Brakes', technicianId, sortOrder: 1 },
  });
}

describe('create', () => {
  test('advisor creates an order: number, status, version, advisor, totals, audit', async () => {
    const f = await fixture();
    const res = await f.http.advisor.post('/api/work-orders').send(body(f));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      number: 'DT-1001',
      status: 'ESTIMATE',
      version: 1,
      locationId: f.A.id,
      mileageIn: 60000,
      complaint: 'Grinding noise',
      advisor: { id: f.advisor.id },
      customer: { id: f.customer.id, name: 'Jane Smith' },
      vehicle: { id: f.vehicle.id, label: '2003 Honda Accord' },
      totalCents: 0,
      needsReapproval: false,
      approvedTotalCents: null,
      jobs: [],
    });
    expect(res.body.totals.totalCents).toBe(0);
    const second = await createOrder(f);
    expect((await f.http.advisor.get(`/api/work-orders/${second.id}`)).body.number).toBe('DT-1002');
    const audits = await t.prisma.auditLog.findMany({
      where: { entityType: 'WorkOrder', entityId: res.body.id },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0].action).toBe('CREATE');
  });

  test('mileageIn above lastMileage updates the vehicle; lower leaves it', async () => {
    const f = await fixture();
    await createOrder(f, f.http.advisor, { mileageIn: 40000 });
    expect(
      (await t.prisma.vehicle.findUniqueOrThrow({ where: { id: f.vehicle.id } })).lastMileage,
    ).toBe(50000);
    await createOrder(f, f.http.advisor, { mileageIn: 61000 });
    expect(
      (await t.prisma.vehicle.findUniqueOrThrow({ where: { id: f.vehicle.id } })).lastMileage,
    ).toBe(61000);
  });

  test('location outside scope is 404; unknown location is 404', async () => {
    const f = await fixture();
    const res = await f.http.advisor.post('/api/work-orders').send(body(f, { locationId: f.B.id }));
    expect(res.status).toBe(404);
    const missing = await f.http.admin
      .post('/api/work-orders')
      .send(body(f, { locationId: '3f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10' }));
    expect(missing.status).toBe(404);
  });

  test('vehicle of a different customer is 400 with fieldErrors.vehicleId', async () => {
    const f = await fixture();
    const other = await t.prisma.customer.create({
      data: { firstName: 'Bob', lastName: 'Jones', phone: '555-0102', phoneDigits: '5550102' },
    });
    const res = await f.http.advisor
      .post('/api/work-orders')
      .send(body(f, { customerId: other.id }));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.fieldErrors.vehicleId).toBeDefined();
    expect(await t.prisma.workOrder.count()).toBe(0);
  });

  test('inactive location is 409 LOCATION_INACTIVE', async () => {
    const f = await fixture();
    await t.prisma.location.update({ where: { id: f.A.id }, data: { active: false } });
    const res = await f.http.advisor.post('/api/work-orders').send(body(f));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('LOCATION_INACTIVE');
  });

  test('advisorId: ignored for advisors, honored for managers, technician rejected', async () => {
    const f = await fixture();
    const other = await t.createUser({ role: 'ADVISOR', locationIds: [f.A.id] });
    const asAdvisor = await f.http.advisor
      .post('/api/work-orders')
      .send(body(f, { advisorId: other.id }));
    expect(asAdvisor.status).toBe(201);
    expect(asAdvisor.body.advisor.id).toBe(f.advisor.id);
    const asManager = await f.http.manager
      .post('/api/work-orders')
      .send(body(f, { advisorId: other.id }));
    expect(asManager.status).toBe(201);
    expect(asManager.body.advisor.id).toBe(other.id);
    const tech = await f.http.manager
      .post('/api/work-orders')
      .send(body(f, { advisorId: f.t1.id }));
    expect(tech.status).toBe(400);
    expect(tech.body.fieldErrors.advisorId).toBeDefined();
  });

  test('technician cannot create (403)', async () => {
    const f = await fixture();
    expect((await f.http.t1.post('/api/work-orders').send(body(f))).status).toBe(403);
  });
});

describe('technician visibility', () => {
  test('sees an order only while a job is assigned to them, and never other locations', async () => {
    const f = await fixture();
    const order = await createOrder(f);
    // No job yet: nobody technician-side sees it.
    expect((await f.http.t1.get(`/api/work-orders/${order.id}`)).status).toBe(404);
    const job = await addJob(order.id, f.t1.id);

    expect((await f.http.t1.get(`/api/work-orders/${order.id}`)).status).toBe(200);
    const t1List = await f.http.t1.get('/api/work-orders');
    expect(t1List.body.items.map((o: { id: string }) => o.id)).toEqual([order.id]);

    expect((await f.http.t2.get(`/api/work-orders/${order.id}`)).status).toBe(404);
    expect((await f.http.t2.get('/api/work-orders')).body.items).toEqual([]);

    await t.prisma.workOrderJob.update({ where: { id: job.id }, data: { technicianId: f.t2.id } });
    expect((await f.http.t1.get(`/api/work-orders/${order.id}`)).status).toBe(404);
    expect((await f.http.t1.get('/api/work-orders')).body.items).toEqual([]);
    expect((await f.http.t2.get(`/api/work-orders/${order.id}`)).status).toBe(200);

    expect((await f.http.t3.get(`/api/work-orders/${order.id}`)).status).toBe(404);
    expect((await f.http.t3.get('/api/work-orders')).body.items).toEqual([]);
    expect((await f.http.t3.get(`/api/work-orders?locationId=${f.A.id}`)).body.total).toBe(0);
  });

  test('technicians never get unitCostCents; advisors do', async () => {
    const f = await fixture();
    const order = await createOrder(f);
    const job = await addJob(order.id, f.t1.id);
    await t.prisma.partLine.create({
      data: {
        jobId: job.id,
        description: 'Pads',
        quantity: 2,
        unitCostCents: 1500,
        unitPriceCents: 2500,
        taxable: true,
        sortOrder: 1,
      },
    });
    const tech = await f.http.t1.get(`/api/work-orders/${order.id}`);
    const adv = await f.http.advisor.get(`/api/work-orders/${order.id}`);
    expect(tech.status).toBe(200);
    expect(tech.body.jobs[0].partLines[0]).not.toHaveProperty('unitCostCents');
    expect(tech.body.jobs[0].partLines[0].unitPriceCents).toBe(2500);
    expect(adv.body.jobs[0].partLines[0].unitCostCents).toBe(1500);
    expect(adv.body.totals).toMatchObject({ partsCents: 5000, taxableCents: 5000, taxCents: 413 });
    expect(adv.body.totalCents).toBe(5413);
  });
});

describe('list and get', () => {
  test('filters by status and customerId; out-of-scope locationId is an empty page', async () => {
    const f = await fixture();
    const other = await t.prisma.customer.create({
      data: { firstName: 'Bob', lastName: 'Jones', phone: '555-0102', phoneDigits: '5550102' },
    });
    const otherVehicle = await t.prisma.vehicle.create({
      data: { customerId: other.id, year: 2010, make: 'Ford', model: 'F150' },
    });
    const o1 = await createOrder(f);
    const o2 = await createOrder(f, f.http.advisor, {
      customerId: other.id,
      vehicleId: otherVehicle.id,
    });
    await t.prisma.workOrder.update({ where: { id: o1.id }, data: { status: 'CANCELLED' } });

    const ids = (r: { body: { items: { id: string }[] } }) => r.body.items.map((o) => o.id);
    expect(ids(await f.http.advisor.get('/api/work-orders'))).toEqual([o2.id, o1.id]);
    expect(ids(await f.http.advisor.get('/api/work-orders?status=CANCELLED'))).toEqual([o1.id]);
    expect(ids(await f.http.advisor.get(`/api/work-orders?customerId=${other.id}`))).toEqual([
      o2.id,
    ]);
    const outside = await f.http.advisor.get(`/api/work-orders?locationId=${f.B.id}`);
    expect(outside.status).toBe(200);
    expect(outside.body).toMatchObject({ items: [], total: 0 });
    expect((await f.http.advisor.get('/api/work-orders?status=BOGUS')).status).toBe(400);
  });

  test('get of an unknown id is 404', async () => {
    const f = await fixture();
    const res = await f.http.advisor.get('/api/work-orders/3f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10');
    expect(res.status).toBe(404);
  });
});

describe('update header', () => {
  test('stale version is 409; current version updates, bumps, audits only the change', async () => {
    const f = await fixture();
    const order = await createOrder(f);
    const stale = await f.http.advisor
      .patch(`/api/work-orders/${order.id}`)
      .send({ version: 7, complaint: 'x' });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('STALE_VERSION');

    const ok = await f.http.advisor
      .patch(`/api/work-orders/${order.id}`)
      .send({ version: 1, complaint: 'Squealing noise' });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ version: 2, complaint: 'Squealing noise' });

    const audits = await t.prisma.auditLog.findMany({
      where: { entityType: 'WorkOrder', entityId: order.id, action: 'UPDATE' },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0].changes).toEqual({
      before: { complaint: 'Grinding noise' },
      after: { complaint: 'Squealing noise' },
    });
  });

  test('cancelled order is 409 WORK_ORDER_LOCKED and the version is not bumped', async () => {
    const f = await fixture();
    const order = await createOrder(f);
    await t.prisma.workOrder.update({ where: { id: order.id }, data: { status: 'CANCELLED' } });
    const res = await f.http.advisor
      .patch(`/api/work-orders/${order.id}`)
      .send({ version: 1, complaint: 'x' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('WORK_ORDER_LOCKED');
    expect((await t.prisma.workOrder.findUniqueOrThrow({ where: { id: order.id } })).version).toBe(
      1,
    );
  });

  test('technician cannot patch (403); out-of-scope order is 404', async () => {
    const f = await fixture();
    const order = await createOrder(f);
    expect(
      (await f.http.t1.patch(`/api/work-orders/${order.id}`).send({ version: 1, complaint: 'x' }))
        .status,
    ).toBe(403);
    const outsider = await t.createUser({ role: 'ADVISOR', locationIds: [f.B.id] });
    const res = await (
      await t.loginAs(outsider)
    )
      .patch(`/api/work-orders/${order.id}`)
      .send({ version: 1, complaint: 'x' });
    expect(res.status).toBe(404);
  });

  test('advisor reassignment validates the new advisor', async () => {
    const f = await fixture();
    const order = await createOrder(f);
    const bad = await f.http.manager
      .patch(`/api/work-orders/${order.id}`)
      .send({ version: 1, advisorId: f.t1.id });
    expect(bad.status).toBe(400);
    expect(bad.body.fieldErrors.advisorId).toBeDefined();
    const good = await f.http.manager
      .patch(`/api/work-orders/${order.id}`)
      .send({ version: 1, advisorId: f.manager.id });
    expect(good.status).toBe(200);
    expect(good.body.advisor.id).toBe(f.manager.id);
  });
});

describe('technicians lookup', () => {
  test('lists active technicians at the location; out-of-scope location is 404', async () => {
    const f = await fixture();
    await t.createUser({ role: 'TECHNICIAN', locationIds: [f.A.id], active: false });
    const res = await f.http.advisor.get(`/api/technicians?locationId=${f.A.id}`);
    expect(res.status).toBe(200);
    expect(res.body.map((o: { id: string }) => o.id).sort()).toEqual([f.t1.id, f.t2.id].sort());
    expect(Object.keys(res.body[0]).sort()).toEqual(['id', 'name']);
    expect((await f.http.advisor.get(`/api/technicians?locationId=${f.B.id}`)).status).toBe(404);
    expect((await f.http.t1.get(`/api/technicians?locationId=${f.A.id}`)).status).toBe(403);
  });
});

describe('labels', () => {
  test('customer name and vehicle label add company and plate only when present', async () => {
    const f = await fixture();
    const plain = await createOrder(f);
    const first = (await f.http.advisor.get(`/api/work-orders/${plain.id}`)).body;
    expect(first.customer.name).toBe('Jane Smith');
    expect(first.vehicle.label).toBe('2003 Honda Accord');

    const co = await t.prisma.customer.create({
      data: {
        firstName: 'Ann',
        lastName: 'Lee',
        companyName: 'Lee Plumbing',
        phone: '555-0103',
        phoneDigits: '5550103',
      },
    });
    const v = await t.prisma.vehicle.create({
      data: { customerId: co.id, year: 2015, make: 'Ford', model: 'F150', licensePlate: 'ABC123' },
    });
    const res = await f.http.advisor
      .post('/api/work-orders')
      .send(body(f, { customerId: co.id, vehicleId: v.id }));
    expect(res.status).toBe(201);
    expect(res.body.customer.name).toBe('Ann Lee (Lee Plumbing)');
    expect(res.body.vehicle.label).toBe('2015 Ford F150 \u00b7 ABC123');
    const list = await f.http.advisor.get(`/api/work-orders?customerId=${co.id}`);
    expect(list.body.items[0].vehicle.label).toBe('2015 Ford F150 \u00b7 ABC123');
  });
});

describe('recordMileage', () => {
  test('audits a Vehicle row only when the value changes; 0 on null is no change', async () => {
    const f = await fixture();
    const vehicles = t.app.get(VehiclesService);
    const actor = { id: f.advisor.id } as Parameters<VehiclesService['recordMileage']>[1];
    const record = (mileage: number, id = f.vehicle.id) =>
      t.prisma.$transaction((tx) => vehicles.recordMileage(tx, actor, id, mileage));
    const audits = (id = f.vehicle.id) =>
      t.prisma.auditLog.count({ where: { entityType: 'Vehicle', entityId: id } });

    await record(60000);
    expect(await audits()).toBe(1);
    await record(60000);
    await record(10);
    expect(await audits()).toBe(1);
    expect(
      (await t.prisma.vehicle.findUniqueOrThrow({ where: { id: f.vehicle.id } })).lastMileage,
    ).toBe(60000);

    const fresh = await t.prisma.vehicle.create({
      data: { customerId: f.customer.id, year: 2020, make: 'Kia', model: 'Soul' },
    });
    await record(0, fresh.id);
    expect(
      (await t.prisma.vehicle.findUniqueOrThrow({ where: { id: fresh.id } })).lastMileage,
    ).toBeNull();
    expect(await audits(fresh.id)).toBe(0);
  });
});

describe('guards', () => {
  test('PATCH ignores advisorId from an ADVISOR', async () => {
    const f = await fixture();
    const other = await t.createUser({ role: 'ADVISOR', locationIds: [f.A.id] });
    const order = await createOrder(f);
    const res = await f.http.advisor
      .patch(`/api/work-orders/${order.id}`)
      .send({ version: 1, advisorId: other.id });
    expect(res.status).toBe(200);
    expect(res.body.advisor.id).toBe(f.advisor.id);
  });

  test('lockForUpdate never reveals an invisible order to a technician (404, not 409)', async () => {
    const f = await fixture();
    const order = await createOrder(f);
    const svc = t.app.get(WorkOrdersService);
    const tech = {
      id: f.t1.id,
      role: 'TECHNICIAN',
      locationIds: [f.A.id],
    } as Parameters<WorkOrdersService['lockForUpdate']>[3];
    await expect(
      t.prisma.$transaction((tx) => svc.lockForUpdate(tx, order.id, 99, tech)),
    ).rejects.toMatchObject({ status: 404 });
    await addJob(order.id, f.t1.id);
    await expect(
      t.prisma.$transaction((tx) => svc.lockForUpdate(tx, order.id, 99, tech)),
    ).rejects.toMatchObject({ status: 409, code: 'STALE_VERSION' });
  });
});
