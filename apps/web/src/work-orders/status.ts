/** "IN_PROGRESS" -> "In progress". */
export function statusLabel(s: string): string {
  return s.charAt(0) + s.slice(1).toLowerCase().replaceAll('_', ' ');
}
