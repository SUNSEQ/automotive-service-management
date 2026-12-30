import type { Job, WorkOrderDetail } from '@asm/shared';
import { Button, Card, Group, Modal, Select, Stack, Text, Textarea, Title } from '@mantine/core';
import { useState } from 'react';
import { api } from '../api/client';
import { useTechnicians } from './api';
import type { RunMutation } from './api';
import { LaborTable, PartTable } from './LineForms';

const UNASSIGNED = '';

export function JobCard({
  order,
  job,
  canEdit,
  showCost,
  run,
}: {
  order: WorkOrderDetail;
  job: Job;
  canEdit: boolean;
  showCost: boolean;
  run: RunMutation;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const technicians = useTechnicians(canEdit ? order.locationId : '');
  const patch = (body: Record<string, unknown>) =>
    run((version) =>
      api<WorkOrderDetail>('PATCH', `/work-orders/${order.id}/jobs/${job.id}`, {
        ...body,
        version,
      }),
    );
  const options = [
    { value: UNASSIGNED, label: 'Unassigned' },
    ...(technicians.data ?? []).map((t) => ({ value: t.id, label: t.name })),
  ];
  const lineProps = { orderId: order.id, job, canEdit, run };

  return (
    <Card withBorder>
      <Modal
        opened={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete job "${job.title}"?`}
      >
        <Group justify="flex-end">
          <Button variant="default" onClick={() => setConfirmDelete(false)}>
            Keep job
          </Button>
          <Button
            color="red"
            onClick={() => {
              setConfirmDelete(false);
              void run((version) =>
                api<WorkOrderDetail>(
                  'DELETE',
                  `/work-orders/${order.id}/jobs/${job.id}?version=${version}`,
                ),
              );
            }}
          >
            Confirm delete job
          </Button>
        </Group>
      </Modal>
      <Stack>
        <Group justify="space-between">
          <Title order={4}>{job.title}</Title>
          {canEdit && (
            <Button
              size="compact-xs"
              color="red"
              variant="subtle"
              aria-label={`Delete job ${job.title}`}
              onClick={() => setConfirmDelete(true)}
            >
              Delete job
            </Button>
          )}
        </Group>
        {canEdit ? (
          <>
            <Select
              label="Technician"
              data={options}
              allowDeselect={false}
              value={job.technician?.id ?? UNASSIGNED}
              onChange={(v) =>
                void patch({ technicianId: v === UNASSIGNED || v === null ? null : v })
              }
            />
            {(['cause', 'correction'] as const).map((field) => (
              <Textarea
                key={`${field}-${job[field] ?? ''}`}
                label={field === 'cause' ? 'Cause' : 'Correction'}
                autosize
                minRows={1}
                defaultValue={job[field] ?? ''}
                onBlur={(e) => {
                  if (e.currentTarget.value !== (job[field] ?? '')) {
                    void patch({ [field]: e.currentTarget.value });
                  }
                }}
              />
            ))}
          </>
        ) : (
          <Stack gap={2}>
            <Text size="sm">Technician: {job.technician?.name ?? 'Unassigned'}</Text>
            <Text size="sm">Cause: {job.cause ?? ''}</Text>
            <Text size="sm">Correction: {job.correction ?? ''}</Text>
          </Stack>
        )}
        <LaborTable {...lineProps} />
        <PartTable {...lineProps} showCost={showCost} />
      </Stack>
    </Card>
  );
}
