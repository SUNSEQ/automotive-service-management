import { CustomerInput } from '@asm/shared';
import type { Customer } from '@asm/shared';
import { Alert, Button, Group, Stack, Textarea, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useState } from 'react';
import { applyServerError } from '../api/client';
import { blankToUndefined, firstZodErrors } from './formUtils';

export type CustomerFormValues = {
  firstName: string;
  lastName: string;
  companyName: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
};

type Props = {
  initial?: Customer;
  /** Receives schema-parsed input; blank optionals are omitted. */
  onSubmit(input: CustomerInput): Promise<void> | void;
};

function toInput(v: CustomerFormValues) {
  return {
    firstName: v.firstName,
    lastName: v.lastName,
    companyName: blankToUndefined(v.companyName),
    phone: v.phone,
    email: blankToUndefined(v.email),
    address: blankToUndefined(v.address),
    notes: blankToUndefined(v.notes),
  };
}

export function CustomerForm({ initial, onSubmit }: Props) {
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<CustomerFormValues>({
    initialValues: {
      firstName: initial?.firstName ?? '',
      lastName: initial?.lastName ?? '',
      companyName: initial?.companyName ?? '',
      phone: initial?.phone ?? '',
      email: initial?.email ?? '',
      address: initial?.address ?? '',
      notes: initial?.notes ?? '',
    },
    validate: (v) => {
      const r = CustomerInput.safeParse(toInput(v));
      return r.success ? {} : firstZodErrors(r.error);
    },
  });

  const submit = form.onSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit(CustomerInput.parse(toInput(values)));
    } catch (err) {
      applyServerError(err, Object.keys(form.values), form.setErrors, setFormError);
    }
  });

  return (
    <form onSubmit={submit} noValidate>
      <Stack>
        {formError && <Alert color="red">{formError}</Alert>}
        <Group grow align="flex-start">
          <TextInput label="First name" withAsterisk {...form.getInputProps('firstName')} />
          <TextInput label="Last name" withAsterisk {...form.getInputProps('lastName')} />
        </Group>
        <TextInput label="Company" {...form.getInputProps('companyName')} />
        <TextInput label="Phone" withAsterisk {...form.getInputProps('phone')} />
        <TextInput label="Email" type="email" {...form.getInputProps('email')} />
        <TextInput label="Address" {...form.getInputProps('address')} />
        <Textarea label="Notes" autosize minRows={2} {...form.getInputProps('notes')} />
        <Button type="submit" loading={form.submitting}>
          Save customer
        </Button>
      </Stack>
    </form>
  );
}
