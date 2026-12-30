import type { Prisma } from '@prisma/client';
import type {
  Job,
  LaborLine,
  PartLine,
  SessionUser,
  WorkOrderDetail,
  WorkOrderStatus,
  WorkOrderSummary,
  WorkOrderTotals,
} from '@asm/shared';
import { computeTotals, laborAmountCents, partAmountCents } from './rules/money';

/** Display-only relations (names, codes, labels) read through Prisma per the module-boundary rule. */
export const workOrderInclude = {
  location: { select: { taxRateBps: true } },
  customer: { select: { firstName: true, lastName: true, companyName: true } },
  vehicle: { select: { year: true, make: true, model: true, licensePlate: true } },
  advisor: { select: { id: true, name: true } },
  jobs: {
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    include: {
      technician: { select: { id: true, name: true } },
      laborLines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
      partLines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
    },
  },
} satisfies Prisma.WorkOrderInclude;

export type WorkOrderRow = Prisma.WorkOrderGetPayload<{ include: typeof workOrderInclude }>;

/**
 * Task 6 replaces this with the shared rule in rules/status.ts.
 * No approved total recorded means there is nothing to exceed.
 */
function needsReapproval(
  status: WorkOrderStatus,
  totalCents: number,
  approvedTotalCents: number | null,
): boolean {
  return (
    (status === 'APPROVED' || status === 'IN_PROGRESS') &&
    approvedTotalCents !== null &&
    totalCents > approvedTotalCents
  );
}

function toLaborLine(line: WorkOrderRow['jobs'][number]['laborLines'][number]): LaborLine {
  const hours = Number(line.hours);
  return {
    id: line.id,
    description: line.description,
    hours,
    rateCents: line.rateCents,
    taxable: line.taxable,
    amountCents: laborAmountCents(hours, line.rateCents),
  };
}

function toPartLine(
  line: WorkOrderRow['jobs'][number]['partLines'][number],
  viewer: SessionUser,
): PartLine {
  const quantity = Number(line.quantity);
  const out: PartLine = {
    id: line.id,
    partNumber: line.partNumber,
    description: line.description,
    quantity,
    unitPriceCents: line.unitPriceCents,
    taxable: line.taxable,
    amountCents: partAmountCents(quantity, line.unitPriceCents),
  };
  if (viewer.role !== 'TECHNICIAN') out.unitCostCents = line.unitCostCents;
  return out;
}

function totalsOf(row: WorkOrderRow): WorkOrderTotals {
  const lines = row.jobs.flatMap((job) => [
    ...job.laborLines.map((l) => ({
      kind: 'LABOR' as const,
      amountCents: laborAmountCents(Number(l.hours), l.rateCents),
      taxable: l.taxable,
    })),
    ...job.partLines.map((p) => ({
      kind: 'PART' as const,
      amountCents: partAmountCents(Number(p.quantity), p.unitPriceCents),
      taxable: p.taxable,
    })),
  ]);
  return computeTotals(lines, row.location.taxRateBps);
}

function summaryOf(row: WorkOrderRow, totals: WorkOrderTotals): WorkOrderSummary {
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    locationId: row.locationId,
    customer: {
      id: row.customerId,
      name:
        `${row.customer.firstName} ${row.customer.lastName}` +
        (row.customer.companyName ? ` (${row.customer.companyName})` : ''),
    },
    vehicle: {
      id: row.vehicleId,
      label:
        `${row.vehicle.year} ${row.vehicle.make} ${row.vehicle.model}` +
        (row.vehicle.licensePlate ? ` \u00b7 ${row.vehicle.licensePlate}` : ''),
    },
    advisor: { id: row.advisor.id, name: row.advisor.name },
    promisedAt: row.promisedAt?.toISOString() ?? null,
    totalCents: totals.totalCents,
    needsReapproval: needsReapproval(row.status, totals.totalCents, row.approvedTotalCents),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toSummary(row: WorkOrderRow): WorkOrderSummary {
  return summaryOf(row, totalsOf(row));
}

export function toDetail(row: WorkOrderRow, viewer: SessionUser): WorkOrderDetail {
  const totals = totalsOf(row);
  const jobs: Job[] = row.jobs.map((job) => ({
    id: job.id,
    title: job.title,
    technician: job.technician ? { id: job.technician.id, name: job.technician.name } : null,
    cause: job.cause,
    correction: job.correction,
    sortOrder: job.sortOrder,
    laborLines: job.laborLines.map(toLaborLine),
    partLines: job.partLines.map((p) => toPartLine(p, viewer)),
  }));
  return {
    ...summaryOf(row, totals),
    version: row.version,
    mileageIn: row.mileageIn,
    complaint: row.complaint,
    completedAt: row.completedAt?.toISOString() ?? null,
    approvedTotalCents: row.approvedTotalCents,
    totals,
    jobs,
  };
}
