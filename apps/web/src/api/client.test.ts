import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiRequestError } from './client';

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn().mockResolvedValue(
    new Response(status === 204 ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('api client', () => {
  beforeEach(() => vi.unstubAllGlobals());
  afterEach(() => vi.unstubAllGlobals());

  it('sends CSRF header, credentials include and JSON body', async () => {
    const fetchMock = mockFetch(200, { ok: true });
    const result = await api<{ ok: boolean }>('POST', '/customers', { name: 'x' });
    expect(result).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/customers');
    expect(init.credentials).toBe('include');
    expect(init.method).toBe('POST');
    expect(init.headers['X-Requested-With']).toBe('asm');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.body).toBe(JSON.stringify({ name: 'x' }));
  });

  it('throws ApiRequestError carrying the error code on 409', async () => {
    mockFetch(409, { code: 'EMAIL_TAKEN', message: 'taken' });
    const err = await api('POST', '/users', {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiRequestError);
    expect((err as ApiRequestError).status).toBe(409);
    expect((err as ApiRequestError).error.code).toBe('EMAIL_TAKEN');
  });

  it('dispatches asm:unauthenticated on 401', async () => {
    mockFetch(401, { code: 'UNAUTHENTICATED', message: 'no' });
    const handler = vi.fn();
    window.addEventListener('asm:unauthenticated', handler);
    await expect(api('GET', '/customers')).rejects.toBeInstanceOf(ApiRequestError);
    window.removeEventListener('asm:unauthenticated', handler);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('does not dispatch asm:unauthenticated for 401 INVALID_CREDENTIALS (login or change-password)', async () => {
    const handler = vi.fn();
    window.addEventListener('asm:unauthenticated', handler);
    for (const path of ['/auth/login', '/auth/change-password']) {
      mockFetch(401, { code: 'INVALID_CREDENTIALS', message: 'bad' });
      await expect(api('POST', path, {})).rejects.toBeInstanceOf(ApiRequestError);
    }
    window.removeEventListener('asm:unauthenticated', handler);
    expect(handler).not.toHaveBeenCalled();
  });

  it('dispatches asm:password-change-required on 403 PASSWORD_CHANGE_REQUIRED', async () => {
    mockFetch(403, { code: 'PASSWORD_CHANGE_REQUIRED', message: 'change it' });
    const handler = vi.fn();
    window.addEventListener('asm:password-change-required', handler);
    await expect(api('GET', '/customers')).rejects.toBeInstanceOf(ApiRequestError);
    window.removeEventListener('asm:password-change-required', handler);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('returns undefined on 204', async () => {
    mockFetch(204, null);
    expect(await api('POST', '/auth/logout')).toBeUndefined();
  });
});
