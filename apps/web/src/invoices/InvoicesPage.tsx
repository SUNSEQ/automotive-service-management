import type { InvoiceListStatus } from '@asm/shared';
import {
  Alert,
  Anchor,
  Badge,
  Group,
  Pagination,
  Select,
  Stack,
  Table,
  Title,
} from '@mantine/core';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiRequestError } from '../api/client';
import { useCurrentLocation } from '../auth/LocationContext';
import { formatCurrency } from '../money';
import { useInvoices } from './api';
import { INVOICE_LIST_STATUS_OPTIONS, INVOICE_STATUS_LABEL } from './status';

const PAGE_SIZE = 25;

export function InvoicesPage() {
  const { locationId } = useCurrentLocation();
  const [filter, setFilter] = useState<{
    status: InvoiceListStatus;
    page: number;
    pageLocation: string;
  }>({ status: 'OUTSTANDING', page: 1, pageLocation: locationId });
  // A page number belongs to the location it was chosen in; another location starts at 1.
  const page = filter.pageLocation === locationId ? filter.page : 1;

  const query = useInvoices(
    { locationId, status: filter.status, page, pageSize: PAGE_SIZE },
    { enabled: locationId !== '' },
  );
  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const loadError = query.error
    ? query.error instanceof ApiRequestError
      ? query.error.error.message
      : 'Unable to load invoices'
    : null;

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Invoices</Title>
        <Select
          aria-label="Status"
          w={200}
          allowDeselect={false}
          data={INVOICE_LIST_STATUS_OPTIONS}
          value={filter.status}
          onChange={(v) =>
            v && setFilter({ status: v as InvoiceListStatus, page: 1, pageLocation: locationId })
          }
        />
      </Group>
      {loadError && <Alert color="red">{loadError}</Alert>}
      <Table highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Number</Table.Th>
            <Table.Th>Work order</Table.Th>
            <Table.Th>Customer</Table.Th>
            <Table.Th>Issued</Table.Th>
            <Table.Th>Total</Table.Th>
            <Table.Th>Balance</Table.Th>
            <Table.Th>Status</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {items.map((inv) => (
            <Table.Tr key={inv.id}>
              <Table.Td>{inv.number}</Table.Td>
              <Table.Td>
                <Anchor component={Link} to={`/work-orders/${inv.workOrder.id}`}>
                  {inv.workOrder.number}
                </Anchor>
              </Table.Td>
              <Table.Td>{inv.customerName}</Table.Td>
              <Table.Td>{new Date(inv.issuedAt).toLocaleDateString()}</Table.Td>
              <Table.Td>{formatCurrency(inv.totalCents)}</Table.Td>
              <Table.Td>{formatCurrency(inv.balanceCents)}</Table.Td>
              <Table.Td>
                <Badge variant="light">{INVOICE_STATUS_LABEL[inv.status]}</Badge>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {total > PAGE_SIZE && (
        <Pagination
          value={page}
          onChange={(p) => setFilter((f) => ({ ...f, page: p, pageLocation: locationId }))}
          total={Math.ceil(total / PAGE_SIZE)}
        />
      )}
    </Stack>
  );
}
