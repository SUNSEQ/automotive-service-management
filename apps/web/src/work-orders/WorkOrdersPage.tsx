import { WorkOrderStatus } from '@asm/shared';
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
import { useAuth } from '../auth/AuthContext';
import { useCurrentLocation } from '../auth/LocationContext';
import { formatCurrency } from '../money';
import { useWorkOrders } from './api';
import { statusLabel } from './status';

const PAGE_SIZE = 25;

const STATUS_OPTIONS = WorkOrderStatus.options.map((s) => ({ value: s, label: statusLabel(s) }));

export function WorkOrdersPage() {
  const { user } = useAuth();
  const { locationId } = useCurrentLocation();
  const [filter, setFilter] = useState<{
    status: WorkOrderStatus | null;
    page: number;
    pageLocation: string;
  }>({ status: null, page: 1, pageLocation: locationId });
  // A page number belongs to the location it was chosen in; another location starts at 1.
  const page = filter.pageLocation === locationId ? filter.page : 1;
  const isTech = user?.role === 'TECHNICIAN';

  const query = useWorkOrders(
    {
      locationId,
      status: filter.status ?? undefined,
      page,
      pageSize: PAGE_SIZE,
    },
    { enabled: locationId !== '' },
  );
  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const loadError = query.error
    ? query.error instanceof ApiRequestError
      ? query.error.error.message
      : 'Unable to load work orders'
    : null;

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>{isTech ? 'My jobs' : 'Work orders'}</Title>
        <Select
          aria-label="Status"
          placeholder="All statuses"
          clearable
          w={200}
          data={STATUS_OPTIONS}
          value={filter.status}
          onChange={(v) =>
            setFilter({ status: v as WorkOrderStatus | null, page: 1, pageLocation: locationId })
          }
        />
      </Group>
      {loadError && <Alert color="red">{loadError}</Alert>}
      <Table highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Number</Table.Th>
            <Table.Th>Customer</Table.Th>
            <Table.Th>Vehicle</Table.Th>
            <Table.Th>Status</Table.Th>
            <Table.Th>Promised</Table.Th>
            <Table.Th>Total</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {items.map((wo) => (
            <Table.Tr key={wo.id}>
              <Table.Td>
                <Anchor component={Link} to={`/work-orders/${wo.id}`}>
                  {wo.number}
                </Anchor>
              </Table.Td>
              <Table.Td>{wo.customer.name}</Table.Td>
              <Table.Td>{wo.vehicle.label}</Table.Td>
              <Table.Td>
                <Group gap="xs">
                  <Badge variant="light">{statusLabel(wo.status)}</Badge>
                  {wo.needsReapproval && <Badge color="orange">Needs re-approval</Badge>}
                </Group>
              </Table.Td>
              <Table.Td>{wo.promisedAt ? new Date(wo.promisedAt).toLocaleString() : ''}</Table.Td>
              <Table.Td>{formatCurrency(wo.totalCents)}</Table.Td>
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
