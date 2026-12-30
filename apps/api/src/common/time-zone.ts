/**
 * The shop's IANA time zone (APP_TIME_ZONE, default UTC). Dates printed on customer documents
 * use it, so an invoice issued at 6 pm local time is not dated tomorrow.
 */
export function parseAppTimeZone(raw: string | undefined): string {
  const zone = raw?.trim() || 'UTC';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: zone });
  } catch {
    throw new Error(`APP_TIME_ZONE must be an IANA time zone name, got "${zone}"`);
  }
  return zone;
}

/** Validated APP_TIME_ZONE; createApp calls this at startup so a bad value fails fast. */
export function appTimeZone(): string {
  return parseAppTimeZone(process.env.APP_TIME_ZONE);
}

/** `YYYY-MM-DD` for `date` as seen in `timeZone`. */
export function formatLocalDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}
