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
  let twoHops: T;
  let previousEnv: string | undefined;

  beforeAll(async () => {
    previousEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    prod = await startTestApp();
    process.env.TRUST_PROXY_HOPS = '2';
    twoHops = await startTestApp();
    delete process.env.TRUST_PROXY_HOPS;
    process.env.NODE_ENV = 'test';
    dev = await startTestApp();
  });
  afterAll(async () => {
    await prod?.stop();
    await dev?.stop();
    await twoHops?.stop();
    delete process.env.TRUST_PROXY_HOPS;
    process.env.NODE_ENV = previousEnv;
  });

  test('in production, req.ip comes from X-Forwarded-For (trust proxy = 1)', async () => {
    expect(await ipSeenBehindProxy(prod)).toBe('203.0.113.7');
  });
  test('TRUST_PROXY_HOPS=2 skips two proxies (outer TLS proxy in front of nginx)', async () => {
    const res = await twoHops
      .http()
      .get('/api/__test/ip')
      .set('X-Forwarded-For', '203.0.113.7, 198.51.100.1');
    expect(res.body.ip).toBe('203.0.113.7');
    // default (1 hop) would have returned the last entry
    const one = await prod
      .http()
      .get('/api/__test/ip')
      .set('X-Forwarded-For', '203.0.113.7, 198.51.100.1');
    expect(one.body.ip).toBe('198.51.100.1');
  });
  test('outside production, X-Forwarded-For is ignored', async () => {
    expect(await ipSeenBehindProxy(dev)).not.toBe('203.0.113.7');
  });
});
