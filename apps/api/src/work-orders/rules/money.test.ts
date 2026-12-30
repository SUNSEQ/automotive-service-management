import { describe, expect, test } from 'vitest';
import { computeTotals, laborAmountCents, partAmountCents } from './money';

describe('money rules', () => {
  test('laborAmountCents rounds half-up', () => {
    expect(laborAmountCents(1.5, 9500)).toBe(14250);
    expect(laborAmountCents(0.01, 50)).toBe(1);
    expect(laborAmountCents(0.01, 49)).toBe(0);
  });

  test('partAmountCents rounds half-up', () => {
    expect(partAmountCents(0.333, 1299)).toBe(433);
    expect(partAmountCents(2, 2499)).toBe(4998);
  });

  test('computeTotals sums lines and taxes taxable total', () => {
    expect(
      computeTotals(
        [
          { kind: 'LABOR', amountCents: 14250, taxable: false },
          { kind: 'PART', amountCents: 433, taxable: true },
          { kind: 'PART', amountCents: 4998, taxable: true },
        ],
        825,
      ),
    ).toEqual({
      laborCents: 14250,
      partsCents: 5431,
      taxableCents: 5431,
      taxCents: 448,
      totalCents: 20129,
    });
    expect(computeTotals([], 825)).toEqual({
      laborCents: 0,
      partsCents: 0,
      taxableCents: 0,
      taxCents: 0,
      totalCents: 0,
    });
  });

  test('tax is rounded once on the sum, not per line', () => {
    const lines = [1, 1, 1].map((a) => ({
      kind: 'PART' as const,
      amountCents: a,
      taxable: true,
    }));
    expect(computeTotals(lines, 5000).taxCents).toBe(2);
  });
});
