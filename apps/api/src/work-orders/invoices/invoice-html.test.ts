import { describe, expect, test } from 'vitest';
import type { Invoice } from '@asm/shared';
import { renderInvoiceHtml } from './invoice-html';

const invoice: Invoice = {
  id: '11111111-1111-4111-8111-111111111111',
  number: 'DT-INV-1001',
  issuedAt: '2026-12-30T15:00:00.000Z',
  issuedBy: { id: 'a', name: 'Ann' },
  laborCents: 14250,
  partsCents: 5498,
  taxCents: 0,
  totalCents: 19748,
  paidCents: 5000,
  balanceCents: 14748,
  status: 'PARTLY_PAID',
  voidedAt: null,
  voidedBy: null,
  voidReason: null,
  snapshot: {
    location: { name: 'Downtown', address: '1 Main', phone: '555-0100', taxRateBps: 0 },
    customer: { name: `O'Brien & Sons <b>Ltd</b>`, address: '9 Elm' },
    vehicle: { label: '2003 Honda Accord', vin: '1HGCM82633A004352' },
    workOrderNumber: 'DT-1001',
    mileageIn: 60000,
    complaint: 'Noise',
    jobs: [
      {
        title: 'Brakes',
        laborLines: [
          { description: 'Labor', hours: 1.5, rateCents: 9500, taxable: false, amountCents: 14250 },
        ],
        partLines: [
          {
            partNumber: null,
            description: 'Pads',
            quantity: 2,
            unitPriceCents: 2499,
            taxable: true,
            amountCents: 4998,
          },
        ],
      },
    ],
  },
  payments: [
    {
      id: 'p1',
      method: 'CHECK',
      amountCents: 5000,
      reference: '<img src=x>',
      receivedOn: '2026-12-29',
      recordedBy: { id: 'a', name: 'Ann' },
      createdAt: '2026-12-29T10:00:00.000Z',
    },
  ],
};

const printedAt = new Date('2026-12-31T00:00:00Z');

describe('renderInvoiceHtml', () => {
  test('escapes the snapshot customer and payment reference', () => {
    const html = renderInvoiceHtml(invoice, printedAt, 'UTC');
    expect(html).toContain('O&#39;Brien &amp; Sons &lt;b&gt;Ltd&lt;/b&gt;');
    expect(html).not.toContain('<b>Ltd</b>');
    expect(html).toContain('&lt;img src=x&gt;');
    expect(html).not.toContain('<img src=x>');
  });

  test('void stamp and reason only when void', () => {
    expect(renderInvoiceHtml(invoice, printedAt, 'UTC')).not.toContain('class="void-stamp"');
    const voided: Invoice = {
      ...invoice,
      paidCents: 0,
      balanceCents: 0,
      status: 'VOID',
      voidedAt: '2026-12-31T00:00:00.000Z',
      voidReason: 'Wrong <vehicle>',
      payments: [],
    };
    const html = renderInvoiceHtml(voided, printedAt, 'UTC');
    expect(html).toContain('class="void-stamp"');
    expect(html).toContain('>VOID<');
    expect(html).toContain('Wrong &lt;vehicle&gt;');
  });

  test('shows number, total, paid, balance, VIN and issue date', () => {
    const html = renderInvoiceHtml(invoice, printedAt, 'UTC');
    expect(html).toContain('<h1>Invoice</h1>');
    expect(html).toContain('DT-INV-1001');
    expect(html).toContain('$197.48');
    expect(html).toContain('$50.00');
    expect(html).toContain('$147.48');
    expect(html).toContain('1HGCM82633A004352');
    expect(html).toContain('2026-12-30');
    expect(html).toContain('2026-12-29');
  });

  test('issue and printed dates are local to the shop time zone, not UTC', () => {
    const late: Invoice = { ...invoice, issuedAt: '2026-12-31T01:00:00.000Z' };
    const html = renderInvoiceHtml(late, new Date('2026-12-31T01:30:00Z'), 'America/Los_Angeles');
    expect(html).toContain('<td><strong>Issued</strong></td><td>2026-12-30</td>');
    expect(html).toContain('Printed 2026-12-30');
    expect(html).not.toContain('2026-12-31');
  });

  test('payment method shows its label, not the enum value', () => {
    const html = renderInvoiceHtml(invoice, printedAt, 'UTC');
    expect(html).toContain('<td>Check</td>');
    expect(html).not.toContain('CHECK');
  });
});
