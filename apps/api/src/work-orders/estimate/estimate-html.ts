import type { Job, WorkOrderDetail } from '@asm/shared';
import { formatLocalDate } from '../../common/time-zone';
import { escapeHtml as e } from '../../pdf/html';

export type EstimateView = {
  location: { name: string; address: string; phone: string };
  detail: WorkOrderDetail;
  printedAt: Date;
  /** IANA zone for printed dates (the shop's APP_TIME_ZONE). */
  timeZone: string;
};

/** Integer cents to `$1,234.56`. */
export function money(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}$${dollars}.${String(abs % 100).padStart(2, '0')}`;
}

const CSS = `
  body { font-family: Helvetica, Arial, sans-serif; font-size: 11px; color: #111; }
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
`;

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

/** Pure: a complete HTML document with inline CSS, no scripts and no external resources. */
export function renderEstimateHtml(view: EstimateView): string {
  const { location, detail, printedAt, timeZone } = view;
  const t = detail.totals;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Estimate ${e(detail.number)}</title><style>${CSS}</style></head>
<body>
<h1>Estimate</h1>
<div><strong>${e(location.name)}</strong><br>${e(location.address)}<br>${e(location.phone)}</div>
<table class="meta"><tbody>
<tr><td><strong>Work order</strong></td><td>${e(detail.number)}</td></tr>
<tr><td><strong>Customer</strong></td><td>${e(detail.customer.name)}</td></tr>
<tr><td><strong>Vehicle</strong></td><td>${e(detail.vehicle.label)}</td></tr>
<tr><td><strong>Mileage in</strong></td><td>${detail.mileageIn}</td></tr>
<tr><td><strong>Complaint</strong></td><td>${e(detail.complaint)}</td></tr>
</tbody></table>
${detail.jobs.map(jobHtml).join('\n')}
<table class="totals"><tbody>
<tr><td>Labor</td><td class="num">${money(t.laborCents)}</td></tr>
<tr><td>Parts</td><td class="num">${money(t.partsCents)}</td></tr>
<tr><td>Tax</td><td class="num">${money(t.taxCents)}</td></tr>
<tr class="grand"><td>Total</td><td class="num">${money(t.totalCents)}</td></tr>
</tbody></table>
<p>Printed ${e(formatLocalDate(printedAt, timeZone))}</p>
</body></html>`;
}
