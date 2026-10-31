import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { TestProviders } from '../test-utils';
import { UsersPage } from './UsersPage';

function json(body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
}

afterEach(() => vi.restoreAllMocks());

describe('UsersPage', () => {
  test('changing the search term while on a later page requests page 1 with the new term', async () => {
    const urls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input);
      urls.push(url);
      if (url.startsWith('/api/locations')) return json([]);
      const page = Number(new URL(url, 'http://x').searchParams.get('page'));
      return json({ items: [], total: 60, page, pageSize: 25 });
    });

    render(
      <TestProviders>
        <UsersPage />
      </TestProviders>,
    );
    fireEvent.click(await screen.findByRole('button', { name: '2' }));
    await waitFor(() => expect(urls.some((u) => u.includes('page=2'))).toBe(true));

    fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: 'ada' } });
    await waitFor(() => expect(urls.some((u) => u.includes('q=ada'))).toBe(true));

    const withTerm = urls.filter((u) => u.includes('q=ada'));
    expect(withTerm.every((u) => u.includes('page=1'))).toBe(true);
  });
});
