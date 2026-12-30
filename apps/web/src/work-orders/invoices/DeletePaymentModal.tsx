import type { Invoice, Payment, WorkOrderDetail } from '@asm/shared';
import { Button, Group, Modal, Textarea } from '@mantine/core';
import { useState } from 'react';
import { api } from '../../api/client';
import { formatCurrency } from '../../money';
import type { RunMutation } from '../api';

/** Deleting a payment needs a reason: it is kept in the audit log (who, when, why). */
export function DeletePaymentModal({
  orderId,
  invoice,
  payment,
  onClose,
  run,
}: {
  orderId: string;
  invoice: Invoice;
  payment: Payment | null;
  onClose(): void;
  run: RunMutation;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setReason('');
    setError(null);
    onClose();
  };

  const submit = async () => {
    if (!payment) return;
    const trimmed = reason.trim();
    if (trimmed === '') return setError('Reason is required');
    if (trimmed.length > 500) return setError('Reason must be 500 characters or fewer');
    setError(null);
    const ok = await run((version) =>
      api<WorkOrderDetail>(
        'POST',
        `/work-orders/${orderId}/invoices/${invoice.id}/payments/${payment.id}/delete`,
        { version, reason: trimmed },
      ),
    );
    if (ok) close();
  };

  return (
    <Modal
      opened={payment !== null}
      onClose={close}
      title={
        payment
          ? `Delete payment ${formatCurrency(payment.amountCents)} on ${payment.receivedOn}?`
          : 'Delete payment?'
      }
    >
      <Textarea
        label="Reason"
        value={reason}
        error={error}
        onChange={(e) => setReason(e.currentTarget.value)}
      />
      <Group justify="flex-end" mt="md">
        <Button variant="default" onClick={close}>
          Keep payment
        </Button>
        <Button color="red" onClick={() => void submit()}>
          Confirm delete
        </Button>
      </Group>
    </Modal>
  );
}
