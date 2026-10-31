import { Title } from '@mantine/core';

/** Stand-in for screens built in later tasks. */
export function Placeholder({ title }: { title: string }) {
  return <Title order={2}>{title}</Title>;
}
