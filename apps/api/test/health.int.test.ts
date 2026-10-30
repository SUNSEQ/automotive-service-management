import request from 'supertest';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './harness';

let t: Awaited<ReturnType<typeof startTestApp>>;

beforeAll(async () => {
  t = await startTestApp();
});
afterAll(async () => {
  await t?.stop();
});

test('GET /api/health returns ok with database up', async () => {
  const res = await t.http().get('/api/health');
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ status: 'ok', db: 'up' });
});
test('POST without X-Requested-With is rejected', async () => {
  const res = await request(t.app.getHttpServer()).post('/api/health');
  expect(res.status).toBe(403);
  expect(res.body.code).toBe('CSRF_HEADER_MISSING');
});
test('unknown route returns NOT_FOUND body', async () => {
  const res = await t.http().get('/api/nope');
  expect(res.status).toBe(404);
  expect(res.body.code).toBe('NOT_FOUND');
});
