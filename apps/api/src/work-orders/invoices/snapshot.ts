import type { InvoiceSnapshot, WorkOrderDetail } from '@asm/shared';

/**
 * Freezes everything an invoice shows. Pure. Line ids and part cost are dropped on purpose:
 * the snapshot is customer-facing and must never reveal unitCostCents.
 */
export function buildInvoiceSnapshot(
  detail: WorkOrderDetail,
  location: { name: string; address: string; phone: string; taxRateBps: number },
  customer: { address: string | null },
  vehicle: { vin: string | null },
): InvoiceSnapshot {
  return {
    location: {
      name: location.name,
      address: location.address,
      phone: location.phone,
      taxRateBps: location.taxRateBps,
    },
    customer: { name: detail.customer.name, address: customer.address },
    vehicle: { label: detail.vehicle.label, vin: vehicle.vin },
    workOrderNumber: detail.number,
    mileageIn: detail.mileageIn,
    complaint: detail.complaint,
    jobs: detail.jobs.map((job) => ({
      title: job.title,
      laborLines: job.laborLines.map((l) => ({
        description: l.description,
        hours: l.hours,
        rateCents: l.rateCents,
        taxable: l.taxable,
        amountCents: l.amountCents,
      })),
      partLines: job.partLines.map((p) => ({
        partNumber: p.partNumber,
        description: p.description,
        quantity: p.quantity,
        unitPriceCents: p.unitPriceCents,
        taxable: p.taxable,
        amountCents: p.amountCents,
      })),
    })),
  };
}
