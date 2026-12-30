import type { WorkOrderDetail } from '@asm/shared';
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Group,
  Loader,
  Modal,
  Stack,
  Text,
  TextInput,
  Textarea,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiRequestError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { formatCurrency } from '../money';
import { useWorkOrder, useWorkOrderMutation } from './api';
import type { RunMutation } from './api';
import { JobCard } from './JobCard';
import { StatusActions } from './StatusActions';
import { statusLabel } from './status';
import { TotalsPanel } from './TotalsPanel';

/** Mirrors assertEditable in apps/api/src/work-orders/work-orders.service.ts. */
const EDITABLE = ['ESTIMATE', 'APPROVED', 'IN_PROGRESS'];

function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function errorMessage(err: unknown): string {
  if (!(err instanceof ApiRequestError)) return 'Unable to reach the server';
  const first = Object.values(err.error.fieldErrors ?? {})[0]?.[0];
  return first ? `${err.error.message}: ${first}` : err.error.message;
}

function HeaderEditor({
  order,
  run,
  onDone,
}: {
  order: WorkOrderDetail;
  run: RunMutation;
  onDone(): void;
}) {
  const [mileage, setMileage] = useState(String(order.mileageIn));
  const [complaint, setComplaint] = useState(order.complaint);
  const [promised, setPromised] = useState(toLocalInput(order.promisedAt));
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!/^\d+$/.test(mileage.trim())) return setError('Mileage must be a whole number');
    if (complaint.trim() === '') return setError('Complaint is required');
    setError(null);
    const ok = await run((version) =>
      api<WorkOrderDetail>('PATCH', `/work-orders/${order.id}`, {
        version,
        mileageIn: Number(mileage),
        complaint: complaint.trim(),
        promisedAt: promised === '' ? null : new Date(promised).toISOString(),
      }),
    );
    if (ok) onDone();
  };

  return (
    <Stack>
      <TextInput
        label="Mileage in"
        value={mileage}
        onChange={(e) => setMileage(e.currentTarget.value)}
      />
      <Textarea
        label="Complaint"
        value={complaint}
        onChange={(e) => setComplaint(e.currentTarget.value)}
      />
      <TextInput
        type="datetime-local"
        label="Promised time"
        value={promised}
        onChange={(e) => setPromised(e.currentTarget.value)}
      />
      {error && (
        <Text c="red" size="sm">
          {error}
        </Text>
      )}
      <Group>
        <Button onClick={() => void save()}>Save details</Button>
        <Button variant="default" onClick={onDone}>
          Cancel
        </Button>
      </Group>
    </Stack>
  );
}

export function WorkOrderPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const query = useWorkOrder(id);
  const queryClient = useQueryClient();
  const mutation = useWorkOrderMutation((fn: () => Promise<WorkOrderDetail>) => fn());
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const [reloadKey, setReloadKey] = useState(0);
  const [stale, setStale] = useState(false);
  const [editingHeader, setEditingHeader] = useState(false);
  const [newJob, setNewJob] = useState<string | null>(null);

  const isTech = user?.role === 'TECHNICIAN';
  const order = query.data;

  /** Serialized: each call waits for the previous one and reads the latest cached version. */
  const run: RunMutation = (fn) => {
    // An unexpected rejection must neither break the chain nor surface as unhandled.
    const next = queue.current.then(() => execute(fn)).catch(() => false);
    queue.current = next;
    return next;
  };
  const execute = async (fn: (version: number) => Promise<WorkOrderDetail>): Promise<boolean> => {
    const version =
      queryClient.getQueryData<WorkOrderDetail>(['work-order', id])?.version ?? order?.version ?? 1;
    try {
      await mutation.mutateAsync(() => fn(version));
      return true;
    } catch (err) {
      if (
        err instanceof ApiRequestError &&
        err.status === 409 &&
        err.error.code === 'STALE_VERSION'
      ) {
        setStale(true);
      } else {
        notifications.show({
          color: 'red',
          message: errorMessage(err),
        });
      }
      return false;
    }
  };

  if (query.isPending) return <Loader />;
  if (!order) {
    return (
      <Alert color="red">
        {query.error instanceof ApiRequestError
          ? query.error.error.message
          : 'Unable to load work order'}
      </Alert>
    );
  }

  const canEdit = !isTech && EDITABLE.includes(order.status);

  return (
    <Stack>
      <Anchor component={Link} to="/work-orders" size="sm">
        Back to work orders
      </Anchor>
      <Stack key={reloadKey}>
        <Group>
          <Title order={2}>{order.number}</Title>
          <Badge>{statusLabel(order.status)}</Badge>
        </Group>

        <Stack gap={2}>
          <Text>
            Customer:{' '}
            {isTech ? (
              order.customer.name
            ) : (
              <Anchor component={Link} to={`/customers/${order.customer.id}`}>
                {order.customer.name}
              </Anchor>
            )}
          </Text>
          <Text>Vehicle: {order.vehicle.label}</Text>
          <Text>Advisor: {order.advisor.name}</Text>
          {editingHeader ? (
            <HeaderEditor order={order} run={run} onDone={() => setEditingHeader(false)} />
          ) : (
            <>
              <Text>Mileage in: {order.mileageIn}</Text>
              <Text>Complaint: {order.complaint}</Text>
              <Text>
                Promised:{' '}
                {order.promisedAt ? new Date(order.promisedAt).toLocaleString() : 'Not set'}
              </Text>
              {canEdit && (
                <Group>
                  <Button size="xs" variant="default" onClick={() => setEditingHeader(true)}>
                    Edit details
                  </Button>
                </Group>
              )}
            </>
          )}
          {order.approvedTotalCents !== null && !isTech && (
            <Text size="sm" c="dimmed">
              Approved total: {formatCurrency(order.approvedTotalCents)}
            </Text>
          )}
        </Stack>

        {!isTech && <StatusActions order={order} run={run} />}

        {order.jobs.map((job) => (
          <JobCard
            key={job.id}
            order={order}
            job={job}
            canEdit={canEdit}
            showCost={!isTech}
            run={run}
          />
        ))}

        {canEdit &&
          (newJob === null ? (
            <Group>
              <Button variant="light" onClick={() => setNewJob('')}>
                Add job
              </Button>
            </Group>
          ) : (
            <Group align="flex-end">
              <TextInput
                label="Job title"
                value={newJob}
                onChange={(e) => setNewJob(e.currentTarget.value)}
              />
              <Button
                onClick={() => {
                  const title = newJob.trim();
                  if (title === '') return;
                  void run((version) =>
                    api<WorkOrderDetail>('POST', `/work-orders/${order.id}/jobs`, {
                      title,
                      version,
                    }),
                  ).then((ok) => ok && setNewJob(null));
                }}
              >
                Save job
              </Button>
              <Button variant="default" onClick={() => setNewJob(null)}>
                Cancel
              </Button>
            </Group>
          ))}

        <TotalsPanel totals={order.totals} />
      </Stack>

      <Modal
        opened={stale}
        onClose={() => undefined}
        withCloseButton={false}
        closeOnClickOutside={false}
        title="This work order was changed by someone else."
      >
        <Text size="sm" mb="md">
          Reload to see the latest version before making more changes.
        </Text>
        <Button
          onClick={() => {
            // Close editors too: their fields hold pre-reload values and would overwrite.
            void query.refetch().then(() => {
              setEditingHeader(false);
              setNewJob(null);
              setReloadKey((k) => k + 1);
              setStale(false);
            });
          }}
        >
          Reload
        </Button>
      </Modal>
    </Stack>
  );
}
