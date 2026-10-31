import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { ApiRequestError } from '../api/client';
import { TestProviders } from '../test-utils';
import { UserForm } from './UserForm';

const locations = [{ id: '3f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10', name: 'Main', code: 'MAIN' }];

function setup(onSubmit = vi.fn()) {
  render(
    <TestProviders>
      <UserForm mode="create" locations={locations} onSubmit={onSubmit} />
    </TestProviders>,
  );
  return onSubmit;
}

function fillBasics(password: string) {
  fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Ada' } });
  fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'ada@shop.com' } });
  fireEvent.change(screen.getByLabelText(/^Temporary password/), { target: { value: password } });
}

describe('UserForm', () => {
  test('11-char temporary password shows field error and does not submit', async () => {
    const onSubmit = setup();
    fillBasics('12345678901');
    fireEvent.click(screen.getByRole('button', { name: /create user/i }));
    expect(await screen.findByText(/must contain at least 12 character\(s\)/i)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  test('ADMIN role hides locations and submits empty locationIds', async () => {
    const onSubmit = setup();
    expect(screen.getByText('Locations')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Role/), { target: { value: 'ADMIN' } });
    expect(screen.queryByText('Locations')).not.toBeInTheDocument();
    fillBasics('a-long-temp-password');
    fireEvent.click(screen.getByRole('button', { name: /create user/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ role: 'ADMIN', locationIds: [] });
  });

  test('400 without fieldErrors shows the server message at form level', async () => {
    const onSubmit = vi
      .fn()
      .mockRejectedValue(
        new ApiRequestError(400, { code: 'VALIDATION_FAILED', message: 'Something is off' }),
      );
    setup(onSubmit);
    fillBasics('a-long-temp-password');
    fireEvent.click(screen.getByRole('button', { name: /create user/i }));
    expect(await screen.findByText('Something is off')).toBeInTheDocument();
  });
});
