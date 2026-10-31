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
import { useCallback, useEffect, useState } from 'react';
import { api, ApiRequestError } from '../api/client';
import { toCreatePayload, UserForm } from './UserForm';
import type { UserFormValues } from './UserForm';

const PAGE_SIZE = 25;

type Dialog = { kind: 'create' } | { kind: 'edit'; user: User } | { kind: 'reset'; user: User };

function ResetPasswordForm({
  formError,
  onSubmit,
}: {
  formError: string | null;
  onSubmit(password: string): Promise<void>;
}) {
  const [pw, setPw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (pw.length < 12) {
          setError('Password must be at least 12 characters');
          return;
        }
        setError(null);
        setBusy(true);
        try {
          await onSubmit(pw);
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
  const [users, setUsers] = useState<User[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debounced] = useDebouncedValue(search, 300);
  const [locations, setLocations] = useState<Location[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [debounced]);

  useEffect(() => {
    api<Location[]>('GET', '/locations')
      .then(setLocations)
      .catch(() => setLoadError('Unable to load locations'));
  }, []);

  const load = useCallback(async () => {
    const qs = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (debounced.trim()) qs.set('q', debounced.trim());
    try {
      const res = await api<Page<User>>('GET', `/users?${qs.toString()}`);
      setUsers(res.items);
      setTotal(res.total);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiRequestError ? err.error.message : 'Unable to load users');
    }
  }, [page, debounced]);

  useEffect(() => {
    void load();
  }, [load]);

  const close = () => {
    setDialog(null);
    setFormError(null);
  };

  /** Runs a mutation; shows server messages for non-400 errors, rethrows 400 for field mapping. */
  const run = async (fn: () => Promise<unknown>) => {
    setFormError(null);
    try {
      await fn();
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
        <Pagination value={page} onChange={setPage} total={Math.ceil(total / PAGE_SIZE)} />
      )}

      <Modal opened={dialog?.kind === 'create'} onClose={close} title="New user">
        {dialog?.kind === 'create' && (
          <UserForm
            mode="create"
            locations={locationOptions}
            formError={formError}
            onSubmit={(v: UserFormValues) =>
              run(() => api<User>('POST', '/users', toCreatePayload(v)))
            }
          />
        )}
      </Modal>
      <Modal opened={dialog?.kind === 'edit'} onClose={close} title="Edit user">
        {dialog?.kind === 'edit' && (
          <UserForm
            mode="edit"
            initial={dialog.user}
            locations={locationOptions}
            formError={formError}
            onSubmit={(v: UserFormValues) =>
              run(() =>
                api<User>('PATCH', `/users/${dialog.user.id}`, {
                  name: v.name,
                  email: v.email,
                  role: v.role,
                  locationIds: v.locationIds,
                  active: v.active,
                }),
              )
            }
          />
        )}
      </Modal>
      <Modal opened={dialog?.kind === 'reset'} onClose={close} title="Reset password">
        {dialog?.kind === 'reset' && (
          <ResetPasswordForm
            formError={formError}
            onSubmit={(temporaryPassword) =>
              run(async () => {
                await api<void>('POST', `/users/${dialog.user.id}/reset-password`, {
                  temporaryPassword,
                });
                notifications.show({ message: `Password reset for ${dialog.user.name}` });
              })
            }
          />
        )}
      </Modal>
    </Stack>
  );
}
