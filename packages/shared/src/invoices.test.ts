import { describe, expect, it } from 'vitest';
import {
  DeletePaymentInput,
  PAYMENT_METHOD_LABEL,
  PaymentCreateInput,
  PaymentMethod,
  VoidInvoiceInput,
  invoiceStatus,
  isReceivedOnAllowed,
} from './invoices.js';

describe('invoiceStatus', () => {
  it('derives status', () => {
    expect(invoiceStatus({ totalCents: 100, paidCents: 0, voided: false })).toBe('UNPAID');
    expect(invoiceStatus({ totalCents: 100, paidCents: 50, voided: false })).toBe('PARTLY_PAID');
    expect(invoiceStatus({ totalCents: 100, paidCents: 100, voided: false })).toBe('PAID');
    expect(invoiceStatus({ totalCents: 100, paidCents: 0, voided: true })).toBe('VOID');
  });
});

describe('isReceivedOnAllowed', () => {
  it('allows up to UTC date plus one day', () => {
    expect(isReceivedOnAllowed('2026-12-31', new Date('2026-12-30T23:30:00Z'))).toBe(true);
    expect(isReceivedOnAllowed('2027-01-01', new Date('2026-12-30T23:30:00Z'))).toBe(false);
    expect(isReceivedOnAllowed('2026-12-31', new Date('2026-12-31T00:30:00Z'))).toBe(true);
    expect(isReceivedOnAllowed('2020-02-28', new Date('2026-12-30T10:00:00Z'))).toBe(true);
  });
});

describe('PaymentCreateInput', () => {
  const ok = { version: 1, method: 'CASH', amountCents: 100, receivedOn: '2026-12-30' };
  it('accepts a valid payment', () => {
    expect(PaymentCreateInput.safeParse(ok).success).toBe(true);
  });
  it.each([0, 100_000_001, 1.5])('rejects amount %s', (amountCents) => {
    expect(PaymentCreateInput.safeParse({ ...ok, amountCents }).success).toBe(false);
  });
  it.each(['2026-02-30', '12/30/2026', '0000-01-01', '1899-12-31'])(
    'rejects date %s',
    (receivedOn) => {
      expect(PaymentCreateInput.safeParse({ ...ok, receivedOn }).success).toBe(false);
    },
  );
  it('rejects a 101-character reference', () => {
    expect(PaymentCreateInput.safeParse({ ...ok, reference: 'x'.repeat(101) }).success).toBe(false);
  });
  it('turns a blank reference into undefined', () => {
    const r = PaymentCreateInput.parse({ ...ok, reference: '  ' });
    expect(r.reference).toBeUndefined();
  });
});

describe('VoidInvoiceInput', () => {
  it('rejects blank and overlong reasons', () => {
    expect(VoidInvoiceInput.safeParse({ version: 1, reason: '   ' }).success).toBe(false);
    expect(VoidInvoiceInput.safeParse({ version: 1, reason: 'x'.repeat(501) }).success).toBe(false);
    expect(VoidInvoiceInput.safeParse({ version: 1, reason: ' ok ' }).success).toBe(true);
  });
});

describe('DeletePaymentInput', () => {
  it('requires a trimmed reason of 1-500 characters and a version', () => {
    expect(DeletePaymentInput.safeParse({ version: 1, reason: '   ' }).success).toBe(false);
    expect(DeletePaymentInput.safeParse({ version: 1 }).success).toBe(false);
    expect(DeletePaymentInput.safeParse({ reason: 'ok' }).success).toBe(false);
    expect(DeletePaymentInput.safeParse({ version: 1, reason: 'x'.repeat(501) }).success).toBe(
      false,
    );
    expect(DeletePaymentInput.parse({ version: 1, reason: ' Duplicate ' })).toEqual({
      version: 1,
      reason: 'Duplicate',
    });
  });
});

describe('PAYMENT_METHOD_LABEL', () => {
  it('labels every payment method', () => {
    expect(PAYMENT_METHOD_LABEL).toEqual({
      CASH: 'Cash',
      CARD: 'Card',
      CHECK: 'Check',
      OTHER: 'Other',
    });
    expect(Object.keys(PAYMENT_METHOD_LABEL).sort()).toEqual([...PaymentMethod.options].sort());
  });
});
