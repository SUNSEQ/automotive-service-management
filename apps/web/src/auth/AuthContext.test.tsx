import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { AuthProvider, useAuth } from './AuthContext';

const session = {
  id: 'u1',
  name: 'Ada',
  email: 'a@b.c',
  role: 'ADVISOR',
  mustChangePassword: false,
};

function Probe({ onAuth }: { onAuth(a: ReturnType<typeof useAuth>): void }) {
  onAuth(useAuth());
  return null;
}

async function setup() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(session), { status: 200 })),
  );
  const client = new QueryClient();
  const ref: { auth?: ReturnType<typeof useAuth> } = {};
  render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <Probe onAuth={(a) => (ref.auth = a)} />
      </AuthProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(ref.auth?.ready).toBe(true));
  client.setQueryData(['customers'], { secret: true });
  return { client, ref };
}

afterEach(() => vi.unstubAllGlobals());

describe('AuthProvider query cache', () => {
  test('logout clears the query cache', async () => {
    const { client, ref } = await setup();
    await act(async () => {
      await ref.auth?.logout();
    });
    expect(client.getQueryData(['customers'])).toBeUndefined();
  });

  test('asm:unauthenticated clears the query cache', async () => {
    const { client } = await setup();
    act(() => {
      window.dispatchEvent(new Event('asm:unauthenticated'));
    });
    expect(client.getQueryData(['customers'])).toBeUndefined();
  });
});
