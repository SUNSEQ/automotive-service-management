import { expect, test } from 'vitest';
import type { SessionUser } from '@asm/shared';
import { assertInScope, locationWhere, scopeFor } from './location-scope';

const user = (role: SessionUser['role'], locationIds: string[]): SessionUser => ({
  id: 'u',
  name: 'n',
  email: 'e@example.com',
  role,
  locationIds,
  mustChangePassword: false,
});

test('ADMIN sees all locations', () => {
  expect(scopeFor(user('ADMIN', []))).toEqual({ all: true });
});
test('ADVISOR is limited to assigned locations', () => {
  expect(scopeFor(user('ADVISOR', ['a', 'b']))).toEqual({ all: false, ids: ['a', 'b'] });
});
test('locationWhere builds a where fragment', () => {
  expect(locationWhere({ all: true })).toEqual({});
  expect(locationWhere({ all: false, ids: ['a'] })).toEqual({ locationId: { in: ['a'] } });
  expect(locationWhere({ all: false, ids: ['a'] }, 'id')).toEqual({ id: { in: ['a'] } });
});
test('assertInScope throws 404 when out of scope and passes otherwise', () => {
  expect(() => assertInScope({ all: false, ids: ['a'] }, 'b')).toThrowError(
    expect.objectContaining({ status: 404 }),
  );
  expect(() => assertInScope({ all: false, ids: ['a'] }, 'a')).not.toThrow();
  expect(() => assertInScope({ all: true }, 'z')).not.toThrow();
});

test('an empty scope matches nothing, never everything', () => {
  expect(locationWhere({ all: false, ids: [] })).toEqual({ locationId: { in: [] } });
  expect(() => assertInScope({ all: false, ids: [] }, 'x')).toThrowError(
    expect.objectContaining({ status: 404 }),
  );
  expect(scopeFor(user('MANAGER', []))).toEqual({ all: false, ids: [] });
});
