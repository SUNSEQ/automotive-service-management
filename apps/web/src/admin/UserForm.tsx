import { Role, UserCreateInput, UserUpdateInput } from '@asm/shared';
import type { User, UserCreateInput as UserCreateValues } from '@asm/shared';
import { Alert, Button, MultiSelect, NativeSelect, Stack, Switch, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import { zodResolver } from 'mantine-form-zod-resolver';
import { useState } from 'react';
import { applyServerError } from '../api/client';

export type LocationOption = { id: string; name: string; code: string };

export type UserFormValues = {
  name: string;
  email: string;
  role: Role;
  locationIds: string[];
  temporaryPassword: string;
  active: boolean;
};

type Props = {
  mode: 'create' | 'edit';
  locations: LocationOption[];
  initial?: User;
  /** Receives values already validated; locationIds is [] for ADMIN. */
  onSubmit(values: UserFormValues): Promise<void> | void;
};

export function UserForm({ mode, locations, initial, onSubmit }: Props) {
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<UserFormValues>({
    initialValues: {
      name: initial?.name ?? '',
      email: initial?.email ?? '',
      role: initial?.role ?? 'ADVISOR',
      locationIds: initial?.locationIds ?? [],
      temporaryPassword: '',
      active: initial?.active ?? true,
    },
    validate: zodResolver(mode === 'create' ? UserCreateInput : UserUpdateInput),
  });

  const isAdmin = form.values.role === 'ADMIN';

  const submit = form.onSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit({ ...values, locationIds: values.role === 'ADMIN' ? [] : values.locationIds });
    } catch (err) {
      applyServerError(err, Object.keys(form.values), form.setErrors, setFormError);
    }
  });

  return (
    <form onSubmit={submit} noValidate>
      <Stack>
        {formError && <Alert color="red">{formError}</Alert>}
        <TextInput label="Name" withAsterisk {...form.getInputProps('name')} />
        <TextInput label="Email" type="email" withAsterisk {...form.getInputProps('email')} />
        <NativeSelect
          label="Role"
          withAsterisk
          data={Role.options}
          {...form.getInputProps('role')}
        />
        {!isAdmin && (
          <MultiSelect
            label="Locations"
            data={locations.map((l) => ({ value: l.id, label: `${l.name} (${l.code})` }))}
            {...form.getInputProps('locationIds')}
          />
        )}
        {mode === 'create' ? (
          <TextInput
            label="Temporary password"
            description="At least 12 characters. The user must change it at first sign-in."
            withAsterisk
            {...form.getInputProps('temporaryPassword')}
          />
        ) : (
          <Switch label="Active" {...form.getInputProps('active', { type: 'checkbox' })} />
        )}
        <Button type="submit" loading={form.submitting}>
          {mode === 'create' ? 'Create user' : 'Save changes'}
        </Button>
      </Stack>
    </form>
  );
}

export function toCreatePayload(v: UserFormValues): UserCreateValues {
  return {
    name: v.name,
    email: v.email,
    role: v.role,
    locationIds: v.locationIds,
    temporaryPassword: v.temporaryPassword,
  };
}
