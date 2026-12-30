import { describe, expect, test } from 'vitest';
import { formatLocalDate, parseAppTimeZone } from './time-zone';

describe('parseAppTimeZone', () => {
  test('defaults to UTC when unset or blank', () => {
    expect(parseAppTimeZone(undefined)).toBe('UTC');
    expect(parseAppTimeZone('  ')).toBe('UTC');
  });

  test('accepts an IANA zone name', () => {
    expect(parseAppTimeZone(' America/Los_Angeles ')).toBe('America/Los_Angeles');
  });

  test('rejects an unknown zone at startup', () => {
    expect(() => parseAppTimeZone('Mars/Olympus')).toThrow(/APP_TIME_ZONE/);
  });
});

describe('formatLocalDate', () => {
  test('formats YYYY-MM-DD in the given zone', () => {
    const d = new Date('2026-12-31T01:00:00Z');
    expect(formatLocalDate(d, 'America/Los_Angeles')).toBe('2026-12-30');
    expect(formatLocalDate(d, 'UTC')).toBe('2026-12-31');
  });
});
