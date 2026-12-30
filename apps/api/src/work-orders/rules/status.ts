import type { WorkOrderStatus } from '@asm/shared';

/**
 * Transitions through the transitions route. COMPLETED to IN_PROGRESS is the reopen.
 * INVOICED is never reachable here: only the invoice issue and void code change it.
 */
const ALLOWED: Readonly<Record<string, readonly WorkOrderStatus[]>> = {
  ESTIMATE: ['APPROVED', 'CANCELLED'],
  APPROVED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: ['IN_PROGRESS'],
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
