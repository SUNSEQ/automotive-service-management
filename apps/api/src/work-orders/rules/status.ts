import type { WorkOrderStatus } from '@asm/shared';

/** Phase 2a transitions. COMPLETED to INVOICED and the void belong to 2b. */
const ALLOWED: Readonly<Record<string, readonly WorkOrderStatus[]>> = {
  ESTIMATE: ['APPROVED', 'CANCELLED'],
  APPROVED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
};

export function canTransition(from: WorkOrderStatus, to: WorkOrderStatus): boolean {
  return ALLOWED[from]?.includes(to) ?? false;
}

/** Empty when the order may be completed; otherwise human-readable reasons. */
export function completionProblems(jobs: { title?: string; lineCount: number }[]): string[] {
  if (jobs.length === 0) return ['Add at least one job'];
  return jobs
    .filter((job) => job.lineCount === 0)
    .map((job) => `Job "${job.title ?? ''}" has no lines`);
}

/** Derived, never stored. With no approved total recorded there is nothing to exceed. */
export function needsReapproval(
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
