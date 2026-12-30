import type { InvoiceListQuery, InvoiceSummary, Page } from '@asm/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

/** List query as the UI holds it: status, page and pageSize are optional (server defaults apply). */
export type InvoicesQuery = Pick<InvoiceListQuery, 'locationId'> & Partial<InvoiceListQuery>;

export function useInvoices(query: InvoicesQuery, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ['invoices', query],
    queryFn: () => {
      const qs = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== '') qs.set(key, String(value));
      }
      return api<Page<InvoiceSummary>>('GET', `/invoices?${qs}`);
    },
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  });
}
