/** Parses a non-negative decimal with at most 2 fraction digits into hundredths, using string math. */
function toHundredths(value: string | number): number | null {
  const s = String(value).trim();
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

/** "8.25" -> 825 basis points. Null when not a valid percentage (max 2 decimals). */
export function percentToBps(value: string | number): number | null {
  return toHundredths(value);
}

/** "125.50" -> 12550 cents. Null when not a valid amount (max 2 decimals). */
export function dollarsToCents(value: string | number): number | null {
  return toHundredths(value);
}

function fromHundredths(n: number, fixed: boolean): string {
  const whole = Math.floor(n / 100);
  const frac = String(n % 100).padStart(2, '0');
  if (fixed) return `${whole}.${frac}`;
  const trimmed = frac.replace(/0+$/, '');
  return trimmed ? `${whole}.${trimmed}` : String(whole);
}

export function bpsToPercentString(bps: number): string {
  return fromHundredths(bps, false);
}

export function centsToDollarString(cents: number): string {
  return fromHundredths(cents, true);
}

export function formatCurrency(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}
