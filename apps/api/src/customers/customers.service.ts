import { Injectable } from '@nestjs/common';
import type { Prisma, Customer as CustomerRow, Vehicle as VehicleRow } from '@prisma/client';
import type {
  Customer,
  CustomerInput,
  CustomerSearchQuery,
  Page,
  SessionUser,
  Vehicle,
} from '@asm/shared';
import { AuditService } from '../audit/audit.service';
import { notFound } from '../common/app-errors';
import { PrismaService } from '../prisma/prisma.service';

const AUDIT_ENTITY = 'Customer';

export type CustomerListItem = Customer & { vehicleCount: number };
export type CustomerDetail = Customer & { vehicles: Vehicle[] };

/** Prisma does not escape LIKE wildcards in contains/ILIKE; do it so % and _ match literally. */
const escapeLike = (s: string): string => s.replace(/[\\%_]/g, '\\$&');
const digitsOf = (s: string): string => s.replace(/\D/g, '');

function toDto(row: CustomerRow): Customer {
  return {
    id: row.id,
    firstName: row.firstName,
    lastName: row.lastName,
    companyName: row.companyName ?? undefined,
    phone: row.phone,
    email: row.email ?? undefined,
    address: row.address ?? undefined,
    notes: row.notes ?? undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function vehicleDto(row: VehicleRow): Vehicle {
  return {
    id: row.id,
    customerId: row.customerId,
    vin: row.vin,
    year: row.year,
    make: row.make,
    model: row.model,
    trim: row.trim ?? undefined,
    licensePlate: row.licensePlate ?? undefined,
    color: row.color ?? undefined,
    lastMileage: row.lastMileage ?? undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function auditView(row: CustomerRow): Omit<Customer, 'id' | 'createdAt' | 'updatedAt'> {
  const dto: Partial<Customer> = toDto(row);
  delete dto.id;
  delete dto.createdAt;
  delete dto.updatedAt;
  return dto as Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>;
}

function fields(input: CustomerInput): Prisma.CustomerCreateInput {
  return {
    firstName: input.firstName,
    lastName: input.lastName,
    companyName: input.companyName ?? null,
    phone: input.phone,
    phoneDigits: digitsOf(input.phone),
    email: input.email ?? null,
    address: input.address ?? null,
    notes: input.notes ?? null,
  };
}

function searchWhere(q: string): Prisma.CustomerWhereInput {
  if (!q) return {};
  const has = (v: string) => ({ contains: escapeLike(v), mode: 'insensitive' as const });
  const or: Prisma.CustomerWhereInput[] = [
    { firstName: has(q) },
    { lastName: has(q) },
    { companyName: has(q) },
    { email: has(q) },
    { vehicles: { some: { licensePlate: has(q) } } },
    { vehicles: { some: { vin: has(q) } } },
  ];
  // "first last" (either order): every word must hit the first or last name.
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length > 1) {
    or.push({ AND: words.map((w) => ({ OR: [{ firstName: has(w) }, { lastName: has(w) }] })) });
  }
  const digits = digitsOf(q);
  if (digits) or.push({ phoneDigits: { contains: digits } });
  return { OR: or };
}

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: CustomerSearchQuery): Promise<Page<CustomerListItem>> {
    const where = searchWhere(query.q);
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.customer.count({ where }),
      this.prisma.customer.findMany({
        where,
        include: { _count: { select: { vehicles: true } } },
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return {
      items: rows.map((r) => ({ ...toDto(r), vehicleCount: r._count.vehicles })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async get(id: string): Promise<CustomerDetail> {
    const row = await this.prisma.customer.findUnique({
      where: { id },
      include: { vehicles: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
    });
    if (!row) throw notFound();
    return { ...toDto(row), vehicles: row.vehicles.map(vehicleDto) };
  }

  create(actor: SessionUser, input: CustomerInput): Promise<Customer> {
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.customer.create({ data: fields(input) });
      await this.audit.record(tx, {
        userId: actor.id,
        entityType: AUDIT_ENTITY,
        entityId: created.id,
        action: 'CREATE',
        after: auditView(created),
      });
      return toDto(created);
    });
  }

  update(actor: SessionUser, id: string, input: CustomerInput): Promise<Customer> {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.customer.findUnique({ where: { id } });
      if (!before) throw notFound();
      const updated = await tx.customer.update({ where: { id }, data: fields(input) });
      await this.audit.record(tx, {
        userId: actor.id,
        entityType: AUDIT_ENTITY,
        entityId: id,
        action: 'UPDATE',
        before: auditView(before),
        after: auditView(updated),
      });
      return toDto(updated);
    });
  }
}
