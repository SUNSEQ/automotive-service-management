import { z } from 'zod';
import type { Timestamps } from './common.js';

export const LocationInput = z.object({
  name: z.string().trim().min(1),
  code: z.string().regex(/^[A-Z]{2,4}$/),
  address: z.string().trim(),
  phone: z.string().trim(),
  taxRateBps: z.number().int().min(0).max(10000),
  laborRateCents: z.number().int().min(0),
  laborTaxable: z.boolean(),
  active: z.boolean(),
});
export type LocationInput = z.infer<typeof LocationInput>;

export type Location = Timestamps & LocationInput;
