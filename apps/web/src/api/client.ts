import type { ApiError } from '@asm/shared';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly error: ApiError,
  ) {
    super(error.message);
    this.name = 'ApiRequestError';
  }
}

export async function api<T>(method: HttpMethod, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { 'X-Requested-With': 'asm' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'include',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (res.ok) {
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  let error: ApiError;
  try {
    const parsed: unknown = await res.json();
    // A null or non-object body (e.g. "null") is not an ApiError.
    if (typeof parsed !== 'object' || parsed === null) throw new Error('not an error body');
    error = parsed as ApiError;
  } catch {
    error = { code: 'INTERNAL_ERROR', message: res.statusText || 'Request failed' };
  }
  if (res.status === 401 && error.code === 'UNAUTHENTICATED') {
    window.dispatchEvent(new Event('asm:unauthenticated'));
  }
  if (res.status === 403 && error.code === 'PASSWORD_CHANGE_REQUIRED') {
    window.dispatchEvent(new Event('asm:password-change-required'));
  }
  throw new ApiRequestError(res.status, error);
}

/** Maps a 400 response's fieldErrors to Mantine form errors (first message per field). */
export function fieldErrorsFrom(err: unknown): Record<string, string> {
  if (!(err instanceof ApiRequestError) || !err.error.fieldErrors) return {};
  return Object.fromEntries(
    Object.entries(err.error.fieldErrors).map(([k, v]) => [k, v.join(', ')]),
  );
}

/**
 * Applies a failed submit to a form: maps fieldErrors onto known fields and, when none of
 * them is visible (or there are none), falls back to the server message at form level.
 * Non-API errors become a generic message. Never rethrows.
 */
export function applyServerError(
  err: unknown,
  fieldNames: readonly string[],
  setFieldErrors: (errors: Record<string, string>) => void,
  setFormError: (message: string) => void,
  /** Server field name -> form field name, when they differ. */
  aliases: Record<string, string> = {},
): void {
  if (!(err instanceof ApiRequestError)) {
    setFormError('Unable to reach the server');
    return;
  }
  const visible = Object.fromEntries(
    Object.entries(fieldErrorsFrom(err))
      .map(([k, v]): [string, string] => [aliases[k] ?? k, v])
      .filter(([k]) => fieldNames.includes(k)),
  );
  if (Object.keys(visible).length > 0) setFieldErrors(visible);
  else setFormError(err.error.message);
}
