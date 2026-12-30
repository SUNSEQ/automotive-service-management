import { WorkOrderCreateInput } from '@asm/shared';
import type { Customer, Vehicle } from '@asm/shared';
import {
  Alert,
  Button,
  Card,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, applyServerError } from '../api/client';
import { useCurrentLocation } from '../auth/LocationContext';
import { firstZodErrors } from '../customers/formUtils';
import { useCreateWorkOrder } from './api';

type Values = { vehicleId: string; mileageIn: string; complaint: string };

export function NewWorkOrderPage() {
  const [params] = useSearchParams();
  const customerId = params.get('customerId') ?? '';
  const { locationId } = useCurrentLocation();
  const navigate = useNavigate();
  const create = useCreateWorkOrder();
  const [formError, setFormError] = useState<string | null>(null);

  const customerQuery = useQuery({
    queryKey: ['customer', customerId],
    queryFn: () => api<Customer & { vehicles: Vehicle[] }>('GET', `/customers/${customerId}`),
    enabled: customerId !== '',
  });
  const customer = customerQuery.data;

  const toInput = (v: Values) => ({
    locationId,
    customerId,
    vehicleId: v.vehicleId,
    mileageIn: v.mileageIn.trim() === '' ? undefined : Number(v.mileageIn),
    complaint: v.complaint,
  });

  const form = useForm<Values>({
    initialValues: {
      vehicleId: params.get('vehicleId') ?? '',
      mileageIn: '',
      complaint: '',
    },
    validate: (v) => {
      const r = WorkOrderCreateInput.safeParse(toInput(v));
      return r.success ? {} : firstZodErrors(r.error);
    },
  });

  const submit = form.onSubmit(async (values) => {
    setFormError(null);
    try {
      const detail = await create.mutateAsync(WorkOrderCreateInput.parse(toInput(values)));
      navigate(`/work-orders/${detail.id}`);
    } catch (err) {
      applyServerError(err, Object.keys(form.values), form.setErrors, setFormError);
    }
  });

  if (!customerId) return <Alert color="red">Choose a customer and vehicle first.</Alert>;

  return (
    <Stack maw={600}>
      <Title order={2}>New work order</Title>
      {customer && (
        <Card withBorder>
          <Text fw={500}>
            {customer.firstName} {customer.lastName}
          </Text>
        </Card>
      )}
      <form onSubmit={submit} noValidate>
        <Stack>
          {formError && <Alert color="red">{formError}</Alert>}
          <Select
            label="Vehicle"
            withAsterisk
            data={(customer?.vehicles ?? []).map((v) => ({
              value: v.id,
              label: `${v.year} ${v.make} ${v.model}${v.licensePlate ? ` \u00b7 ${v.licensePlate}` : ''}`,
            }))}
            {...form.getInputProps('vehicleId')}
          />
          <TextInput
            label="Mileage in"
            withAsterisk
            inputMode="numeric"
            {...form.getInputProps('mileageIn')}
          />
          <Textarea
            label="Complaint"
            withAsterisk
            autosize
            minRows={3}
            {...form.getInputProps('complaint')}
          />
          <Button type="submit" loading={form.submitting} disabled={locationId === ''}>
            Create work order
          </Button>
        </Stack>
      </form>
    </Stack>
  );
}
