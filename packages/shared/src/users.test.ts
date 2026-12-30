import { describe, expect, test } from 'vitest';
import { ChangePasswordInput, ResetPasswordInput, UserCreateInput, UserListQuery } from './users';

const validUser = {
  name: 'Ada Advisor',
  email: 'advisor@shop.com',
  role: 'ADVISOR' as const,
  locationIds: ['3f0c2a9e-8d54-4c1f-9a77-0d6b1c2e4f10'],
  temporaryPassword: 'a-long-temp-password',
};

describe('users', () => {
  test('UserCreateInput lowercases email', () =>
    expect(UserCreateInput.parse({ ...validUser, email: ' Advisor@Shop.COM ' }).email).toBe(
      'advisor@shop.com',
    ));

  test('password under 12 chars rejected', () =>
    expect(UserCreateInput.safeParse({ ...validUser, temporaryPassword: 'short' }).success).toBe(
      false,
    ));

  test('ChangePasswordInput rejects reusing the current password', () => {
    const r = ChangePasswordInput.safeParse({
      currentPassword: 'same-password-123',
      newPassword: 'same-password-123',
    });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.flatten().fieldErrors.newPassword).toBeDefined();
    expect(
      ChangePasswordInput.safeParse({
        currentPassword: 'same-password-123',
        newPassword: 'different-password-123',
      }).success,
    ).toBe(true);
  });

  test('ResetPasswordInput requires 12+ chars', () => {
    expect(ResetPasswordInput.safeParse({ temporaryPassword: 'short' }).success).toBe(false);
    expect(ResetPasswordInput.safeParse({ temporaryPassword: 'long-enough-pw-1' }).success).toBe(
      true,
    );
  });

  test('UserListQuery trims q and defaults to empty', () => {
    expect(UserListQuery.parse({}).q).toBe('');
    expect(UserListQuery.parse({ q: '  amy ' }).q).toBe('amy');
  });
});
