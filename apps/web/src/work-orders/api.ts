import type {
  AdvisorOption,
  Page,
  TechnicianOption,
  WorkOrderCreateInput,
  WorkOrderDetail,
  WorkOrderListQuery,
  WorkOrderSummary,
} from '@asm/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';

/** List query as the UI holds it: page and pageSize are optional (server defaults apply). */
export type WorkOrdersQuery = Partial<WorkOrderListQuery>;

function toQueryString(query: WorkOrdersQuery): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') qs.set(key, String(value));
  }
  return qs.toString();
}

export function useWorkOrders(query: WorkOrdersQuery, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ['work-orders', query],
    queryFn: () => api<Page<WorkOrderSummary>>('GET', `/work-orders?${toQueryString(query)}`),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  });
}

export function useWorkOrder(id: string) {
  return useQuery({
    queryKey: ['work-order', id],
    queryFn: () => api<WorkOrderDetail>('GET', `/work-orders/${id}`),
  });
}

export function useTechnicians(locationId: string) {
  return useQuery({
    queryKey: ['technicians', locationId],
    queryFn: () =>
      api<TechnicianOption[]>('GET', `/technicians?${new URLSearchParams({ locationId })}`),
    enabled: locationId !== '',
  });
}

export function useAdvisors(locationId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['advisors', locationId],
    queryFn: () => api<AdvisorOption[]>('GET', `/advisors?${new URLSearchParams({ locationId })}`),
    enabled: enabled && locationId !== '',
  });
}

/** Writes the returned detail into the cache and refreshes every list. */
function useCacheDetail() {
  const queryClient = useQueryClient();
  return async (detail: WorkOrderDetail) => {
    queryClient.setQueryData(['work-order', detail.id], detail);
    await queryClient.invalidateQueries({ queryKey: ['work-orders'] });
    await queryClient.invalidateQueries({ queryKey: ['invoices'] });
  };
}

export function useCreateWorkOrder() {
  const cacheDetail = useCacheDetail();
  return useMutation({
    mutationFn: (input: WorkOrderCreateInput) =>
      api<WorkOrderDetail>('POST', '/work-orders', input),
    onSuccess: cacheDetail,
  });
}

/**
 * Wraps any order, job or line mutation. Every such endpoint takes the order's version and
 * returns the full WorkOrderDetail, which replaces the cached order.
 */
export function useWorkOrderMutation<TVars = void>(run: (vars: TVars) => Promise<WorkOrderDetail>) {
  const cacheDetail = useCacheDetail();
  return useMutation({ mutationFn: run, onSuccess: cacheDetail });
}

/**
 * Runs one order mutation. Calls are serialized and `fn` receives the latest known version
 * at the moment it runs, never one captured at render time. Resolves true on success;
 * on failure the page has already shown the stale-version modal or a notification.
 */
export type RunMutation = (fn: (version: number) => Promise<WorkOrderDetail>) => Promise<boolean>;
