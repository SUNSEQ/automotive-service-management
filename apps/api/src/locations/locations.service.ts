import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Location as LocationRow } from '@prisma/client';
import type { Location, LocationInput, SessionUser } from '@asm/shared';
import { AuditService } from '../audit/audit.service';
import { assertInScope, locationWhere, scopeFor } from '../auth/location-scope';
import { conflict, notFound } from '../common/app-errors';
import { isUuid } from '../common/uuid-param.pipe';
import { PrismaService } from '../prisma/prisma.service';

const AUDIT_ENTITY = 'Location';

function toDto(row: LocationRow): Location {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    address: row.address,
    phone: row.phone,
    taxRateBps: row.taxRateBps,
    laborRateCents: row.laborRateCents,
    laborTaxable: row.laborTaxable,
    active: row.active,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** The audited fields of a row (no timestamps). */
function auditView(row: LocationRow): Omit<Location, 'createdAt' | 'updatedAt'> {
  const dto: Partial<Location> = toDto(row);
  delete dto.createdAt;
  delete dto.updatedAt;
  return dto as Omit<Location, 'createdAt' | 'updatedAt'>;
}

function mapWriteError(err: unknown): unknown {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    const target = err.meta?.target;
    const onCode = Array.isArray(target)
      ? target.includes('code')
      : typeof target === 'string' && target.includes('code');
    if (!onCode) return err;
    return conflict('LOCATION_CODE_TAKEN', 'A location with this code already exists');
  }
  return err;
}

@Injectable()
export class LocationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(user: SessionUser): Promise<Location[]> {
    const rows = await this.prisma.location.findMany({
      where: locationWhere(scopeFor(user), 'id'),
      orderBy: { name: 'asc' },
    });
    return rows.map(toDto);
  }

  async get(user: SessionUser, id: string): Promise<Location> {
    assertInScope(scopeFor(user), id);
    const row = await this.prisma.location.findUnique({ where: { id } });
    if (!row) throw notFound();
    return toDto(row);
  }

  async create(user: SessionUser, input: LocationInput): Promise<Location> {
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const created = await tx.location.create({ data: input });
        await this.audit.record(tx, {
          userId: user.id,
          entityType: AUDIT_ENTITY,
          entityId: created.id,
          action: 'CREATE',
          after: auditView(created),
        });
        return created;
      });
      return toDto(row);
    } catch (err) {
      throw mapWriteError(err);
    }
  }

  // Scope is not asserted: the route is ADMIN-only and admins have all-location scope.
  // Copy this with assertInScope for any non-admin route.
  async update(user: SessionUser, id: string, input: LocationInput): Promise<Location> {
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const before = await tx.location.findUnique({ where: { id } });
        if (!before) throw notFound();
        const updated = await tx.location.update({ where: { id }, data: input });
        await this.audit.record(tx, {
          userId: user.id,
          entityType: AUDIT_ENTITY,
          entityId: id,
          action: 'UPDATE',
          before: auditView(before),
          after: auditView(updated),
        });
        return updated;
      });
      return toDto(row);
    } catch (err) {
      throw mapWriteError(err);
    }
  }

  /** Snapshot used by work orders; no scope applied (the caller asserts scope). */
  async findForWorkOrder(
    id: string,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<{
    id: string;
    code: string;
    name: string;
    address: string;
    phone: string;
    active: boolean;
    taxRateBps: number;
    laborRateCents: number;
    laborTaxable: boolean;
  } | null> {
    return db.location.findUnique({
      where: { id },
      select: {
        id: true,
        code: true,
        name: true,
        address: true,
        phone: true,
        active: true,
        taxRateBps: true,
        laborRateCents: true,
        laborTaxable: true,
      },
    });
  }

  /** True when every id refers to an existing location; malformed ids yield false. */
  async exists(ids: string[]): Promise<boolean> {
    if (!ids.every(isUuid)) return false;
    const unique = [...new Set(ids)];
    const count = await this.prisma.location.count({ where: { id: { in: unique } } });
    return count === unique.length;
  }
}
