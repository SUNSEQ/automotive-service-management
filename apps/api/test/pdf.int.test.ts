import type { Browser } from 'playwright-core';
import { afterAll, describe, expect, test } from 'vitest';
import { PdfService } from '../src/pdf/pdf.service';

const svc = new PdfService();
afterAll(async () => {
  await svc.onModuleDestroy();
});

const HTML = '<!DOCTYPE html><html><body><h1>Hi</h1></body></html>';

describe('PdfService', () => {
  test('recovers after Chromium disconnects', async () => {
    const first = await svc.render(HTML);
    expect(first.subarray(0, 5).toString()).toBe('%PDF-');

    // Simulate a crash: the cached browser goes away underneath the service.
    const cached = (svc as unknown as { browser: Promise<Browser> }).browser;
    await (await cached).close();

    const second = await svc.render(HTML);
    expect(second.subarray(0, 5).toString()).toBe('%PDF-');
  }, 60_000);
});
