import { expect, test } from 'vitest';
import { hashPassword, verifyPassword } from './password';

test('verifyPassword accepts the original and rejects a different string', async () => {
  const hash = await hashPassword('correct horse battery');
  expect(hash.startsWith('$argon2id$')).toBe(true);
  expect(await verifyPassword(hash, 'correct horse battery')).toBe(true);
  expect(await verifyPassword(hash, 'wrong horse battery')).toBe(false);
}, 30_000); // argon2 is slow when api and web suites run concurrently
test('verifyPassword returns false for a malformed hash', async () => {
  expect(await verifyPassword('not-a-hash', 'x')).toBe(false);
});
