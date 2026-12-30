import type { Browser } from 'playwright-core';
import { afterAll, describe, expect, test, vi } from 'vitest';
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

type Internals = {
  launch(): Promise<Browser>;
};

describe('PdfService concurrency', () => {
  test('caps open contexts at 2 and returns all 5 PDFs', async () => {
    const s = new PdfService();
    try {
      const browser = await (s as unknown as Internals).launch();
      let open = 0;
      let max = 0;
      const orig = browser.newContext.bind(browser);
      vi.spyOn(browser, 'newContext').mockImplementation(async (...a) => {
        const ctx = await orig(...a);
        open++;
        max = Math.max(max, open);
        const close = ctx.close.bind(ctx);
        ctx.close = async (...c) => {
          open--;
          return close(...c);
        };
        return ctx;
      });
      const out = await Promise.all([1, 2, 3, 4, 5].map(() => s.render(HTML)));
      for (const b of out) expect(b.subarray(0, 5).toString()).toBe('%PDF-');
      expect(max).toBe(2);
    } finally {
      vi.restoreAllMocks();
      await s.onModuleDestroy();
    }
  }, 120_000);

  test('a failed render releases its slot', async () => {
    const s = new PdfService();
    try {
      const browser = await (s as unknown as Internals).launch();
      const orig = browser.newContext.bind(browser);
      let failNext = 2;
      vi.spyOn(browser, 'newContext').mockImplementation(async (...a) => {
        const ctx = await orig(...a);
        if (failNext > 0) {
          failNext--;
          const np = ctx.newPage.bind(ctx);
          ctx.newPage = async () => {
            const page = await np();
            page.setContent = async () => {
              throw new Error('boom');
            };
            return page;
          };
        }
        return ctx;
      });
      // Two failures fill both slots if they leak; the third render would then hang.
      await expect(s.render(HTML)).rejects.toThrow('boom');
      await expect(s.render(HTML)).rejects.toThrow('boom');
      const ok = await s.render(HTML);
      expect(ok.subarray(0, 5).toString()).toBe('%PDF-');
    } finally {
      vi.restoreAllMocks();
      await s.onModuleDestroy();
    }
  }, 60_000);
});
