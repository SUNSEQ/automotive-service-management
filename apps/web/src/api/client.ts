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
    error = (await res.json()) as ApiError;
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
