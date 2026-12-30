import type { InvoiceListStatus, InvoiceStatus } from '@asm/shared';

export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  UNPAID: 'Unpaid',
  PARTLY_PAID: 'Partly paid',
  PAID: 'Paid',
  VOID: 'Void',
};

export const INVOICE_LIST_STATUS_OPTIONS: { value: InvoiceListStatus; label: string }[] = [
  { value: 'OUTSTANDING', label: 'Outstanding' },
  { value: 'UNPAID', label: INVOICE_STATUS_LABEL.UNPAID },
  { value: 'PARTLY_PAID', label: INVOICE_STATUS_LABEL.PARTLY_PAID },
  { value: 'PAID', label: INVOICE_STATUS_LABEL.PAID },
  { value: 'VOID', label: INVOICE_STATUS_LABEL.VOID },
  { value: 'ALL', label: 'All' },
];
