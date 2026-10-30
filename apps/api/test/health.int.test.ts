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
test('malformed JSON body returns 400 VALIDATION_FAILED', async () => {
  const res = await t
    .http()
    .post('/api/health')
    .set('Content-Type', 'application/json')
    .send('{"a":');
  expect(res.status).toBe(400);
  expect(res.body.code).toBe('VALIDATION_FAILED');
});
test('oversized body returns 413 BAD_REQUEST', async () => {
  const res = await t
    .http()
    .post('/api/health')
    .set('Content-Type', 'application/json')
    .send(JSON.stringify({ blob: 'x'.repeat(200_000) }));
  expect(res.status).toBe(413);
  expect(res.body.code).toBe('BAD_REQUEST');
});
test('unexpected error returns 500 INTERNAL_ERROR with correlationId and no stack', async () => {
  const res = await t.http().get('/api/__test/throw');
  expect(res.status).toBe(500);
  expect(res.body.code).toBe('INTERNAL_ERROR');
  expect(res.body.correlationId).toMatch(/^[0-9a-f-]{36}$/);
  expect(res.body).not.toHaveProperty('stack');
  expect(JSON.stringify(res.body)).not.toContain('secret');
});
