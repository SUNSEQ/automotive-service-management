import type { WorkOrderTotals } from '@asm/shared';

/** A single line may not exceed $1,000,000; an order total may not exceed 2,000,000,000 cents (INT4 safe). */
export const MAX_LINE_CENTS = 100_000_000;
export const MAX_ORDER_CENTS = 2_000_000_000;

/** Hours have at most 2 decimals; work in hundredths so floats never accumulate. Half-up. */
export function laborAmountCents(hours: number, rateCents: number): number {
  const hundredths = Math.round(hours * 100);
  return Math.floor((hundredths * rateCents + 50) / 100);
}

/** Quantities have at most 3 decimals; work in thousandths. Half-up. */
export function partAmountCents(quantity: number, unitPriceCents: number): number {
  const thousandths = Math.round(quantity * 1000);
  return Math.floor((thousandths * unitPriceCents + 500) / 1000);
}

/** Tax is rounded once, half-up, on the sum of taxable line amounts. */
export function computeTotals(
  lines: { kind: 'LABOR' | 'PART'; amountCents: number; taxable: boolean }[],
  taxRateBps: number,
): WorkOrderTotals {
  let laborCents = 0;
  let partsCents = 0;
  let taxableCents = 0;
  for (const line of lines) {
    if (line.kind === 'LABOR') laborCents += line.amountCents;
    else partsCents += line.amountCents;
    if (line.taxable) taxableCents += line.amountCents;
  }
  const taxCents = Math.floor((taxableCents * taxRateBps + 5000) / 10000);
  return {
    laborCents,
    partsCents,
    taxableCents,
    taxCents,
    totalCents: laborCents + partsCents + taxCents,
  };
}
