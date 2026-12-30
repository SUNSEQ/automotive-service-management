import { describe, expect, test } from 'vitest';
import { canTransition, completionProblems, needsReapproval } from './status';

describe('canTransition', () => {
  test.each([
    ['ESTIMATE', 'APPROVED'],
    ['APPROVED', 'IN_PROGRESS'],
    ['IN_PROGRESS', 'COMPLETED'],
    ['ESTIMATE', 'CANCELLED'],
    ['APPROVED', 'CANCELLED'],
    ['IN_PROGRESS', 'CANCELLED'],
    ['COMPLETED', 'IN_PROGRESS'],
  ] as const)('%s -> %s is allowed', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  test.each([
    ['COMPLETED', 'ESTIMATE'],
    ['ESTIMATE', 'IN_PROGRESS'],
    ['CANCELLED', 'ESTIMATE'],
    ['ESTIMATE', 'INVOICED'],
    ['ESTIMATE', 'COMPLETED'],
    ['COMPLETED', 'CANCELLED'],
    ['COMPLETED', 'INVOICED'],
    ['INVOICED', 'COMPLETED'],
  ] as const)('%s -> %s is refused', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });
});

describe('completionProblems', () => {
  test('needs at least one job', () => {
    expect(completionProblems([])).toEqual(['Add at least one job']);
  });
  test('every job needs a line, named by title', () => {
    expect(completionProblems([{ title: 'Brakes', lineCount: 0 }])).toEqual([
      'Job "Brakes" has no lines',
    ]);
    expect(completionProblems([{ title: 'Brakes', lineCount: 2 }])).toEqual([]);
  });
});

describe('needsReapproval', () => {
  test('true only when an open approved order total exceeds the approved total', () => {
    expect(needsReapproval('APPROVED', 101, 100)).toBe(true);
    expect(needsReapproval('APPROVED', 100, 100)).toBe(false);
    expect(needsReapproval('ESTIMATE', 500, null)).toBe(false);
    expect(needsReapproval('IN_PROGRESS', 99, 100)).toBe(false);
    expect(needsReapproval('IN_PROGRESS', 101, 100)).toBe(true);
    expect(needsReapproval('COMPLETED', 500, 100)).toBe(false);
  });
});
