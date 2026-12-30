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
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, applyServerError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useCurrentLocation } from '../auth/LocationContext';
import { firstZodErrors } from '../customers/formUtils';
import { useAdvisors, useCreateWorkOrder } from './api';
import { fromLocalInput } from './datetime';

type Values = {
  vehicleId: string;
  mileageIn: string;
  complaint: string;
  advisorId: string;
  promisedAt: string;
};

export function NewWorkOrderPage() {
  const [params] = useSearchParams();
  const customerId = params.get('customerId') ?? '';
  const { locationId } = useCurrentLocation();
  const navigate = useNavigate();
  const create = useCreateWorkOrder();
  const { user } = useAuth();
  const canPickAdvisor = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const advisors = useAdvisors(locationId, canPickAdvisor).data;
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
    advisorId: canPickAdvisor && v.advisorId !== '' ? v.advisorId : undefined,
    promisedAt: fromLocalInput(v.promisedAt) ?? undefined,
  });

  const form = useForm<Values>({
    initialValues: {
      vehicleId: params.get('vehicleId') ?? '',
      mileageIn: '',
      complaint: '',
      advisorId: '',
      promisedAt: '',
    },
    validate: (v) => {
      const r = WorkOrderCreateInput.safeParse(toInput(v));
      return r.success ? {} : firstZodErrors(r.error);
    },
  });

  // Default the advisor to the current user once the list arrives, if they are in it.
  const setFieldValue = form.setFieldValue;
  useEffect(() => {
    if (
      advisors &&
      user &&
      form.values.advisorId === '' &&
      advisors.some((a) => a.id === user.id)
    ) {
      setFieldValue('advisorId', user.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advisors, user?.id]);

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
          {canPickAdvisor && (
            <Select
              label="Advisor"
              data={(advisors ?? []).map((a) => ({ value: a.id, label: a.name }))}
              {...form.getInputProps('advisorId')}
            />
          )}
          <TextInput type="datetime-local" label="Promised" {...form.getInputProps('promisedAt')} />
          <Button type="submit" loading={form.submitting} disabled={locationId === ''}>
            Create work order
          </Button>
        </Stack>
      </form>
    </Stack>
  );
}
