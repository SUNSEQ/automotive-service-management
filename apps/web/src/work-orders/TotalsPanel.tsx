import type { WorkOrderTotals } from '@asm/shared';
import { Group, Stack, Text } from '@mantine/core';
import { formatCurrency } from '../money';

/** Shows the server's totals as returned. The web never sums amounts itself. */
export function TotalsPanel({ totals }: { totals: WorkOrderTotals }) {
  const rows: [string, number, boolean][] = [
    ['Labor', totals.laborCents, false],
    ['Parts', totals.partsCents, false],
    ['Tax', totals.taxCents, false],
    ['Total', totals.totalCents, true],
  ];
  return (
    <Stack gap={4} w={240} ml="auto" aria-label="Totals">
      {rows.map(([label, cents, bold]) => (
        <Group key={label} justify="space-between">
          <Text fw={bold ? 700 : undefined}>{label}</Text>
          <Text fw={bold ? 700 : undefined} data-testid={`total-${label.toLowerCase()}`}>
            {formatCurrency(cents)}
          </Text>
        </Group>
      ))}
    </Stack>
  );
}
