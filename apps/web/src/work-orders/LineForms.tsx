import type {
  Job,
  LaborLine,
  LaborLineCreateInput,
  PartLine,
  PartLineCreateInput,
} from '@asm/shared';
import { ActionIcon, Button, Checkbox, Group, Table, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { api } from '../api/client';
import { centsToDollarString, dollarsToCents, formatCurrency } from '../money';
import type { RunMutation } from './api';

type Common = {
  orderId: string;
  job: Job;
  canEdit: boolean;
  run: RunMutation;
};

/** Parses a positive decimal with at most `decimals` fraction digits. */
function parseDecimal(value: string, decimals: number): number | null {
  const m = new RegExp(`^\\d+(\\.\\d{1,${decimals}})?$`).exec(value.trim());
  if (!m) return null;
  const n = Number(value);
  return n > 0 ? n : null;
}

const lineUrl = (orderId: string, jobId: string, kind: string, lineId?: string) =>
  `/work-orders/${orderId}/jobs/${jobId}/${kind}${lineId ? `/${lineId}` : ''}`;

function RowButtons({
  onSave,
  onCancel,
  label,
}: {
  onSave(): void;
  onCancel(): void;
  label: string;
}) {
  return (
    <Group gap={4} wrap="nowrap">
      <Button size="compact-xs" onClick={onSave} aria-label={`Save ${label}`}>
        Save
      </Button>
      <Button size="compact-xs" variant="default" onClick={onCancel}>
        Cancel
      </Button>
    </Group>
  );
}

function LaborForm({
  initial,
  onSubmit,
  onCancel,
}: {
  initial?: LaborLine;
  onSubmit(body: Omit<LaborLineCreateInput, 'version'>): Promise<boolean>;
  onCancel(): void;
}) {
  const [description, setDescription] = useState(initial?.description ?? '');
  const [hours, setHours] = useState(initial ? String(initial.hours) : '');
  const [rate, setRate] = useState(initial ? centsToDollarString(initial.rateCents) : '');
  // Undefined on a new line until the user touches the box: the API then uses the location default.
  const [taxable, setTaxable] = useState<boolean | undefined>(initial?.taxable);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const h = parseDecimal(hours, 2);
    const rateCents = rate.trim() === '' ? undefined : dollarsToCents(rate);
    if (description.trim() === '') return setError('Description is required');
    if (h === null) return setError('Hours must be a positive number with at most 2 decimals');
    if (rateCents === null) return setError('Rate must be a dollar amount');
    setError(null);
    const ok = await onSubmit({
      description: description.trim(),
      hours: h,
      rateCents,
      ...(taxable === undefined ? {} : { taxable }),
    });
    if (ok) onCancel();
  };

  return (
    <Table.Tr>
      <Table.Td>
        <TextInput
          aria-label="Labor description"
          size="xs"
          value={description}
          onChange={(e) => setDescription(e.currentTarget.value)}
          error={error}
        />
      </Table.Td>
      <Table.Td>
        <TextInput
          aria-label="Hours"
          size="xs"
          value={hours}
          onChange={(e) => setHours(e.currentTarget.value)}
        />
      </Table.Td>
      <Table.Td>
        <TextInput
          aria-label="Rate"
          size="xs"
          value={rate}
          onChange={(e) => setRate(e.currentTarget.value)}
        />
      </Table.Td>
      <Table.Td>
        <Checkbox
          aria-label="Labor taxable"
          title={taxable === undefined ? 'Location default' : undefined}
          checked={taxable ?? false}
          indeterminate={taxable === undefined}
          onChange={(e) => setTaxable(e.currentTarget.checked)}
        />
      </Table.Td>
      <Table.Td />
      <Table.Td>
        <RowButtons onSave={() => void save()} onCancel={onCancel} label="labor line" />
      </Table.Td>
    </Table.Tr>
  );
}

