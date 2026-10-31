import type { ZodError } from 'zod';

/** Optional string inputs arrive from forms as ''; schemas expect them absent. */
export function blankToUndefined(s: string): string | undefined {
  return s.trim() === '' ? undefined : s;
}

/** First message per top-level field, in Mantine form error shape. */
export function firstZodErrors(error: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? '');
    if (key && !(key in out)) out[key] = issue.message;
  }
  return out;
}
