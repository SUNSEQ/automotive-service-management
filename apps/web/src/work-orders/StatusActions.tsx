import type { WorkOrderDetail, WorkOrderStatus } from '@asm/shared';
import { Alert, Anchor, Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { api } from '../api/client';
import { formatCurrency } from '../money';
import type { RunMutation } from './api';

/** Mirrors the API transition table (apps/api/src/work-orders/rules/status.ts). */
const FORWARD: Partial<Record<WorkOrderStatus, { to: WorkOrderStatus; label: string }>> = {
  ESTIMATE: { to: 'APPROVED', label: 'Approve' },
  APPROVED: { to: 'IN_PROGRESS', label: 'Start work' },
  IN_PROGRESS: { to: 'COMPLETED', label: 'Complete' },
};
const CAN_CANCEL: readonly WorkOrderStatus[] = ['ESTIMATE', 'APPROVED', 'IN_PROGRESS'];

export function StatusActions({ order, run }: { order: WorkOrderDetail; run: RunMutation }) {
  const [confirmCancel, setConfirmCancel] = useState(false);
  const forward = FORWARD[order.status];
  const canPrint = order.status !== 'INVOICED' && order.status !== 'CANCELLED';
  const transition = (to: WorkOrderStatus) =>
    run((version) =>
      api<WorkOrderDetail>('POST', `/work-orders/${order.id}/transitions`, {
        version,
        to,
      }),
    );

  return (
    <Stack gap="sm">
      {order.needsReapproval && order.approvedTotalCents !== null && (
        <Alert color="yellow" title="Re-approval needed">
          <Group>
            <Text size="sm">
              {`Total is ${formatCurrency(order.totals.totalCents - order.approvedTotalCents)} above what the customer approved (${formatCurrency(order.approvedTotalCents)}). Call the customer, then:`}
            </Text>
            <Button
              size="xs"
              onClick={() =>
                void run((version) =>
                  api<WorkOrderDetail>('POST', `/work-orders/${order.id}/approve-changes`, {
                    version,
                  }),
                )
              }
            >
              Customer approved changes
            </Button>
          </Group>
        </Alert>
      )}
      <Group>
        {forward && <Button onClick={() => void transition(forward.to)}>{forward.label}</Button>}
        {order.status === 'COMPLETED' && (
          <>
            <Button
              onClick={() =>
                void run((version) =>
                  api<WorkOrderDetail>('POST', `/work-orders/${order.id}/invoices`, { version }),
                )
              }
            >
              Issue invoice
            </Button>
            <Button variant="default" onClick={() => void transition('IN_PROGRESS')}>
              Reopen
            </Button>
          </>
        )}
        {CAN_CANCEL.includes(order.status) && (
          <Button color="red" variant="outline" onClick={() => setConfirmCancel(true)}>
            Cancel
          </Button>
        )}
        {canPrint && (
          <Anchor href={`/api/work-orders/${order.id}/estimate.pdf`} target="_blank" rel="noopener">
            Print estimate
          </Anchor>
        )}
      </Group>
      <Modal
        opened={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        title="Cancel this work order?"
      >
        <Group justify="flex-end">
          <Button variant="default" onClick={() => setConfirmCancel(false)}>
            Keep work order
          </Button>
          <Button
            color="red"
            onClick={() => {
              setConfirmCancel(false);
              void transition('CANCELLED');
            }}
          >
            Confirm cancel
          </Button>
        </Group>
      </Modal>
    </Stack>
  );
}
