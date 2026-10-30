import { expect, test } from 'vitest';
import { LoginRateLimiter } from './login-rate-limiter';

const MIN = 60_000;
function setup() {
  let t = 1_000_000;
  const limiter = new LoginRateLimiter(() => t);
  return { limiter, advance: (ms: number) => (t += ms) };
}

test('blocks the 6th attempt for one email, not the first five', () => {
  const { limiter } = setup();
  for (let i = 0; i < 5; i++) {
    expect(limiter.isBlocked('a@x.com', '1.1.1.1')).toBe(false);
    limiter.recordFailure('a@x.com', '1.1.1.1');
  }
  expect(limiter.isBlocked('a@x.com', '1.1.1.1')).toBe(true);
  expect(limiter.isBlocked('b@x.com', '2.2.2.2')).toBe(false);
});
test('unblocks after 15 minutes', () => {
  const { limiter, advance } = setup();
  for (let i = 0; i < 5; i++) limiter.recordFailure('a@x.com', '1.1.1.1');
  advance(15 * MIN - 1);
  expect(limiter.isBlocked('a@x.com', '9.9.9.9')).toBe(true);
  advance(2);
  expect(limiter.isBlocked('a@x.com', '9.9.9.9')).toBe(false);
});
test('blocks an IP after 20 failures across different emails', () => {
  const { limiter } = setup();
  for (let i = 0; i < 19; i++) limiter.recordFailure(`u${i}@x.com`, '1.1.1.1');
  expect(limiter.isBlocked('new@x.com', '1.1.1.1')).toBe(false);
  limiter.recordFailure('u19@x.com', '1.1.1.1');
  expect(limiter.isBlocked('new@x.com', '1.1.1.1')).toBe(true);
  expect(limiter.isBlocked('new@x.com', '1.1.1.2')).toBe(false);
});
test('reserve counts up front, blocks at the limit, and refund gives the slot back', () => {
  const { limiter } = setup();
  for (let i = 0; i < 5; i++) expect(limiter.reserve('a@x.com', '1.1.1.1')).toBe(true);
  expect(limiter.reserve('a@x.com', '1.1.1.1')).toBe(false);
  limiter.refund('a@x.com', '1.1.1.1');
  expect(limiter.reserve('a@x.com', '1.1.1.1')).toBe(true);
  expect(limiter.reserve('a@x.com', '1.1.1.1')).toBe(false);
});
test('reserve enforces the IP limit across emails', () => {
  const { limiter } = setup();
  for (let i = 0; i < 20; i++) expect(limiter.reserve(`u${i}@x.com`, '1.1.1.1')).toBe(true);
  expect(limiter.reserve('z@x.com', '1.1.1.1')).toBe(false);
});
test('clear drops all state', () => {
  const { limiter } = setup();
  for (let i = 0; i < 5; i++) limiter.reserve('a@x.com', '1.1.1.1');
  limiter.clear();
  expect(limiter.isBlocked('a@x.com', '1.1.1.1')).toBe(false);
});
test('reset(email) clears the email counter', () => {
  const { limiter } = setup();
  for (let i = 0; i < 5; i++) limiter.recordFailure('a@x.com', '1.1.1.1');
  limiter.reset('a@x.com');
  expect(limiter.isBlocked('a@x.com', '2.2.2.2')).toBe(false);
});
