import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SessionUser } from '@asm/shared';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/app-errors';
import { PrismaService } from '../prisma/prisma.service';
import { LoginRateLimiter } from './login-rate-limiter';
import { hashPassword, verifyPassword } from './password';
import { IDLE_MS } from './session.guard';

const invalidCredentials = (): AppError =>
  new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');

const unauthenticated = (): AppError =>
  new AppError(401, 'UNAUTHENTICATED', 'Authentication required');

@Injectable()
export class AuthService {
  /** Public only so the test harness can clear it between tests. */
  readonly limiter = new LoginRateLimiter();
  /** Verified against when the email is unknown, so timing does not reveal account existence. */
  private dummyHash: Promise<string> | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async login(
    email: string,
    password: string,
    ip: string,
  ): Promise<{ sessionId: string; user: SessionUser }> {
    // Count the attempt before any await so concurrent requests cannot bypass the limit.
    if (!this.limiter.reserve(email, ip)) {
      throw new AppError(429, 'RATE_LIMITED', 'Too many failed attempts. Try again later.');
    }

    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { locations: { select: { locationId: true } } },
    });
    const hash = user?.passwordHash ?? (await (this.dummyHash ??= hashPassword('dummy-password')));
    const ok = await verifyPassword(hash, password);
    if (!user || !user.active || !ok) {
      throw invalidCredentials(); // the reserved attempt stays counted
    }
    this.limiter.refund(email, ip);
    this.limiter.reset(email);

    const now = Date.now();
    const sessionId = randomBytes(32).toString('base64url');
    await this.prisma.session.create({
      data: {
        id: sessionId,
        userId: user.id,
        lastSeenAt: new Date(now),
        expiresAt: new Date(now + IDLE_MS),
      },
    });
    return {
      sessionId,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        locationIds: user.locations.map((l) => l.locationId),
        mustChangePassword: user.mustChangePassword,
      },
    };
  }

  async logout(sessionId: string | undefined): Promise<void> {
    // Prisma treats an undefined filter value as "no filter", which would delete every session.
    if (!sessionId) throw unauthenticated();
    await this.prisma.session.deleteMany({ where: { id: sessionId } });
  }

  async changePassword(
    userId: string,
    currentSessionId: string | undefined,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    if (!currentSessionId) throw unauthenticated();
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !(await verifyPassword(user.passwordHash, currentPassword))) {
      throw invalidCredentials();
    }
    const passwordHash = await hashPassword(newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash, mustChangePassword: false },
      });
      await tx.session.deleteMany({ where: { userId, id: { not: currentSessionId } } });
      // passwordHash is stripped by AuditService; `passwordChanged` keeps the event visible
      // even when mustChangePassword was already false.
      await this.audit.record(tx, {
        userId,
        entityType: 'User',
        entityId: userId,
        action: 'UPDATE',
        before: { mustChangePassword: user.mustChangePassword },
        after: { mustChangePassword: false, passwordChanged: true },
      });
    });
  }
}
