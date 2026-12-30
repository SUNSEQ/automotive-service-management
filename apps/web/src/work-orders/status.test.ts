import { expect, test } from 'vitest';
import { statusLabel } from './status';

test('statusLabel humanises enum values', () => {
  expect(statusLabel('IN_PROGRESS')).toBe('In progress');
  expect(statusLabel('ESTIMATE')).toBe('Estimate');
});