export function LaborTable({ orderId, job, canEdit, run }: Common) {
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const base = (id?: string) => lineUrl(orderId, job.id, 'labor-lines', id);
  return (
    <Table withTableBorder aria-label={`Labor lines for ${job.title}`}>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Labor</Table.Th>
          <Table.Th>Hours</Table.Th>
          <Table.Th>Rate</Table.Th>
          <Table.Th>Tax</Table.Th>
          <Table.Th>Amount</Table.Th>
          {canEdit && <Table.Th />}
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {job.laborLines.map((line) =>
          editing === line.id ? (
            <LaborForm
              key={line.id}
              initial={line}
              onCancel={() => setEditing(null)}
              onSubmit={(body) =>
                run((version) => api('PATCH', base(line.id), { ...body, version }))
              }
            />
          ) : (
            <Table.Tr key={line.id}>
              <Table.Td>{line.description}</Table.Td>
              <Table.Td>{line.hours}</Table.Td>
              <Table.Td>{formatCurrency(line.rateCents)}</Table.Td>
              <Table.Td>{line.taxable ? 'Yes' : 'No'}</Table.Td>
              <Table.Td>{formatCurrency(line.amountCents)}</Table.Td>
              {canEdit && (
                <Table.Td>
                  <Group gap={4} wrap="nowrap">
                    <Button
                      size="compact-xs"
                      variant="default"
                      onClick={() => setEditing(line.id)}
                      aria-label={`Edit ${line.description}`}
                    >
                      Edit
                    </Button>
                    <ActionIcon
                      color="red"
                      variant="subtle"
                      aria-label={`Delete ${line.description}`}
                      onClick={() =>
                        void run((version) => api('DELETE', `${base(line.id)}?version=${version}`))
                      }
                    >
                      ×
                    </ActionIcon>
                  </Group>
                </Table.Td>
              )}
            </Table.Tr>
          ),
        )}
        {job.laborLines.length === 0 && editing !== 'new' && (
          <Table.Tr>
            <Table.Td colSpan={canEdit ? 6 : 5}>
              <Text size="sm" c="dimmed">
                No labor lines
              </Text>
            </Table.Td>
          </Table.Tr>
        )}
        {editing === 'new' && (
          <LaborForm
            onCancel={() => setEditing(null)}
            onSubmit={(body) => run((version) => api('POST', base(), { ...body, version }))}
          />
        )}
      </Table.Tbody>
      {canEdit && editing !== 'new' && (
        <Table.Caption>
          <Button size="compact-xs" variant="light" onClick={() => setEditing('new')}>
            Add labor
          </Button>
        </Table.Caption>
      )}
    </Table>
  );
}

/** partNumber: null clears it (edit only); undefined leaves it out. */
type PartBody = Omit<PartLineCreateInput, 'version' | 'partNumber'> & {
  partNumber?: string | null;
};

function PartForm({
  initial,
  onSubmit,
  onCancel,
}: {
  initial?: PartLine;
  onSubmit(body: PartBody): Promise<boolean>;
  onCancel(): void;
}) {
  const [partNumber, setPartNumber] = useState(initial?.partNumber ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [quantity, setQuantity] = useState(initial ? String(initial.quantity) : '');
  const [cost, setCost] = useState(
    initial?.unitCostCents === undefined ? '' : centsToDollarString(initial.unitCostCents),
  );
  const [price, setPrice] = useState(initial ? centsToDollarString(initial.unitPriceCents) : '');
  const [taxable, setTaxable] = useState(initial?.taxable ?? true);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const q = parseDecimal(quantity, 3);
    const unitCostCents = dollarsToCents(cost);
    const unitPriceCents = dollarsToCents(price);
    if (description.trim() === '') return setError('Description is required');
    if (q === null) return setError('Quantity must be a positive number with at most 3 decimals');
    if (unitCostCents === null) return setError('Cost must be a dollar amount');
    if (unitPriceCents === null) return setError('Price must be a dollar amount');
    setError(null);
    const ok = await onSubmit({
      partNumber: partNumber.trim() === '' ? (initial ? null : undefined) : partNumber.trim(),
      description: description.trim(),
      quantity: q,
      unitCostCents,
      unitPriceCents,
      taxable,
    });
    if (ok) onCancel();
  };

  return (
    <Table.Tr>
      <Table.Td>
        <TextInput
          aria-label="Part number"
          size="xs"
          value={partNumber}
          onChange={(e) => setPartNumber(e.currentTarget.value)}
        />
      </Table.Td>
      <Table.Td>
        <TextInput
          aria-label="Part description"
          size="xs"
          value={description}
          onChange={(e) => setDescription(e.currentTarget.value)}
          error={error}
        />
      </Table.Td>
      <Table.Td>
        <TextInput
          aria-label="Quantity"
          size="xs"
          value={quantity}
          onChange={(e) => setQuantity(e.currentTarget.value)}
        />
      </Table.Td>
      <Table.Td>
        <TextInput
          aria-label="Cost"
          size="xs"
          value={cost}
          onChange={(e) => setCost(e.currentTarget.value)}
        />
      </Table.Td>
      <Table.Td>
        <TextInput
          aria-label="Price"
          size="xs"
          value={price}
          onChange={(e) => setPrice(e.currentTarget.value)}
        />
      </Table.Td>
      <Table.Td>
        <Checkbox
          aria-label="Part taxable"
          checked={taxable}
          onChange={(e) => setTaxable(e.currentTarget.checked)}
        />
      </Table.Td>
      <Table.Td />
      <Table.Td>
        <RowButtons onSave={() => void save()} onCancel={onCancel} label="part line" />
      </Table.Td>
    </Table.Tr>
  );
}

