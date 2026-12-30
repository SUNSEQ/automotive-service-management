import { ResetPasswordInput } from '@asm/shared';
import type { Location, Page, User } from '@asm/shared';
import {
  Alert,
  Badge,
  Button,
  Group,
  Modal,
  Pagination,
  PasswordInput,
  Stack,
  Table,
  TextInput,
  Title,
} from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, ApiRequestError, applyServerError } from '../api/client';
import { toCreatePayload, UserForm } from './UserForm';
import type { UserFormValues } from './UserForm';

const PAGE_SIZE = 25;

type Dialog = { kind: 'create' } | { kind: 'edit'; user: User } | { kind: 'reset'; user: User };

function ResetPasswordForm({ onSubmit }: { onSubmit(password: string): Promise<void> }) {
  const [formError, setFormError] = useState<string | null>(null);
  const [pw, setPw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const parsed = ResetPasswordInput.safeParse({ temporaryPassword: pw });
        if (!parsed.success) {
          setError(parsed.error.issues[0]?.message ?? 'Invalid password');
          return;
        }
        setError(null);
        setBusy(true);
        setFormError(null);
        try {
          await onSubmit(pw);
        } catch (err) {
          applyServerError(
            err,
            ['temporaryPassword'],
            (fe) => setError(fe.temporaryPassword ?? null),
            setFormError,
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <Stack>
        {formError && <Alert color="red">{formError}</Alert>}
        <PasswordInput
          label="Temporary password"
          description="At least 12 characters. The user must change it at next sign-in."
          value={pw}
          onChange={(e) => setPw(e.currentTarget.value)}
          error={error}
        />
        <Button type="submit" loading={busy}>
          Reset password
        </Button>
      </Stack>
    </form>
  );
}

export function UsersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [debounced] = useDebouncedValue(search.trim(), 300);
  // The page is tied to the term it was chosen under, so a new term implies page 1
  // in the same render (no request is made with the new term and the old page).
  const [pageState, setPageState] = useState({ term: '', page: 1 });
  const page = pageState.term === debounced ? pageState.page : 1;
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const locationsQuery = useQuery({
    queryKey: ['locations'],
    queryFn: () => api<Location[]>('GET', '/locations'),
  });
  const locations = locationsQuery.data ?? [];

  const usersQuery = useQuery({
    queryKey: ['users', { q: debounced, page, pageSize: PAGE_SIZE }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (debounced) qs.set('q', debounced);
      return api<Page<User>>('GET', `/users?${qs.toString()}`);
    },
    placeholderData: keepPreviousData,
  });
  const users = usersQuery.data?.items ?? [];
  const total = usersQuery.data?.total ?? 0;
  const loadError =
    usersQuery.error || locationsQuery.error
      ? usersQuery.error instanceof ApiRequestError
        ? usersQuery.error.error.message
        : 'Unable to load data'
      : null;

  const close = () => setDialog(null);
  const invalidateUsers = () => queryClient.invalidateQueries({ queryKey: ['users'] });

  const createMutation = useMutation({
    mutationFn: (v: UserFormValues) => api<User>('POST', '/users', toCreatePayload(v)),
    onSuccess: invalidateUsers,
  });
  const editMutation = useMutation({
    mutationFn: ({ id, v }: { id: string; v: UserFormValues }) =>
      api<User>('PATCH', `/users/${id}`, {
        name: v.name,
        email: v.email,
        role: v.role,
        locationIds: v.locationIds,
        active: v.active,
      }),
    onSuccess: invalidateUsers,
  });
  const resetMutation = useMutation({
    mutationFn: ({ id, temporaryPassword }: { id: string; temporaryPassword: string }) =>
      api<void>('POST', `/users/${id}/reset-password`, { temporaryPassword }),
    onSuccess: invalidateUsers,
  });

  const locationName = (id: string) => locations.find((l) => l.id === id)?.code ?? id;
  const locationOptions = locations.map(({ id, name, code }) => ({ id, name, code }));

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Users</Title>
        <Button onClick={() => setDialog({ kind: 'create' })}>New user</Button>
      </Group>
      <TextInput
        placeholder="Search by name or email"
        value={search}
        onChange={(e) => setSearch(e.currentTarget.value)}
      />
      {loadError && <Alert color="red">{loadError}</Alert>}
      <Table highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Name</Table.Th>
            <Table.Th>Email</Table.Th>
            <Table.Th>Role</Table.Th>
            <Table.Th>Locations</Table.Th>
            <Table.Th>Active</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {users.map((u) => (
            <Table.Tr key={u.id}>
              <Table.Td>{u.name}</Table.Td>
              <Table.Td>{u.email}</Table.Td>
              <Table.Td>{u.role}</Table.Td>
              <Table.Td>
                {u.role === 'ADMIN' ? 'All' : u.locationIds.map(locationName).join(', ')}
              </Table.Td>
              <Table.Td>
                <Badge color={u.active ? 'green' : 'gray'}>
                  {u.active ? 'Active' : 'Inactive'}
                </Badge>
              </Table.Td>
              <Table.Td>
                <Group gap="xs" wrap="nowrap">
                  <Button
                    variant="subtle"
                    size="xs"
                    onClick={() => setDialog({ kind: 'edit', user: u })}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="subtle"
                    size="xs"
                    onClick={() => setDialog({ kind: 'reset', user: u })}
                  >
                    Reset password
                  </Button>
                </Group>
              </Table.Td>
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

      <Modal opened={dialog?.kind === 'create'} onClose={close} title="New user">
        {dialog?.kind === 'create' && (
          <UserForm
            mode="create"
            locations={locationOptions}
            onSubmit={async (v) => {
              await createMutation.mutateAsync(v);
              close();
            }}
          />
        )}
      </Modal>
      <Modal opened={dialog?.kind === 'edit'} onClose={close} title="Edit user">
        {dialog?.kind === 'edit' && (
          <UserForm
            mode="edit"
            initial={dialog.user}
            locations={locationOptions}
            onSubmit={async (v) => {
              await editMutation.mutateAsync({ id: dialog.user.id, v });
              close();
            }}
          />
        )}
      </Modal>
      <Modal opened={dialog?.kind === 'reset'} onClose={close} title="Reset password">
        {dialog?.kind === 'reset' && (
          <ResetPasswordForm
            onSubmit={async (temporaryPassword) => {
              await resetMutation.mutateAsync({ id: dialog.user.id, temporaryPassword });
              notifications.show({ message: `Password reset for ${dialog.user.name}` });
              close();
            }}
          />
        )}
      </Modal>
    </Stack>
  );
}
