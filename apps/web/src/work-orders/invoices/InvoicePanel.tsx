import type { Invoice, WorkOrderDetail } from '@asm/shared';
import { Anchor, Badge, Button, Group, Modal, Stack, Table, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { api } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { formatCurrency } from '../../money';
import type { RunMutation } from '../api';
import { InvoiceHistory } from './InvoiceHistory';
import { PaymentForm } from './PaymentForm';
import { VoidInvoiceModal } from './VoidInvoiceModal';

const STATUS_LABEL = {
  UNPAID: 'Unpaid',
  PARTLY_PAID: 'Partly paid',
  PAID: 'Paid',
  VOID: 'Void',
} as const;

/** Mirrors the API role lists: ADMIN and MANAGER delete payments and void invoices. */
const MANAGER_ROLES = ['ADMIN', 'MANAGER'];

export function InvoicePanel({ order, run }: { order: WorkOrderDetail; run: RunMutation }) {
  const { user } = useAuth();
  const [voiding, setVoiding] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  if (user?.role === 'TECHNICIAN') return null;
  const active: Invoice | undefined = order.invoices.find((i) => i.voidedAt === null);
  const voided = order.invoices.filter((i) => i.voidedAt !== null);
  if (!active && voided.length === 0) return null;
  const isManager = user !== undefined && user !== null && MANAGER_ROLES.includes(user.role);

  return (
    <Stack>
      {active && (
        <Stack gap="xs">
          <Group>
            <Title order={3}>{`Invoice ${active.number}`}</Title>
            <Badge>{STATUS_LABEL[active.status]}</Badge>
            <Text size="sm">{`Issued ${new Date(active.issuedAt).toLocaleDateString()}`}</Text>
            <Anchor
              href={`/api/work-orders/${order.id}/invoices/${active.id}/invoice.pdf`}
              target="_blank"
              rel="noopener"
            >
              Print invoice
            </Anchor>
          </Group>
          <Text>{`Labor: ${formatCurrency(active.laborCents)}`}</Text>
          <Text>{`Parts: ${formatCurrency(active.partsCents)}`}</Text>
          <Text>{`Tax: ${formatCurrency(active.taxCents)}`}</Text>
          <Text fw={600}>{`Total: ${formatCurrency(active.totalCents)}`}</Text>
          <Text>{`Paid: ${formatCurrency(active.paidCents)}`}</Text>
          <Text fw={600}>{`Balance due: ${formatCurrency(active.balanceCents)}`}</Text>

          {active.payments.length > 0 && (
            <Table>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Received</Table.Th>
                  <Table.Th>Method</Table.Th>
                  <Table.Th>Reference</Table.Th>
                  <Table.Th>Amount</Table.Th>
                  <Table.Th>Recorded by</Table.Th>
                  {isManager && <Table.Th />}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {active.payments.map((p) => (
                  <Table.Tr key={p.id}>
                    <Table.Td>{p.receivedOn}</Table.Td>
                    <Table.Td>{p.method}</Table.Td>
                    <Table.Td>{p.reference ?? ''}</Table.Td>
                    <Table.Td>{formatCurrency(p.amountCents)}</Table.Td>
                    <Table.Td>{p.recordedBy.name}</Table.Td>
                    {isManager && (
                      <Table.Td>
                        <Button
                          size="xs"
                          color="red"
                          variant="subtle"
                          onClick={() => setDeleting(p.id)}
                        >
                          Delete payment
                        </Button>
                      </Table.Td>
                    )}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          )}

          {active.balanceCents > 0 && (
            <PaymentForm
              key={`${active.id}-${active.paidCents}`}
              orderId={order.id}
              invoice={active}
              run={run}
            />
          )}

          {isManager && (
            <Group>
              <Button
                color="red"
                variant="outline"
                disabled={active.payments.length > 0}
                onClick={() => setVoiding(true)}
              >
                Void invoice
              </Button>
              {active.payments.length > 0 && (
                <Text size="sm" c="dimmed">
                  Delete payments before voiding
                </Text>
              )}
            </Group>
          )}

          <VoidInvoiceModal
            orderId={order.id}
            invoice={active}
            opened={voiding}
            onClose={() => setVoiding(false)}
            run={run}
          />
          <Modal
            opened={deleting !== null}
            onClose={() => setDeleting(null)}
            title="Delete this payment?"
          >
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setDeleting(null)}>
                Keep payment
              </Button>
              <Button
                color="red"
                onClick={() => {
                  const paymentId = deleting;
                  setDeleting(null);
                  void run((version) =>
                    api<WorkOrderDetail>(
                      'DELETE',
                      `/work-orders/${order.id}/invoices/${active.id}/payments/${paymentId}?version=${version}`,
                    ),
                  );
                }}
              >
                Confirm delete
              </Button>
            </Group>
          </Modal>
        </Stack>
      )}
      <InvoiceHistory orderId={order.id} invoices={voided} />
    </Stack>
  );
}
