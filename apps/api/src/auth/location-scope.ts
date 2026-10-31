import type { SessionUser } from '@asm/shared';
import { notFound } from '../common/app-errors';

export type LocationScope = { all: true } | { all: false; ids: string[] };

export function scopeFor(user: SessionUser): LocationScope {
  return user.role === 'ADMIN' ? { all: true } : { all: false, ids: [...user.locationIds] };
}

/** Prisma where fragment limiting rows to the scope. */
export function locationWhere(
  scope: LocationScope,
  field = 'locationId',
): Record<string, { in: string[] }> {
  return scope.all ? {} : { [field]: { in: scope.ids } };
}

/** Out-of-scope resources are reported as missing, not forbidden. */
export function assertInScope(scope: LocationScope, locationId: string): void {
  if (!scope.all && !scope.ids.includes(locationId)) throw notFound();
}