export function PartTable({ showCost, ...props }: Common & { showCost: boolean }) {
  const { orderId, job, canEdit, run } = props;
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const base = (id?: string) => lineUrl(orderId, job.id, 'part-lines', id);
  const columns = 6 + (showCost ? 1 : 0) + (canEdit ? 1 : 0);
  return (
    <Table withTableBorder aria-label={`Part lines for ${job.title}`}>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Part #</Table.Th>
          <Table.Th>Part</Table.Th>
          <Table.Th>Qty</Table.Th>
          {showCost && <Table.Th>Cost</Table.Th>}
          <Table.Th>Price</Table.Th>
          <Table.Th>Tax</Table.Th>
          <Table.Th>Amount</Table.Th>
          {canEdit && <Table.Th />}
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {job.partLines.map((line) =>
          editing === line.id ? (
            <PartForm
              key={line.id}
              initial={line}
              onCancel={() => setEditing(null)}
              onSubmit={(body) =>
                run((version) => api('PATCH', base(line.id), { ...body, version }))
              }
            />
          ) : (
            <Table.Tr key={line.id}>
              <Table.Td>{line.partNumber ?? ''}</Table.Td>
              <Table.Td>{line.description}</Table.Td>
              <Table.Td>{line.quantity}</Table.Td>
              {showCost && (
                <Table.Td>
                  {line.unitCostCents === undefined ? '' : formatCurrency(line.unitCostCents)}
                </Table.Td>
              )}
              <Table.Td>{formatCurrency(line.unitPriceCents)}</Table.Td>
              <Table.Td>{line.taxable ? 'Yes' : 'No'}</Table.Td>
              <Table.Td>{formatCurrency(line.amountCents)}</Table.Td>
              {canEdit && (
                <Table.Td>
                  <Group gap={4} wrap="nowrap">
                    <Button
                      size="compact-xs"
                      variant="default"
                      onClick={() => setEditing(line.id)}
                      aria-label={`Edit ${line.description}`}
                    >
                      Edit
                    </Button>
                    <ActionIcon
                      color="red"
                      variant="subtle"
                      aria-label={`Delete ${line.description}`}
                      onClick={() =>
                        void run((version) => api('DELETE', `${base(line.id)}?version=${version}`))
                      }
                    >
                      ×
                    </ActionIcon>
                  </Group>
                </Table.Td>
              )}
            </Table.Tr>
          ),
        )}
        {job.partLines.length === 0 && editing !== 'new' && (
          <Table.Tr>
            <Table.Td colSpan={columns}>
              <Text size="sm" c="dimmed">
                No part lines
              </Text>
            </Table.Td>
          </Table.Tr>
        )}
        {editing === 'new' && (
          <PartForm
            onCancel={() => setEditing(null)}
            onSubmit={(body) => run((version) => api('POST', base(), { ...body, version }))}
          />
        )}
      </Table.Tbody>
      {canEdit && editing !== 'new' && (
        <Table.Caption>
          <Button size="compact-xs" variant="light" onClick={() => setEditing('new')}>
            Add part
          </Button>
        </Table.Caption>
      )}
    </Table>
  );
}
