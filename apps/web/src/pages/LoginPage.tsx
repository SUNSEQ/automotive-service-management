import { LoginInput } from '@asm/shared';
import {
  Alert,
  Button,
  Center,
  Paper,
  PasswordInput,
  Stack,
  TextInput,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { zodResolver } from 'mantine-form-zod-resolver';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ApiRequestError, fieldErrorsFrom } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { homePath } from '../auth/home';

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm({
    initialValues: { email: '', password: '' },
    validate: zodResolver(LoginInput),
  });

  if (user) {
    return (
      <Navigate to={user.mustChangePassword ? '/change-password' : homePath(user.role)} replace />
    );
  }

  const submit = form.onSubmit(async (values) => {
    setFormError(null);
    try {
      await login(values);
      navigate('/', { replace: true });
    } catch (err) {
      if (err instanceof ApiRequestError) {
        form.setErrors(fieldErrorsFrom(err));
        setFormError(
          err.error.code === 'INVALID_CREDENTIALS'
            ? 'Invalid email or password'
            : err.error.code === 'RATE_LIMITED'
              ? 'Too many attempts. Try again later.'
              : err.error.message,
        );
      } else {
        setFormError('Unable to reach the server');
      }
    }
  });

  return (
    <Center h="100vh">
      <Paper withBorder p="xl" w={380}>
        <form onSubmit={submit} noValidate>
          <Stack>
            <Title order={3}>Sign in</Title>
            {formError && <Alert color="red">{formError}</Alert>}
            <TextInput
              label="Email"
              type="email"
              autoComplete="username"
              {...form.getInputProps('email')}
            />
            <PasswordInput
              label="Password"
              autoComplete="current-password"
              {...form.getInputProps('password')}
            />
            <Button type="submit" loading={form.submitting}>
              Sign in
            </Button>
          </Stack>
        </form>
      </Paper>
    </Center>
  );
}
