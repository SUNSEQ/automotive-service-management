import type { LoginInput, SessionUser } from '@asm/shared';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { api, ApiRequestError } from '../api/client';

export type AuthState = {
  /** false until the initial /auth/me check has finished. */
  ready: boolean;
  user: SessionUser | null;
  login(input: LoginInput): Promise<void>;
  logout(): Promise<void>;
  refresh(): Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [ready, setReady] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setUser(await api<SessionUser>('GET', '/auth/me'));
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) setUser(null);
      else throw err;
    }
  }, []);

  useEffect(() => {
    refresh()
      .catch(() => setUser(null))
      .finally(() => setReady(true));
  }, [refresh]);

  useEffect(() => {
    const onUnauth = () => {
      queryClient.clear();
      setUser(null);
    };
    window.addEventListener('asm:unauthenticated', onUnauth);
    return () => window.removeEventListener('asm:unauthenticated', onUnauth);
  }, [queryClient]);

  useEffect(() => {
    const onPwRequired = () => void refresh().catch(() => undefined);
    window.addEventListener('asm:password-change-required', onPwRequired);
    return () => window.removeEventListener('asm:password-change-required', onPwRequired);
  }, [refresh]);

  const login = useCallback(async (input: LoginInput) => {
    setUser(await api<SessionUser>('POST', '/auth/login', input));
  }, []);

  const logout = useCallback(async () => {
    try {
      await api<void>('POST', '/auth/logout');
    } finally {
      // Shared front-counter PCs: never show the previous user's cached data.
      queryClient.clear();
      setUser(null);
    }
  }, [queryClient]);

  const value = useMemo(
    () => ({ ready, user, login, logout, refresh }),
    [ready, user, login, logout, refresh],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
