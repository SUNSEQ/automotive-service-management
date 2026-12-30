import { describe, expect, test } from 'vitest';
import type { WorkOrderDetail } from '@asm/shared';
import { renderEstimateHtml } from './estimate-html';

const detail: WorkOrderDetail = {
  id: '11111111-1111-4111-8111-111111111111',
  number: 'DT-1001',
  status: 'ESTIMATE',
  locationId: '22222222-2222-4222-8222-222222222222',
  customer: { id: 'c', name: `O'Brien & Sons <b>Ltd</b>` },
  vehicle: { id: 'v', label: '2003 Honda Accord' },
  advisor: { id: 'a', name: 'Ann' },
  promisedAt: null,
  totalCents: 20129,
  needsReapproval: false,
  updatedAt: '2026-12-30T00:00:00.000Z',
  version: 1,
  mileageIn: 60000,
  complaint: '<script>alert(1)</script>',
  completedAt: null,
  approvedTotalCents: null,
  totals: {
    laborCents: 14250,
    partsCents: 4330,
    taxableCents: 4330,
    taxCents: 357,
    totalCents: 20129,
  },
  invoices: [],
  jobs: [
    {
      id: 'j',
      title: 'Brakes',
      technician: null,
      cause: null,
      correction: null,
      sortOrder: 0,
      laborLines: [
        {
          id: 'l',
          description: 'Replace pads',
          hours: 1.5,
          rateCents: 9500,
          taxable: false,
          amountCents: 14250,
        },
      ],
      partLines: [
        {
          id: 'p',
          partNumber: 'BP-1',
          description: 'Pads',
          quantity: 0.333,
          unitPriceCents: 1299,
          taxable: true,
          amountCents: 433,
        },
      ],
    },
  ],
};

describe('renderEstimateHtml', () => {
  const html = renderEstimateHtml({
    location: { name: 'Downtown', address: '1 Main', phone: '555-0100' },
    detail,
    printedAt: new Date('2026-12-30T12:00:00Z'),
    timeZone: 'UTC',
  });

  test('escapes user text and never emits markup from it', () => {
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>Ltd</b>');
    expect(html).toContain('O&#39;Brien &amp; Sons &lt;b&gt;Ltd&lt;/b&gt;');
  });

  test('shows number, money and heading', () => {
    expect(html).toContain('DT-1001');
    expect(html).toContain('$142.50');
    expect(html).toContain('$201.29');
    expect(html).toMatch(/<h1>\s*Estimate\b[^<]*<\/h1>/);
    expect(html).toContain('Downtown');
    expect(html).toContain('555-0100');
    expect(html).toContain('BP-1');
  });

  test('printed date is local to the shop time zone, not UTC', () => {
    const late = renderEstimateHtml({
      location: { name: 'Downtown', address: '1 Main', phone: '555-0100' },
      detail,
      printedAt: new Date('2026-12-31T01:00:00Z'),
      timeZone: 'America/Los_Angeles',
    });
    expect(late).toContain('Printed 2026-12-30');
    expect(late).not.toContain('2026-12-31');
  });
});
