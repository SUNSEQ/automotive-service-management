import { z } from 'zod';
import { PageQuery } from './common.js';
import type { LaborLine, PartLine } from './work-orders.js';

const uuid = z.string().uuid();
const version = z.number().int().min(1);

export const PaymentMethod = z.enum(['CASH', 'CARD', 'CHECK', 'OTHER']);
export type PaymentMethod = z.infer<typeof PaymentMethod>;

/** Display labels for payment methods: web form, invoice panel and the customer PDF. */
export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  CARD: 'Card',
  CHECK: 'Check',
  OTHER: 'Other',
};

export const InvoiceStatus = z.enum(['UNPAID', 'PARTLY_PAID', 'PAID', 'VOID']);
export type InvoiceStatus = z.infer<typeof InvoiceStatus>;

export const InvoiceListStatus = z.enum([
  'OUTSTANDING',
  'UNPAID',
  'PARTLY_PAID',
  'PAID',
  'VOID',
  'ALL',
]);
export type InvoiceListStatus = z.infer<typeof InvoiceListStatus>;

export const IssueInvoiceInput = z.object({ version });
export type IssueInvoiceInput = z.infer<typeof IssueInvoiceInput>;

/** Earliest accepted date; also keeps year 0000 (which Postgres DATE rejects) out. */
const MIN_DATE = '1900-01-01';

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  if (value < MIN_DATE) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const reference = z
  .string()
  .trim()
  .max(100)
  .transform((v) => (v === '' ? undefined : v));

export const PaymentCreateInput = z.object({
  version,
  method: PaymentMethod,
  amountCents: z.number().int().min(1).max(100_000_000),
  reference: reference.optional(),
  receivedOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine(isCalendarDate, { message: 'Enter a valid date' }),
});
export type PaymentCreateInput = z.infer<typeof PaymentCreateInput>;

export const VoidInvoiceInput = z.object({
  version,
  reason: z.string().trim().min(1).max(500),
});
export type VoidInvoiceInput = z.infer<typeof VoidInvoiceInput>;

export const DeletePaymentInput = z.object({
  version,
  reason: z.string().trim().min(1).max(500),
});
export type DeletePaymentInput = z.infer<typeof DeletePaymentInput>;

export const InvoiceListQuery = PageQuery.extend({
  locationId: uuid,
  status: InvoiceListStatus.default('OUTSTANDING'),
});
export type InvoiceListQuery = z.infer<typeof InvoiceListQuery>;

export function invoiceStatus(i: {
  totalCents: number;
  paidCents: number;
  voided: boolean;
}): InvoiceStatus {
  if (i.voided) return 'VOID';
  if (i.paidCents >= i.totalCents) return 'PAID';
  if (i.paidCents > 0) return 'PARTLY_PAID';
  return 'UNPAID';
}

/** True iff receivedOn (YYYY-MM-DD) is no later than the UTC date of `now` plus one day. */
export function isReceivedOnAllowed(receivedOn: string, now: Date): boolean {
  const limit = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return receivedOn <= limit;
}

export type InvoiceSnapshot = {
  location: { name: string; address: string; phone: string; taxRateBps: number };
  customer: { name: string; address: string | null };
  vehicle: { label: string; vin: string | null };
  workOrderNumber: string;
  mileageIn: number;
  complaint: string;
  jobs: {
    title: string;
    laborLines: Omit<LaborLine, 'id'>[];
    partLines: Omit<PartLine, 'id' | 'unitCostCents'>[];
  }[];
};

export type Payment = {
  id: string;
  method: PaymentMethod;
  amountCents: number;
  reference: string | null;
  receivedOn: string;
  recordedBy: { id: string; name: string };
  createdAt: string;
};

export type Invoice = {
  id: string;
  number: string;
  issuedAt: string;
  issuedBy: { id: string; name: string };
  laborCents: number;
  partsCents: number;
  taxCents: number;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  status: InvoiceStatus;
  voidedAt: string | null;
  voidedBy: { id: string; name: string } | null;
  voidReason: string | null;
  snapshot: InvoiceSnapshot;
  payments: Payment[];
};

export type InvoiceSummary = {
  id: string;
  number: string;
  issuedAt: string;
  workOrder: { id: string; number: string };
  customerName: string;
  totalCents: number;
  balanceCents: number;
  status: InvoiceStatus;
};
