import { VehicleInput } from '@asm/shared';
import type { Vehicle } from '@asm/shared';
import { Alert, Button, Group, Stack, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useState } from 'react';
import { ApiRequestError, applyServerError } from '../api/client';
import { blankToUndefined, firstZodErrors } from './formUtils';

export type VehicleFormValues = {
  vin: string;
  year: string;
  make: string;
  model: string;
  trim: string;
  licensePlate: string;
  color: string;
  lastMileage: string;
};

type Props = {
  customerId: string;
  initial?: Vehicle;
  /** Receives schema-parsed input: VIN uppercased (or null), blank optionals omitted. */
  onSubmit(input: VehicleInput): Promise<void> | void;
};

function toNumber(s: string): number | undefined {
  const t = s.trim();
  return t === '' ? undefined : Number(t);
}

function toInput(customerId: string, v: VehicleFormValues) {
  return {
    customerId,
    vin: v.vin,
    year: toNumber(v.year),
    make: v.make,
    model: v.model,
    trim: blankToUndefined(v.trim),
    licensePlate: blankToUndefined(v.licensePlate),
    color: blankToUndefined(v.color),
    lastMileage: toNumber(v.lastMileage),
  };
}

export function VehicleForm({ customerId, initial, onSubmit }: Props) {
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<VehicleFormValues>({
    initialValues: {
      vin: initial?.vin ?? '',
      year: initial ? String(initial.year) : '',
      make: initial?.make ?? '',
      model: initial?.model ?? '',
      trim: initial?.trim ?? '',
      licensePlate: initial?.licensePlate ?? '',
      color: initial?.color ?? '',
      lastMileage: initial?.lastMileage != null ? String(initial.lastMileage) : '',
    },
    validate: (v) => {
      const r = VehicleInput.safeParse(toInput(customerId, v));
      return r.success ? {} : firstZodErrors(r.error);
    },
  });

  const submit = form.onSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit(VehicleInput.parse(toInput(customerId, values)));
    } catch (err) {
      // 409 VIN_TAKEN carries no fieldErrors: surface it on the VIN input.
      if (err instanceof ApiRequestError && err.error.code === 'VIN_TAKEN') {
        form.setFieldError('vin', err.message);
        return;
      }
      applyServerError(err, Object.keys(form.values), form.setErrors, setFormError);
    }
  });

  return (
    <form onSubmit={submit} noValidate>
      <Stack>
        {formError && <Alert color="red">{formError}</Alert>}
        <TextInput
          label="VIN"
          description="17 characters, optional"
          {...form.getInputProps('vin')}
        />
        <Group grow align="flex-start">
          <TextInput
            label="Year"
            withAsterisk
            inputMode="numeric"
            {...form.getInputProps('year')}
          />
          <TextInput label="Make" withAsterisk {...form.getInputProps('make')} />
          <TextInput label="Model" withAsterisk {...form.getInputProps('model')} />
        </Group>
        <Group grow align="flex-start">
          <TextInput label="Trim" {...form.getInputProps('trim')} />
          <TextInput label="Color" {...form.getInputProps('color')} />
        </Group>
        <Group grow align="flex-start">
          <TextInput label="License plate" {...form.getInputProps('licensePlate')} />
          <TextInput
            label="Last mileage"
            inputMode="numeric"
            {...form.getInputProps('lastMileage')}
          />
        </Group>
        <Button type="submit" loading={form.submitting}>
          Save vehicle
        </Button>
      </Stack>
    </form>
  );
}
