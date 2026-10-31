import { SetMetadata } from '@nestjs/common';
import type { CustomDecorator } from '@nestjs/common';
import type { Role } from '@asm/shared';

export const ROLES_KEY = 'roles';
/** Restricts a route (or controller) to the listed roles. */
export const Roles = (...roles: Role[]): CustomDecorator => SetMetadata(ROLES_KEY, roles);
