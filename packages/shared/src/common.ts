import { z } from 'zod';

export const Role = z.enum(['ADMIN', 'MANAGER', 'ADVISOR', 'TECHNICIAN']);
export type Role = z.infer<typeof Role>;

export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'CSRF_HEADER_MISSING'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'EMAIL_TAKEN'
  | 'VIN_TAKEN'
  | 'LOCATION_CODE_TAKEN'
  | 'LAST_ADMIN'
  | 'INVALID_CREDENTIALS'
  | 'PASSWORD_CHANGE_REQUIRED'
  | 'STALE_VERSION'
  | 'BAD_REQUEST'
  | 'WORK_ORDER_LOCKED'
  | 'INVALID_TRANSITION'
  | 'COMPLETION_REQUIREMENTS_UNMET'
  | 'REAPPROVAL_REQUIRED'
  | 'NOTHING_TO_APPROVE'
  | 'LOCATION_INACTIVE'
  | 'ESTIMATE_UNAVAILABLE'
  | 'OVERPAYMENT'
  | 'INVOICE_VOID'
  | 'INVOICE_HAS_PAYMENTS'
  | 'INTERNAL_ERROR';

export type ApiError = {
  code: ErrorCode;
  message: string;
  fieldErrors?: Record<string, string[]>;
  correlationId?: string;
};

export const PageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type PageQuery = z.infer<typeof PageQuery>;

export type Page<T> = { items: T[]; total: number; page: number; pageSize: number };

export const email = z.string().trim().toLowerCase().email();
export const password = z.string().min(12);

export type Timestamps = { id: string; createdAt: string; updatedAt: string };
