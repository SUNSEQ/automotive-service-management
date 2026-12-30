import { describe, expect, test } from 'vitest';
import { bpsToPercentString, centsToDollarString, dollarsToCents, percentToBps } from './money';

describe('money conversions', () => {
  test('percentToBps rounds without float error', () => {
    expect(percentToBps(8.25)).toBe(825);
    expect(percentToBps(8.29)).toBe(829);
    expect(percentToBps('0')).toBe(0);
    expect(percentToBps('100')).toBe(10000);
  });
  test('dollarsToCents rounds without float error', () => {
    expect(dollarsToCents(125.5)).toBe(12550);
    expect(dollarsToCents('1.15')).toBe(115);
    expect(dollarsToCents('0.29')).toBe(29);
  });
  test('rejects invalid input', () => {
    expect(percentToBps('abc')).toBeNull();
    expect(percentToBps('8.255')).toBeNull();
    expect(percentToBps('-1')).toBeNull();
    expect(dollarsToCents('')).toBeNull();
    expect(dollarsToCents('1.234')).toBeNull();
  });
  test('formatters', () => {
    expect(bpsToPercentString(825)).toBe('8.25');
    expect(bpsToPercentString(800)).toBe('8');
    expect(centsToDollarString(12550)).toBe('125.50');
  });
});
