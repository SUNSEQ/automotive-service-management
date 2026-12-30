import type { Prisma } from '@prisma/client';
import { invoiceStatus } from '@asm/shared';
import type { Invoice, InvoiceSnapshot, Payment } from '@asm/shared';

export const invoiceInclude = {
  issuedBy: { select: { id: true, name: true } },
  voidedBy: { select: { id: true, name: true } },
  payments: {
    orderBy: [{ receivedOn: 'asc' }, { createdAt: 'asc' }],
    include: { recordedBy: { select: { id: true, name: true } } },
  },
} satisfies Prisma.InvoiceInclude;

export type InvoiceRow = Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>;

function toPayment(p: InvoiceRow['payments'][number]): Payment {
  return {
    id: p.id,
    method: p.method,
    amountCents: p.amountCents,
    reference: p.reference,
    // receivedOn is a DATE column: Prisma returns UTC midnight, so the UTC parts are the date.
    receivedOn: p.receivedOn.toISOString().slice(0, 10),
    recordedBy: { id: p.recordedBy.id, name: p.recordedBy.name },
    createdAt: p.createdAt.toISOString(),
  };
}

export function toInvoice(row: InvoiceRow): Invoice {
  const voided = row.voidedAt !== null;
  return {
    id: row.id,
    number: row.number,
    issuedAt: row.issuedAt.toISOString(),
    issuedBy: { id: row.issuedBy.id, name: row.issuedBy.name },
    laborCents: row.laborCents,
    partsCents: row.partsCents,
    taxCents: row.taxCents,
    totalCents: row.totalCents,
    paidCents: row.paidCents,
    balanceCents: voided ? 0 : row.totalCents - row.paidCents,
    status: invoiceStatus({ totalCents: row.totalCents, paidCents: row.paidCents, voided }),
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidedBy: row.voidedBy ? { id: row.voidedBy.id, name: row.voidedBy.name } : null,
    voidReason: row.voidReason,
    snapshot: row.snapshot as unknown as InvoiceSnapshot,
    payments: row.payments.map(toPayment),
  };
}
