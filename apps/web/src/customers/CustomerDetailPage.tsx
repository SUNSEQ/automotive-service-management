import type { Customer, CustomerInput, Vehicle, VehicleInput } from '@asm/shared';
import {
  Alert,
  Anchor,
  Button,
  Card,
  Group,
  Modal,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiRequestError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { formatCurrency } from '../money';
import { useWorkOrders } from '../work-orders/api';
import { statusLabel } from '../work-orders/status';
import { CustomerForm } from './CustomerForm';
import { VehicleForm } from './VehicleForm';

type CustomerDetail = Customer & { vehicles: Vehicle[] };

type Dialog = { kind: 'customer' } | { kind: 'vehicle'; vehicle: Vehicle | null };

export function CustomerDetailPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const canWrite = user?.role !== 'TECHNICIAN';
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const query = useQuery({
    queryKey: ['customer', id],
    queryFn: () => api<CustomerDetail>('GET', `/customers/${id}`),
  });
  const customer = query.data;
  const workOrders = useWorkOrders({ customerId: id }, { enabled: id !== '' });

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['customer', id] }),
      queryClient.invalidateQueries({ queryKey: ['customers'] }),
    ]);
  };

  const updateCustomer = useMutation({
    mutationFn: (input: CustomerInput) => api<Customer>('PUT', `/customers/${id}`, input),
    onSuccess: invalidate,
  });
  const saveVehicle = useMutation({
    mutationFn: ({ vehicleId, input }: { vehicleId: string | null; input: VehicleInput }) =>
      vehicleId
        ? api<Vehicle>('PUT', `/vehicles/${vehicleId}`, input)
        : api<Vehicle>('POST', '/vehicles', input),
    onSuccess: invalidate,
  });

  const close = () => setDialog(null);

  if (query.error) {
    return (
      <Alert color="red">
        {query.error instanceof ApiRequestError
          ? query.error.error.message
          : 'Unable to load customer'}
      </Alert>
    );
  }
  if (!customer) return <Text>Loading...</Text>;

  return (
    <Stack>
      <Anchor component={Link} to="/customers" size="sm">
        Back to customers
      </Anchor>
      <Card withBorder>
        <Group justify="space-between" align="flex-start">
          <Stack gap={2}>
            <Title order={2}>
              {customer.firstName} {customer.lastName}
            </Title>
            {customer.companyName && <Text>{customer.companyName}</Text>}
            <Text>{customer.phone}</Text>
            {customer.email && <Text>{customer.email}</Text>}
            {customer.address && <Text>{customer.address}</Text>}
            {customer.notes && (
              <Text size="sm" c="dimmed">
                {customer.notes}
              </Text>
            )}
          </Stack>
          {canWrite && (
            <Button variant="default" onClick={() => setDialog({ kind: 'customer' })}>
              Edit customer
            </Button>
          )}
        </Group>
      </Card>

      <Group justify="space-between">
        <Title order={3}>Vehicles</Title>
        {canWrite && (
          <Button onClick={() => setDialog({ kind: 'vehicle', vehicle: null })}>Add vehicle</Button>
        )}
      </Group>
      <Table highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Vehicle</Table.Th>
            <Table.Th>Plate</Table.Th>
            <Table.Th>VIN</Table.Th>
            <Table.Th>Mileage</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {customer.vehicles.map((v) => (
            <Table.Tr key={v.id}>
              <Table.Td>
                {v.year} {v.make} {v.model}
              </Table.Td>
              <Table.Td>{v.licensePlate ?? ''}</Table.Td>
              <Table.Td>{v.vin ?? ''}</Table.Td>
              <Table.Td>{v.lastMileage != null ? v.lastMileage.toLocaleString() : ''}</Table.Td>
              <Table.Td>
                {canWrite && (
                  <Group gap="xs" wrap="nowrap">
                    <Button
                      component={Link}
                      to={`/work-orders/new?customerId=${customer.id}&vehicleId=${v.id}`}
                      variant="light"
                      size="xs"
                    >
                      New work order
                    </Button>
                    <Button
                      variant="subtle"
                      size="xs"
                      onClick={() => setDialog({ kind: 'vehicle', vehicle: v })}
                    >
                      Edit
                    </Button>
                  </Group>
                )}
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>

      <Title order={3}>Work orders</Title>
      <Table highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Number</Table.Th>
            <Table.Th>Status</Table.Th>
            <Table.Th>Total</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {(workOrders.data?.items ?? []).map((wo) => (
            <Table.Tr key={wo.id}>
              <Table.Td>
                <Anchor component={Link} to={`/work-orders/${wo.id}`}>
                  {wo.number}
                </Anchor>
              </Table.Td>
              <Table.Td>{statusLabel(wo.status)}</Table.Td>
              <Table.Td>{formatCurrency(wo.totalCents)}</Table.Td>
            </Table.Tr>
          ))}
          {workOrders.data?.items.length === 0 && (
            <Table.Tr>
              <Table.Td colSpan={3}>
                <Text c="dimmed">No work orders yet</Text>
              </Table.Td>
            </Table.Tr>
          )}
        </Table.Tbody>
      </Table>

      <Modal opened={dialog?.kind === 'customer'} onClose={close} title="Edit customer">
        {dialog?.kind === 'customer' && (
          <CustomerForm
            initial={customer}
            onSubmit={async (input) => {
              await updateCustomer.mutateAsync(input);
              close();
            }}
          />
        )}
      </Modal>
      <Modal
        opened={dialog?.kind === 'vehicle'}
        onClose={close}
        title={dialog?.kind === 'vehicle' && dialog.vehicle ? 'Edit vehicle' : 'Add vehicle'}
      >
        {dialog?.kind === 'vehicle' && (
          <VehicleForm
            customerId={customer.id}
            initial={dialog.vehicle ?? undefined}
            onSubmit={async (input) => {
              await saveVehicle.mutateAsync({ vehicleId: dialog.vehicle?.id ?? null, input });
              close();
            }}
          />
        )}
      </Modal>
    </Stack>
  );
}
