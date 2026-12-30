import type { Invoice } from '@asm/shared';
import { Anchor, Stack, Table, Text, Title } from '@mantine/core';

export function InvoiceHistory({ orderId, invoices }: { orderId: string; invoices: Invoice[] }) {
  if (invoices.length === 0) return null;
  return (
    <Stack gap="xs">
      <Title order={4}>Void invoices</Title>
      <Table>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Invoice</Table.Th>
            <Table.Th>Voided</Table.Th>
            <Table.Th>Voided by</Table.Th>
            <Table.Th>Reason</Table.Th>
            <Table.Th>PDF</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {invoices.map((i) => (
            <Table.Tr key={i.id}>
              <Table.Td>{i.number}</Table.Td>
              <Table.Td>{i.voidedAt ? new Date(i.voidedAt).toLocaleDateString() : ''}</Table.Td>
              <Table.Td>{i.voidedBy?.name ?? ''}</Table.Td>
              <Table.Td>
                <Text size="sm">{i.voidReason}</Text>
              </Table.Td>
              <Table.Td>
                <Anchor
                  href={`/api/work-orders/${orderId}/invoices/${i.id}/invoice.pdf`}
                  target="_blank"
                  rel="noopener"
                >
                  {`PDF ${i.number}`}
                </Anchor>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Stack>
  );
}
