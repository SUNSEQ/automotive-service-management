import { LocationInput } from '@asm/shared';
import type { Location } from '@asm/shared';
import {
  Alert,
  Badge,
  Button,
  Group,
  Modal,
  Stack,
  Switch,
  Table,
  TextInput,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { zodResolver } from 'mantine-form-zod-resolver';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiRequestError, fieldErrorsFrom } from '../api/client';
import {
  bpsToPercentString,
  centsToDollarString,
  dollarsToCents,
  formatCurrency,
  percentToBps,
} from './money';

type FormValues = {
  name: string;
  code: string;
  address: string;
  phone: string;
  taxRate: string;
  laborRate: string;
  laborTaxable: boolean;
  active: boolean;
};

function LocationForm({
  initial,
  formError,
  onSubmit,
}: {
  initial: Location | null;
  formError: string | null;
  onSubmit(input: LocationInput): Promise<void>;
}) {
  const form = useForm<FormValues>({
    initialValues: {
      name: initial?.name ?? '',
      code: initial?.code ?? '',
      address: initial?.address ?? '',
      phone: initial?.phone ?? '',
      taxRate: initial ? bpsToPercentString(initial.taxRateBps) : '0',
      laborRate: initial ? centsToDollarString(initial.laborRateCents) : '0.00',
      laborTaxable: initial?.laborTaxable ?? false,
      active: initial?.active ?? true,
    },
    validate: (v) => {
      const bps = percentToBps(v.taxRate);
      const cents = dollarsToCents(v.laborRate);
      const base = zodResolver(LocationInput)({
        name: v.name,
        code: v.code,
        address: v.address,
        phone: v.phone,
        taxRateBps: bps ?? 0,
        laborRateCents: cents ?? 0,
        laborTaxable: v.laborTaxable,
        active: v.active,
      });
      const errors: Record<string, React.ReactNode> = { ...base };
      delete errors.taxRateBps;
      delete errors.laborRateCents;
      if (bps === null) errors.taxRate = 'Enter a percentage with up to 2 decimals';
      else if (bps > 10000) errors.taxRate = 'Must be between 0 and 100';
      if (cents === null) errors.laborRate = 'Enter an amount with up to 2 decimals';
      return errors;
    },
  });

  const submit = form.onSubmit(async (v) => {
    try {
      await onSubmit({
        name: v.name,
        code: v.code,
        address: v.address,
        phone: v.phone,
        taxRateBps: percentToBps(v.taxRate) ?? 0,
        laborRateCents: dollarsToCents(v.laborRate) ?? 0,
        laborTaxable: v.laborTaxable,
        active: v.active,
      });
    } catch (err) {
      const fe = fieldErrorsFrom(err);
      if (fe.taxRateBps) fe.taxRate = fe.taxRateBps;
      if (fe.laborRateCents) fe.laborRate = fe.laborRateCents;
      form.setErrors(fe);
      if (!(err instanceof ApiRequestError)) throw err;
    }
  });

  return (
    <form onSubmit={submit} noValidate>
      <Stack>
        {formError && <Alert color="red">{formError}</Alert>}
        <TextInput label="Name" withAsterisk {...form.getInputProps('name')} />
        <TextInput
          label="Code"
          description="2-4 uppercase letters"
          withAsterisk
          {...form.getInputProps('code')}
        />
        <TextInput label="Address" {...form.getInputProps('address')} />
        <TextInput label="Phone" {...form.getInputProps('phone')} />
        <TextInput label="Tax rate (%)" inputMode="decimal" {...form.getInputProps('taxRate')} />
        <TextInput
          label="Labor rate ($ per hour)"
          inputMode="decimal"
          {...form.getInputProps('laborRate')}
        />
        <Switch
          label="Labor is taxable"
          {...form.getInputProps('laborTaxable', { type: 'checkbox' })}
        />
        <Switch label="Active" {...form.getInputProps('active', { type: 'checkbox' })} />
        <Button type="submit" loading={form.submitting}>
          Save
        </Button>
      </Stack>
    </form>
  );
}

export function LocationsPage() {
  const [locations, setLocations] = useState<Location[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Location | 'new' | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLocations(await api<Location[]>('GET', '/locations'));
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiRequestError ? err.error.message : 'Unable to load locations');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const close = () => {
    setEditing(null);
    setFormError(null);
  };

  const save = async (input: LocationInput) => {
    setFormError(null);
    try {
      if (editing === 'new') await api<Location>('POST', '/locations', input);
      else if (editing) await api<Location>('PUT', `/locations/${editing.id}`, input);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status !== 400) {
        setFormError(err.error.message);
        return;
      }
      throw err;
    }
    close();
    await load();
  };

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Locations</Title>
        <Button onClick={() => setEditing('new')}>New location</Button>
      </Group>
      {loadError && <Alert color="red">{loadError}</Alert>}
      <Table highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Name</Table.Th>
            <Table.Th>Code</Table.Th>
            <Table.Th>Tax rate</Table.Th>
            <Table.Th>Labor rate</Table.Th>
            <Table.Th>Active</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {locations.map((l) => (
            <Table.Tr key={l.id}>
              <Table.Td>{l.name}</Table.Td>
              <Table.Td>{l.code}</Table.Td>
              <Table.Td>{bpsToPercentString(l.taxRateBps)}%</Table.Td>
              <Table.Td>{formatCurrency(l.laborRateCents)}</Table.Td>
              <Table.Td>
                <Badge color={l.active ? 'green' : 'gray'}>
                  {l.active ? 'Active' : 'Inactive'}
                </Badge>
              </Table.Td>
              <Table.Td>
                <Button variant="subtle" size="xs" onClick={() => setEditing(l)}>
                  Edit
                </Button>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <Modal
        opened={editing !== null}
        onClose={close}
        title={editing === 'new' ? 'New location' : 'Edit location'}
      >
        {editing !== null && (
          <LocationForm
            initial={editing === 'new' ? null : editing}
            formError={formError}
            onSubmit={save}
          />
        )}
      </Modal>
    </Stack>
  );
}
