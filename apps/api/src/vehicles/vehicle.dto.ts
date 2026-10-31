import type { Vehicle as VehicleRow } from '@prisma/client';
import type { Vehicle } from '@asm/shared';

export function toVehicleDto(row: VehicleRow): Vehicle {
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
