import { PAYMENT_METHOD_LABEL } from '@asm/shared';
import type { Invoice } from '@asm/shared';
import { formatLocalDate } from '../../common/time-zone';
import { escapeHtml as e } from '../../pdf/html';
import { money } from '../estimate/estimate-html';

const CSS = `
  body { font-family: Helvetica, Arial, sans-serif; font-size: 11px; color: #111; position: relative; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  h2 { font-size: 13px; margin: 16px 0 4px; }
  table { width: 100%; border-collapse: collapse; margin-top: 4px; }
  th, td { text-align: left; padding: 3px 6px; border-bottom: 1px solid #ddd; }
  th { background: #f2f2f2; }
  .num { text-align: right; }
  .meta td { border: none; padding: 1px 6px 1px 0; }
  .totals { width: 40%; margin-left: auto; }
  .totals td { border: none; }
  .grand td { font-weight: bold; border-top: 2px solid #111; }
  .void-stamp { display: inline-block; border: 3px solid #b00020; color: #b00020; font-size: 28px; font-weight: bold; padding: 2px 14px; transform: rotate(-8deg); margin: 6px 0; }
`;

type Job = Invoice['snapshot']['jobs'][number];

function jobHtml(job: Job): string {
  const labor = job.laborLines.length
    ? `<table><thead><tr><th>Labor</th><th class="num">Hours</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead><tbody>${job.laborLines
        .map(
          (l) =>
            `<tr><td>${e(l.description)}</td><td class="num">${l.hours}</td><td class="num">${money(l.rateCents)}</td><td class="num">${money(l.amountCents)}</td></tr>`,
        )
        .join('')}</tbody></table>`
    : '';
  const parts = job.partLines.length
    ? `<table><thead><tr><th>Part #</th><th>Part</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Amount</th></tr></thead><tbody>${job.partLines
        .map(
          (p) =>
            `<tr><td>${e(p.partNumber ?? '')}</td><td>${e(p.description)}</td><td class="num">${p.quantity}</td><td class="num">${money(p.unitPriceCents)}</td><td class="num">${money(p.amountCents)}</td></tr>`,
        )
        .join('')}</tbody></table>`
    : '';
  return `<h2>${e(job.title)}</h2>${labor}${parts}`;
}

function paymentsHtml(invoice: Invoice): string {
  if (invoice.payments.length === 0) return '';
  const rows = invoice.payments
    .map(
      (p) =>
        `<tr><td>${e(p.receivedOn)}</td><td>${e(PAYMENT_METHOD_LABEL[p.method])}</td><td>${e(p.reference ?? '')}</td><td class="num">${money(p.amountCents)}</td></tr>`,
    )
    .join('');
  return `<h2>Payments</h2><table><thead><tr><th>Received</th><th>Method</th><th>Reference</th><th class="num">Amount</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/**
 * Pure: reads only the invoice's own fields and frozen snapshot, never live records.
 * Dates are shown in `timeZone` (the shop's APP_TIME_ZONE, passed in by the caller).
 */
export function renderInvoiceHtml(invoice: Invoice, printedAt: Date, timeZone: string): string {
  const s = invoice.snapshot;
  const stamp = invoice.voidedAt
    ? `<div class="void-stamp">VOID</div><div>Reason: ${e(invoice.voidReason ?? '')}</div>`
    : '';
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Invoice ${e(invoice.number)}</title><style>${CSS}</style></head>
<body>
<h1>Invoice</h1>
<div><strong>${e(invoice.number)}</strong></div>
${stamp}
<div><strong>${e(s.location.name)}</strong><br>${e(s.location.address)}<br>${e(s.location.phone)}</div>
<table class="meta"><tbody>
<tr><td><strong>Issued</strong></td><td>${e(formatLocalDate(new Date(invoice.issuedAt), timeZone))}</td></tr>
<tr><td><strong>Work order</strong></td><td>${e(s.workOrderNumber)}</td></tr>
<tr><td><strong>Customer</strong></td><td>${e(s.customer.name)}</td></tr>
<tr><td><strong>Address</strong></td><td>${e(s.customer.address ?? '')}</td></tr>
<tr><td><strong>Vehicle</strong></td><td>${e(s.vehicle.label)}</td></tr>
<tr><td><strong>VIN</strong></td><td>${e(s.vehicle.vin ?? '')}</td></tr>
<tr><td><strong>Mileage in</strong></td><td>${s.mileageIn}</td></tr>
<tr><td><strong>Complaint</strong></td><td>${e(s.complaint)}</td></tr>
</tbody></table>
${s.jobs.map(jobHtml).join('\n')}
<table class="totals"><tbody>
<tr><td>Labor</td><td class="num">${money(invoice.laborCents)}</td></tr>
<tr><td>Parts</td><td class="num">${money(invoice.partsCents)}</td></tr>
<tr><td>Tax</td><td class="num">${money(invoice.taxCents)}</td></tr>
<tr class="grand"><td>Total</td><td class="num">${money(invoice.totalCents)}</td></tr>
<tr><td>Paid</td><td class="num">${money(invoice.paidCents)}</td></tr>
<tr class="grand"><td>Balance due</td><td class="num">${money(invoice.balanceCents)}</td></tr>
</tbody></table>
${paymentsHtml(invoice)}
<p>Printed ${e(formatLocalDate(printedAt, timeZone))}</p>
</body></html>`;
}
