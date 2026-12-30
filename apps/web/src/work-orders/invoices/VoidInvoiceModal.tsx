import type { Invoice, WorkOrderDetail } from '@asm/shared';
import { Button, Group, Modal, Textarea } from '@mantine/core';
import { useState } from 'react';
import { api } from '../../api/client';
import type { RunMutation } from '../api';

export function VoidInvoiceModal({
  orderId,
  invoice,
  opened,
  onClose,
  run,
}: {
  orderId: string;
  invoice: Invoice;
  opened: boolean;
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
    const trimmed = reason.trim();
    if (trimmed === '') return setError('Reason is required');
    if (trimmed.length > 500) return setError('Reason must be 500 characters or fewer');
    setError(null);
    const ok = await run((version) =>
      api<WorkOrderDetail>('POST', `/work-orders/${orderId}/invoices/${invoice.id}/void`, {
        version,
        reason: trimmed,
      }),
    );
    if (ok) close();
  };

  return (
    <Modal opened={opened} onClose={close} title={`Void invoice ${invoice.number}?`}>
      <Textarea
        label="Reason"
        value={reason}
        error={error}
        onChange={(e) => setReason(e.currentTarget.value)}
      />
      <Group justify="flex-end" mt="md">
        <Button variant="default" onClick={close}>
          Keep invoice
        </Button>
        <Button color="red" onClick={() => void submit()}>
          Confirm void
        </Button>
      </Group>
    </Modal>
  );
}
