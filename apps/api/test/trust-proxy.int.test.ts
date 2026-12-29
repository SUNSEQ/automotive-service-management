import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTestApp } from './harness';

type T = Awaited<ReturnType<typeof startTestApp>>;

async function ipSeenBehindProxy(t: T): Promise<string> {
  const res = await t.http().get('/api/__test/ip').set('X-Forwarded-For', '203.0.113.7');
  return res.body.ip as string;
}

describe('trust proxy', () => {
  let prod: T;
  let dev: T;
  let previousEnv: string | undefined;

  beforeAll(async () => {
    previousEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    prod = await startTestApp();
    process.env.NODE_ENV = 'test';
    dev = await startTestApp();
  });
  afterAll(async () => {
    await prod?.stop();
    await dev?.stop();
    process.env.NODE_ENV = previousEnv;
  });

  test('in production, req.ip comes from X-Forwarded-For (trust proxy = 1)', async () => {
    expect(await ipSeenBehindProxy(prod)).toBe('203.0.113.7');
  });
  test('outside production, X-Forwarded-For is ignored', async () => {
    expect(await ipSeenBehindProxy(dev)).not.toBe('203.0.113.7');
  });
});
