import { z } from 'zod';
import { PageQuery } from './common.js';
import type { Invoice } from './invoices.js';

export const WorkOrderStatus = z.enum([
  'ESTIMATE',
  'APPROVED',
  'IN_PROGRESS',
  'COMPLETED',
  'INVOICED',
  'CANCELLED',
]);
export type WorkOrderStatus = z.infer<typeof WorkOrderStatus>;

const uuid = z.string().uuid();
const version = z.number().int().min(1);
const isoDateTime = z.string().datetime({ offset: true });

function atMostDecimals(value: number, decimals: number): boolean {
  const scale = 10 ** decimals;
  const rounded = Math.round(value * scale);
  // Must be representable at the stored precision (nonzero) and match the input.
  return rounded >= 1 && Math.abs(value * scale - rounded) < 1e-6;
}

const hours = z
  .number()
  .positive()
  .max(999.99)
  .refine((v) => atMostDecimals(v, 2), { message: 'Hours can have at most 2 decimals' });
const quantity = z
  .number()
  .positive()
  .max(99999.999)
  .refine((v) => atMostDecimals(v, 3), { message: 'Quantity can have at most 3 decimals' });
const cents = z.number().int().min(0).max(10_000_000);

const mileageIn = z.number().int().min(0).max(9_999_999);
const complaint = z.string().trim().min(1).max(2000);

export const WorkOrderCreateInput = z.object({
  locationId: uuid,
  customerId: uuid,
  vehicleId: uuid,
  mileageIn,
  complaint,
  promisedAt: isoDateTime.nullish(),
  advisorId: uuid.optional(),
});
export type WorkOrderCreateInput = z.infer<typeof WorkOrderCreateInput>;

export const WorkOrderUpdateInput = z.object({
  version,
  mileageIn: mileageIn.optional(),
  complaint: complaint.optional(),
  promisedAt: isoDateTime.nullish(),
  advisorId: uuid.optional(),
});
export type WorkOrderUpdateInput = z.infer<typeof WorkOrderUpdateInput>;

export const WorkOrderListQuery = PageQuery.extend({
  locationId: uuid.optional(),
  status: WorkOrderStatus.optional(),
  customerId: uuid.optional(),
});
export type WorkOrderListQuery = z.infer<typeof WorkOrderListQuery>;

export const TechniciansQuery = z.object({ locationId: uuid });
export type TechniciansQuery = z.infer<typeof TechniciansQuery>;

export const AdvisorsQuery = z.object({ locationId: uuid });
export type AdvisorsQuery = z.infer<typeof AdvisorsQuery>;

const jobFields = z.object({
  title: z.string().trim().min(1).max(200),
  technicianId: uuid.nullish(),
  cause: z.string().max(2000).optional(),
  correction: z.string().max(2000).optional(),
});
export const JobCreateInput = jobFields.extend({ version });
export type JobCreateInput = z.infer<typeof JobCreateInput>;
export const JobUpdateInput = jobFields.partial().extend({ version });
export type JobUpdateInput = z.infer<typeof JobUpdateInput>;

const laborFields = z.object({
  description: z.string().trim().min(1).max(200),
  hours,
  rateCents: cents.optional(),
  taxable: z.boolean().optional(),
});
export const LaborLineCreateInput = laborFields.extend({ version });
export type LaborLineCreateInput = z.infer<typeof LaborLineCreateInput>;
export const LaborLineUpdateInput = laborFields.partial().extend({ version });
export type LaborLineUpdateInput = z.infer<typeof LaborLineUpdateInput>;

const partNumber = z
  .string()
  .trim()
  .max(50)
  .transform((v) => (v === '' ? undefined : v));

const partFields = z.object({
  partNumber: partNumber.optional(),
  description: z.string().trim().min(1).max(200),
  quantity,
  unitCostCents: cents,
  unitPriceCents: cents,
  taxable: z.boolean().optional(),
});
export const PartLineCreateInput = partFields.extend({ version });
export type PartLineCreateInput = z.infer<typeof PartLineCreateInput>;
// On update, null clears the part number; blank or absent means no change.
export const PartLineUpdateInput = partFields
  .partial()
  .extend({ version, partNumber: partNumber.nullable().optional() });
export type PartLineUpdateInput = z.infer<typeof PartLineUpdateInput>;

export const VersionQuery = z.object({ version: z.coerce.number().int().min(1) });
export type VersionQuery = z.infer<typeof VersionQuery>;

/**
 * `to: 'INVOICED'` is always refused (409 INVALID_TRANSITION): only POST /work-orders/:id/invoices
 * invoices an order. `to: 'IN_PROGRESS'` on a COMPLETED order is the reopen.
 */
export const TransitionInput = z.object({ version, to: WorkOrderStatus });
export type TransitionInput = z.infer<typeof TransitionInput>;

export const ApproveChangesInput = z.object({ version });
export type ApproveChangesInput = z.infer<typeof ApproveChangesInput>;

export type WorkOrderTotals = {
  laborCents: number;
  partsCents: number;
  taxableCents: number;
  taxCents: number;
  totalCents: number;
};

export type LaborLine = {
  id: string;
  description: string;
  hours: number;
  rateCents: number;
  taxable: boolean;
  amountCents: number;
};

export type PartLine = {
  id: string;
  partNumber: string | null;
  description: string;
  quantity: number;
  unitCostCents?: number;
  unitPriceCents: number;
  taxable: boolean;
  amountCents: number;
};

export type Job = {
  id: string;
  title: string;
  technician: { id: string; name: string } | null;
  cause: string | null;
  correction: string | null;
  sortOrder: number;
  laborLines: LaborLine[];
  partLines: PartLine[];
};

export type WorkOrderSummary = {
  id: string;
  number: string;
  status: WorkOrderStatus;
  locationId: string;
  customer: { id: string; name: string };
  vehicle: { id: string; label: string };
  advisor: { id: string; name: string };
  promisedAt: string | null;
  totalCents: number;
  needsReapproval: boolean;
  updatedAt: string;
};

export type WorkOrderDetail = WorkOrderSummary & {
  version: number;
  mileageIn: number;
  complaint: string;
  completedAt: string | null;
  approvedTotalCents: number | null;
  totals: WorkOrderTotals;
  jobs: Job[];
  invoices: Invoice[];
};

export type TechnicianOption = { id: string; name: string };
export type AdvisorOption = { id: string; name: string };
