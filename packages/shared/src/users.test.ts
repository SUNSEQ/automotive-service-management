import { describe, expect, test } from 'vitest';
import { UserCreateInput } from './users';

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
});
