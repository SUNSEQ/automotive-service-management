import { Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@asm/shared';
import { AppError } from '../common/app-errors';
import type { AuthedRequest } from './current-user.decorator';
import { ROLES_KEY } from './roles.decorator';

/** Must be registered after SessionGuard, which populates `req.user`. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles || roles.length === 0) return true;
    const user = context.switchToHttp().getRequest<AuthedRequest>().user;
    if (!user || !roles.includes(user.role)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this resource');
    }
    return true;
  }
}
