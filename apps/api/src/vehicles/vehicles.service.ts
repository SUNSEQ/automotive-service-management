import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Vehicle as VehicleRow } from '@prisma/client';
import type { SessionUser, Vehicle, VehicleInput } from '@asm/shared';
import { AuditService } from '../audit/audit.service';
import { AppError, conflict, notFound } from '../common/app-errors';
import { PrismaService } from '../prisma/prisma.service';
import { toVehicleDto } from './vehicle.dto';

const AUDIT_ENTITY = 'Vehicle';

const toDto = toVehicleDto;

function auditView(row: VehicleRow): Omit<Vehicle, 'id' | 'createdAt' | 'updatedAt'> {
  const dto: Partial<Vehicle> = toDto(row);
  delete dto.id;
  delete dto.createdAt;
  delete dto.updatedAt;
  return dto as Omit<Vehicle, 'createdAt' | 'updatedAt' | 'id'>;
}

/** Uppercase, strip all whitespace; empty becomes null. */
const normalizePlate = (s: string | undefined): string | null =>
  s ? s.replace(/\s+/g, '').toUpperCase() || null : null;

function fields(input: VehicleInput): Prisma.VehicleUncheckedCreateInput {
  return {
    customerId: input.customerId,
    vin: input.vin ?? null,
    year: input.year,
    make: input.make,
    model: input.model,
    trim: input.trim ?? null,
    licensePlate: normalizePlate(input.licensePlate),
    color: input.color ?? null,
    lastMileage: input.lastMileage ?? null,
  };
}

const unknownCustomer = (): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Customer not found', {
    customerId: ['Customer does not exist'],
  });

function mapWriteError(err: unknown): unknown {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      const target = err.meta?.target;
      const onVin = Array.isArray(target)
        ? target.includes('vin')
        : typeof target === 'string' && target.includes('vin');
      if (onVin) return conflict('VIN_TAKEN', 'A vehicle with this VIN already exists');
    }
    // Customer deleted between the existence check and the write.
    if (err.code === 'P2003') return unknownCustomer();
  }
  return err;
}

@Injectable()
export class VehiclesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(id: string): Promise<Vehicle> {
    const row = await this.prisma.vehicle.findUnique({ where: { id } });
    if (!row) throw notFound();
    return toDto(row);
  }

  async findOwner(id: string): Promise<{ customerId: string } | null> {
    return this.prisma.vehicle.findUnique({ where: { id }, select: { customerId: true } });
  }

  /** VIN for invoice snapshots. */
  async findVin(
    id: string,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<{ vin: string | null } | null> {
    return db.vehicle.findUnique({ where: { id }, select: { vin: true } });
  }

  /**
   * Raises lastMileage to `mileage` if higher; audits only when the value changes.
   * The raise is one conditional UPDATE, so concurrent writers can never lower it.
   * A mileage of 0 (or less) is "no information" and never changes a null lastMileage.
   */
  async recordMileage(
    tx: Prisma.TransactionClient,
    actor: SessionUser,
    vehicleId: string,
    mileage: number,
  ): Promise<void> {
    if (mileage <= 0) return;
    const before = await tx.vehicle.findUnique({
      where: { id: vehicleId },
      select: { lastMileage: true },
    });
    if (!before) throw notFound();
    const { count } = await tx.vehicle.updateMany({
      where: { id: vehicleId, OR: [{ lastMileage: null }, { lastMileage: { lt: mileage } }] },
      data: { lastMileage: mileage },
    });
    if (count !== 1) return;
    await this.audit.record(tx, {
      userId: actor.id,
      entityType: AUDIT_ENTITY,
      entityId: vehicleId,
      action: 'UPDATE',
      before: { lastMileage: before.lastMileage },
      after: { lastMileage: mileage },
    });
  }

  async create(actor: SessionUser, input: VehicleInput): Promise<Vehicle> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.assertCustomer(tx, input.customerId);
        const created = await tx.vehicle.create({ data: fields(input) });
        await this.audit.record(tx, {
          userId: actor.id,
          entityType: AUDIT_ENTITY,
          entityId: created.id,
          action: 'CREATE',
          after: auditView(created),
        });
        return toDto(created);
      });
    } catch (err) {
      throw mapWriteError(err);
    }
  }

  async update(actor: SessionUser, id: string, input: VehicleInput): Promise<Vehicle> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const before = await tx.vehicle.findUnique({ where: { id } });
        if (!before) throw notFound();
        await this.assertCustomer(tx, input.customerId);
        const updated = await tx.vehicle.update({ where: { id }, data: fields(input) });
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
    } catch (err) {
      throw mapWriteError(err);
    }
  }

  private async assertCustomer(tx: Prisma.TransactionClient, customerId: string): Promise<void> {
    const found = await tx.customer.findUnique({ where: { id: customerId }, select: { id: true } });
    if (!found) throw unknownCustomer();
  }
}
