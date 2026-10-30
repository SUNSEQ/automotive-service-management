import { Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppError } from '../common/app-errors';
import { PrismaService } from '../prisma/prisma.service';
import { IS_PUBLIC, type AuthedRequest } from './current-user.decorator';

export const SESSION_COOKIE = 'asm_sid';
export const IDLE_MS = 12 * 60 * 60_000;

/** Routes a user with `mustChangePassword` may still call. */
const ALLOWED_WHEN_PASSWORD_CHANGE_REQUIRED = new Set([
  'GET /api/auth/me',
  'POST /api/auth/change-password',
  'POST /api/auth/logout',
]);

const unauthenticated = (): AppError =>
  new AppError(401, 'UNAUTHENTICATED', 'Authentication required');

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const sid: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof sid !== 'string' || sid.length === 0) throw unauthenticated();

    const session = await this.prisma.session.findUnique({
      where: { id: sid },
      include: { user: { include: { locations: { select: { locationId: true } } } } },
    });
    if (!session) throw unauthenticated();

    const now = Date.now();
    if (!session.user.active || session.lastSeenAt.getTime() + IDLE_MS < now) {
      await this.prisma.session.deleteMany({ where: { id: sid } });
      throw unauthenticated();
    }

    const { user } = session;
    req.sessionId = session.id;
    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      locationIds: user.locations.map((l) => l.locationId),
      mustChangePassword: user.mustChangePassword,
    };

    await this.prisma.session.updateMany({
      where: { id: sid },
      data: { lastSeenAt: new Date(now), expiresAt: new Date(now + IDLE_MS) },
    });

    if (user.mustChangePassword) {
      const path = req.path.length > 1 ? req.path.replace(/\/+$/, '') : req.path;
      if (!ALLOWED_WHEN_PASSWORD_CHANGE_REQUIRED.has(`${req.method} ${path}`)) {
        throw new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'Password change required');
      }
    }
    return true;
  }
}
