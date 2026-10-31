import type { UserUpdateInput } from '@asm/shared';

/**
 * True when applying `change` to `targetId` would leave zero active admins.
 * `activeAdminIds` is the set of currently active ADMIN user ids.
 */
export function wouldLeaveNoActiveAdmin(
  activeAdminIds: string[],
  targetId: string,
  change: UserUpdateInput,
): boolean {
  if (!activeAdminIds.includes(targetId)) return false;
  const stopsBeingActiveAdmin =
    change.active === false || (change.role !== undefined && change.role !== 'ADMIN');
  if (!stopsBeingActiveAdmin) return false;
  return activeAdminIds.every((id) => id === targetId);
}
