import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { chromium, type Browser } from 'playwright-core';

@Injectable()
export class PdfService implements OnModuleDestroy {
  private browser: Promise<Browser> | null = null;

  private launch(): Promise<Browser> {
    if (!this.browser) {
      const executablePath = process.env.CHROMIUM_PATH || undefined;
      const launching = chromium.launch({
        executablePath,
        // Inside the container Chromium runs as a non-root user without its own sandbox.
        args: executablePath ? ['--no-sandbox'] : [],
      });
      // A failed launch, or a Chromium that later dies, must not stay cached; the next render relaunches.
      launching.then(
        (b) =>
          b.on('disconnected', () => {
            if (this.browser === launching) this.browser = null;
          }),
        () => {
          if (this.browser === launching) this.browser = null;
        },
      );
      this.browser = launching;
    }
    return this.browser;
  }

  /** Renders self-contained HTML to a Letter PDF: no JavaScript, no network. */
  async render(html: string): Promise<Buffer> {
    const browser = await this.launch();
    const context = await browser.newContext({ javaScriptEnabled: false });
    try {
      await context.route('**/*', (r) => r.abort());
      const page = await context.newPage();
      await page.setContent(html);
      return await page.pdf({
        format: 'Letter',
        printBackground: true,
        margin: { top: '12mm', right: '12mm', bottom: '12mm', left: '12mm' },
      });
    } finally {
      // A close failure must not mask the render error.
      await context.close().catch(() => undefined);
    }
  }

  async onModuleDestroy(): Promise<void> {
    const pending = this.browser;
    this.browser = null;
    if (pending) await (await pending.catch(() => null))?.close();
  }
}
