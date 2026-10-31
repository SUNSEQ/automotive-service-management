import { describe, expect, test } from 'vitest';
import { wouldLeaveNoActiveAdmin } from './last-admin';

describe('wouldLeaveNoActiveAdmin', () => {
  test('deactivating the only admin', () =>
    expect(wouldLeaveNoActiveAdmin(['a'], 'a', { active: false })).toBe(true));
  test('demoting the only admin', () =>
    expect(wouldLeaveNoActiveAdmin(['a'], 'a', { role: 'MANAGER' })).toBe(true));
  test('deactivating one of two admins', () =>
    expect(wouldLeaveNoActiveAdmin(['a', 'b'], 'a', { active: false })).toBe(false));
  test('demoting one of two admins', () =>
    expect(wouldLeaveNoActiveAdmin(['a', 'b'], 'b', { role: 'ADVISOR' })).toBe(false));
  test('unrelated change to the only admin', () =>
    expect(wouldLeaveNoActiveAdmin(['a'], 'a', { name: 'X', active: true, role: 'ADMIN' })).toBe(
      false,
    ));
  test('changing a non-admin never counts', () =>
    expect(wouldLeaveNoActiveAdmin(['a'], 'z', { active: false })).toBe(false));
  test('no active admins and a non-admin target', () =>
    expect(wouldLeaveNoActiveAdmin([], 'z', { role: 'MANAGER' })).toBe(false));
});
