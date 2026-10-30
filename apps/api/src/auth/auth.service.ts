import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SessionUser } from '@asm/shared';
import { AppError } from '../common/app-errors';
import { PrismaService } from '../prisma/prisma.service';
import { LoginRateLimiter } from './login-rate-limiter';
import { hashPassword, verifyPassword } from './password';
import { IDLE_MS } from './session.guard';

const invalidCredentials = (): AppError =>
  new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');

@Injectable()
export class AuthService {
  private readonly limiter = new LoginRateLimiter();
  /** Verified against when the email is unknown, so timing does not reveal account existence. */
  private dummyHash: Promise<string> | undefined;

  constructor(private readonly prisma: PrismaService) {}

  async login(
    email: string,
    password: string,
    ip: string,
  ): Promise<{ sessionId: string; user: SessionUser }> {
    if (this.limiter.isBlocked(email, ip)) {
      throw new AppError(429, 'RATE_LIMITED', 'Too many failed attempts. Try again later.');
    }

    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { locations: { select: { locationId: true } } },
    });
    const hash = user?.passwordHash ?? (await (this.dummyHash ??= hashPassword('dummy-password')));
    const ok = await verifyPassword(hash, password);
    if (!user || !user.active || !ok) {
      this.limiter.recordFailure(email, ip);
      throw invalidCredentials();
    }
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

  async logout(sessionId: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { id: sessionId } });
  }

  async changePassword(
    userId: string,
    currentSessionId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !(await verifyPassword(user.passwordHash, currentPassword))) {
      throw invalidCredentials();
    }
    const passwordHash = await hashPassword(newPassword);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash, mustChangePassword: false },
      }),
      this.prisma.session.deleteMany({ where: { userId, id: { not: currentSessionId } } }),
    ]);
  }
}
