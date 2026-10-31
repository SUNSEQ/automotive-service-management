import type { Customer, CustomerInput, Page } from '@asm/shared';
import {
  Alert,
  Button,
  Group,
  Modal,
  Pagination,
  Stack,
  Table,
  TextInput,
  Title,
} from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiRequestError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { CustomerForm } from './CustomerForm';

const PAGE_SIZE = 25;

type CustomerRow = Customer & { vehicleCount: number };

export function CustomersPage() {
  const { user } = useAuth();
  const canWrite = user?.role !== 'TECHNICIAN';
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [debounced] = useDebouncedValue(search.trim(), 300);
  // The page is tied to the term it was chosen under, so a new term implies page 1.
  const [pageState, setPageState] = useState({ term: '', page: 1 });
  const page = pageState.term === debounced ? pageState.page : 1;
  const [creating, setCreating] = useState(false);

  const query = useQuery({
    queryKey: ['customers', { q: debounced, page, pageSize: PAGE_SIZE }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (debounced) qs.set('q', debounced);
      return api<Page<CustomerRow>>('GET', `/customers?${qs.toString()}`);
    },
    placeholderData: keepPreviousData,
  });
  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const loadError = query.error
    ? query.error instanceof ApiRequestError
      ? query.error.error.message
      : 'Unable to load customers'
    : null;

  const createMutation = useMutation({
    mutationFn: (input: CustomerInput) => api<Customer>('POST', '/customers', input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['customers'] }),
  });

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Customers</Title>
        {canWrite && <Button onClick={() => setCreating(true)}>New customer</Button>}
      </Group>
      <TextInput
        placeholder="Search by name, phone, email, plate or VIN"
        value={search}
        onChange={(e) => setSearch(e.currentTarget.value)}
      />
      {loadError && <Alert color="red">{loadError}</Alert>}
      <Table highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Name</Table.Th>
            <Table.Th>Company</Table.Th>
            <Table.Th>Phone</Table.Th>
            <Table.Th>Email</Table.Th>
            <Table.Th>Vehicles</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {items.map((c) => (
            <Table.Tr
              key={c.id}
              style={{ cursor: 'pointer' }}
              onClick={() => navigate(`/customers/${c.id}`)}
            >
              <Table.Td>
                {c.firstName} {c.lastName}
              </Table.Td>
              <Table.Td>{c.companyName ?? ''}</Table.Td>
              <Table.Td>{c.phone}</Table.Td>
              <Table.Td>{c.email ?? ''}</Table.Td>
              <Table.Td>{c.vehicleCount}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {total > PAGE_SIZE && (
        <Pagination
          value={page}
          onChange={(p) => setPageState({ term: debounced, page: p })}
          total={Math.ceil(total / PAGE_SIZE)}
        />
      )}
      <Modal opened={creating} onClose={() => setCreating(false)} title="New customer">
        {creating && (
          <CustomerForm
            onSubmit={async (input) => {
              const created = await createMutation.mutateAsync(input);
              setCreating(false);
              navigate(`/customers/${created.id}`);
            }}
          />
        )}
      </Modal>
    </Stack>
  );
}
