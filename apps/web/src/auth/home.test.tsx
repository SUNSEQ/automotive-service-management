import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, test, vi } from 'vitest';
import { TestProviders } from '../test-utils';
import { HomeRedirect, homePath } from './home';

let auth: { ready: boolean; user: { role: string } | null } = { ready: false, user: null };
vi.mock('./AuthContext', () => ({ useAuth: () => auth }));

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function renderHome() {
  return render(
    <TestProviders>
      <MemoryRouter
        initialEntries={['/']}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <Routes>
          <Route path="/" element={<HomeRedirect />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
}

describe('homePath', () => {
  test('technicians land on work orders, others on customers', () => {
    expect(homePath('TECHNICIAN')).toBe('/work-orders');
    expect(homePath('ADVISOR')).toBe('/customers');
    expect(homePath(undefined)).toBe('/customers');
  });
});

describe('HomeRedirect', () => {
  test.each([
    ['TECHNICIAN', '/work-orders'],
    ['ADVISOR', '/customers'],
  ])('%s waits for auth, then lands on %s', (role, path) => {
    auth = { ready: false, user: null };
    const view = renderHome();
    expect(screen.queryByTestId('where')).not.toBeInTheDocument();
    auth = { ready: true, user: { role } };
    view.rerender(
      <TestProviders>
        <MemoryRouter
          initialEntries={['/']}
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <Routes>
            <Route path="/" element={<HomeRedirect />} />
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </TestProviders>,
    );
    expect(screen.getByTestId('where')).toHaveTextContent(path);
  });
});
