import { ChangePasswordInput } from '@asm/shared';
import { Alert, Button, Center, Paper, PasswordInput, Stack, Title } from '@mantine/core';
import { useForm } from '@mantine/form';
import { zodResolver } from 'mantine-form-zod-resolver';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiRequestError, fieldErrorsFrom } from '../api/client';
import { useAuth } from '../auth/AuthContext';

export function ChangePasswordPage() {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm({
    initialValues: { currentPassword: '', newPassword: '' },
    validate: zodResolver(ChangePasswordInput),
  });

  const submit = form.onSubmit(async (values) => {
    setFormError(null);
    try {
      await api<void>('POST', '/auth/change-password', values);
      await refresh();
      navigate('/customers', { replace: true });
    } catch (err) {
      if (err instanceof ApiRequestError) {
        form.setErrors(fieldErrorsFrom(err));
        setFormError(
          err.error.code === 'INVALID_CREDENTIALS'
            ? 'Current password is incorrect'
            : err.error.message,
        );
      } else {
        setFormError('Unable to reach the server');
      }
    }
  });

  return (
    <Center mt="xl">
      <Paper withBorder p="xl" w={420}>
        <form onSubmit={submit} noValidate>
          <Stack>
            <Title order={3}>Change password</Title>
            {formError && <Alert color="red">{formError}</Alert>}
            <PasswordInput
              label="Current password"
              autoComplete="current-password"
              {...form.getInputProps('currentPassword')}
            />
            <PasswordInput
              label="New password (min 12 characters)"
              autoComplete="new-password"
              {...form.getInputProps('newPassword')}
            />
            <Button type="submit" loading={form.submitting}>
              Change password
            </Button>
          </Stack>
        </form>
      </Paper>
    </Center>
  );
}
