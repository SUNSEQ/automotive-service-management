import { z } from 'zod';
import { PageQuery, type Timestamps } from './common.js';

export const CustomerInput = z.object({
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
  companyName: z.string().trim().optional(),
  phone: z.string().trim().min(1),
  email: z.string().trim().toLowerCase().email().optional(),
  address: z.string().trim().optional(),
  notes: z.string().optional(),
});
export type CustomerInput = z.infer<typeof CustomerInput>;

export const CustomerSearchQuery = PageQuery.extend({ q: z.string().trim().default('') });
export type CustomerSearchQuery = z.infer<typeof CustomerSearchQuery>;

export type Customer = Timestamps & CustomerInput;
