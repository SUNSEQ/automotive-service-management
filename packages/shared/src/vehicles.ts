import { z } from 'zod';
import type { Timestamps } from './common.js';

export function normalizeVin(raw: string | null | undefined): string | null {
  const v = (raw ?? '').trim().toUpperCase();
  return v === '' ? null : v;
}

const vin = z
  .string()
  .nullish()
  .transform((raw) => normalizeVin(raw))
  .refine((v) => v === null || /^[A-HJ-NPR-Z0-9]{17}$/.test(v), {
    message: 'VIN must be 17 characters and cannot contain I, O or Q',
  });

export const VehicleInput = z.object({
  customerId: z.string().uuid(),
  vin,
  year: z
    .number()
    .int()
    .min(1900)
    .refine((y) => y <= new Date().getFullYear() + 1, { message: 'Year is too far in the future' }),
  make: z.string().trim().min(1),
  model: z.string().trim().min(1),
  trim: z.string().trim().optional(),
  licensePlate: z.string().trim().optional(),
  color: z.string().trim().optional(),
  lastMileage: z.number().int().min(0).optional(),
});
export type VehicleInput = z.infer<typeof VehicleInput>;

export type Vehicle = Timestamps & VehicleInput;
