import { PAYMENT_METHOD_LABEL } from '@asm/shared';
import type { Invoice, PaymentMethod, WorkOrderDetail } from '@asm/shared';
import { Button, Group, NativeSelect, Stack, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { api } from '../../api/client';
import { centsToDollarString, dollarsToCents } from '../../money';
import type { RunMutation } from '../api';

/** Today's date in the browser's time zone as YYYY-MM-DD (never the UTC date). */
export function localToday(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Card first: it is the default method. */
const METHODS: { value: PaymentMethod; label: string }[] = (
  ['CARD', 'CASH', 'CHECK', 'OTHER'] as const
).map((value) => ({ value, label: PAYMENT_METHOD_LABEL[value] }));

export function PaymentForm({
  orderId,
  invoice,
  run,
}: {
  orderId: string;
  invoice: Invoice;
  run: RunMutation;
}) {
  const today = localToday();
  const [method, setMethod] = useState<PaymentMethod>('CARD');
  const [amount, setAmount] = useState(centsToDollarString(invoice.balanceCents));
  const [receivedOn, setReceivedOn] = useState(today);
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const amountCents = dollarsToCents(amount);
    if (amountCents === null || amountCents < 1) return setError('Enter a valid amount');
    if (amountCents > invoice.balanceCents) return setError('Amount exceeds the balance due');
    if (receivedOn === '') return setError('Enter the date received');
    setError(null);
    const ok = await run((version) =>
      api<WorkOrderDetail>('POST', `/work-orders/${orderId}/invoices/${invoice.id}/payments`, {
        method,
        amountCents,
        receivedOn,
        reference: reference.trim() === '' ? undefined : reference.trim(),
        version,
      }),
    );
    if (ok) {
      setReference('');
      setReceivedOn(localToday());
    }
  };

  return (
    <Stack gap="xs">
      <Text fw={500}>Record payment</Text>
      <Group align="flex-end">
        <NativeSelect
          label="Method"
          data={METHODS}
          value={method}
          onChange={(e) => setMethod(e.currentTarget.value as PaymentMethod)}
        />
        <TextInput
          label="Amount"
          value={amount}
          onChange={(e) => setAmount(e.currentTarget.value)}
        />
        <TextInput
          type="date"
          label="Received on"
          value={receivedOn}
          max={today}
          onChange={(e) => setReceivedOn(e.currentTarget.value)}
        />
        <TextInput
          label="Reference"
          value={reference}
          onChange={(e) => setReference(e.currentTarget.value)}
        />
        <Button onClick={() => void submit()}>Record payment</Button>
      </Group>
      {error && (
        <Text c="red" size="sm">
          {error}
        </Text>
      )}
    </Stack>
  );
}
