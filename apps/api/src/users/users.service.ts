import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { User as UserRow, UserLocation } from '@prisma/client';
import type {
  Page,
  PageQuery,
  Role,
  SessionUser,
  AdvisorOption,
  TechnicianOption,
  User,
  UserCreateInput,
  UserUpdateInput,
} from '@asm/shared';
import { AuditService } from '../audit/audit.service';
import { hashPassword } from '../auth/password';
import { AppError, conflict, notFound } from '../common/app-errors';
import { escapeLike } from '../common/like';
import { LocationsService } from '../locations/locations.service';
import { PrismaService } from '../prisma/prisma.service';
import { wouldLeaveNoActiveAdmin } from './last-admin';

const AUDIT_ENTITY = 'User';

export type UserDto = User & { mustChangePassword: boolean };
type Row = UserRow & { locations: Pick<UserLocation, 'locationId'>[] };

const withLocations = { locations: { select: { locationId: true } } } as const;

function toDto(row: Row): UserDto {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    locationIds: row.locations.map((l) => l.locationId).sort(),
    active: row.active,
    mustChangePassword: row.mustChangePassword,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Audited fields: never includes passwordHash. */
function auditView(row: Row): Omit<UserDto, 'id' | 'createdAt' | 'updatedAt'> {
  const { name, email, role, locationIds, active, mustChangePassword } = toDto(row);
  return { name, email, role, locationIds, active, mustChangePassword };
}

function mapWriteError(err: unknown): unknown {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    const target = err.meta?.target;
    const onEmail = Array.isArray(target)
      ? target.includes('email')
      : typeof target === 'string' && target.includes('email');
    if (!onEmail) return err;
    return conflict('EMAIL_TAKEN', 'A user with this email already exists');
  }
  return err;
}

const badLocations = (): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Request validation failed', {
    locationIds: ['One or more locations do not exist'],
  });

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly locations: LocationsService,
  ) {}

  async list(query: PageQuery & { q: string }): Promise<Page<UserDto>> {
    const q = escapeLike(query.q);
    const where: Prisma.UserWhereInput = query.q
      ? {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
          ],
        }
      : {};
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        include: withLocations,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return { items: rows.map(toDto), total, page: query.page, pageSize: query.pageSize };
  }

  async get(id: string): Promise<UserDto> {
    const row = await this.prisma.user.findUnique({ where: { id }, include: withLocations });
    if (!row) throw notFound();
    return toDto(row);
  }

  async findAssignable(
    id: string,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<{
    id: string;
    name: string;
    role: Role;
    active: boolean;
    locationIds: string[];
  } | null> {
    const row = await db.user.findUnique({ where: { id }, include: withLocations });
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      role: row.role,
      active: row.active,
      locationIds: row.locations.map((l) => l.locationId),
    };
  }

  /**
   * Active ADMIN, MANAGER and ADVISOR users who can access the location. Admins are scoped to
   * every location (scopeFor), so they qualify without an assignment row.
   */
  async findAdvisors(locationId: string): Promise<AdvisorOption[]> {
    return this.prisma.user.findMany({
      where: {
        active: true,
        OR: [
          { role: 'ADMIN' },
          { role: { in: ['MANAGER', 'ADVISOR'] }, locations: { some: { locationId } } },
        ],
      },
      select: { id: true, name: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  async listTechnicians(locationId: string): Promise<TechnicianOption[]> {
    return this.prisma.user.findMany({
      where: {
        role: 'TECHNICIAN',
        active: true,
        locations: { some: { locationId } },
      },
      select: { id: true, name: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  async create(actor: SessionUser, input: UserCreateInput): Promise<UserDto> {
    if (!(await this.locations.exists(input.locationIds))) throw badLocations();
    const passwordHash = await hashPassword(input.temporaryPassword);
    const locationIds = [...new Set(input.locationIds)];
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            name: input.name,
            email: input.email,
            role: input.role,
            passwordHash,
            mustChangePassword: true,
            locations: { create: locationIds.map((locationId) => ({ locationId })) },
          },
          include: withLocations,
        });
        await this.audit.record(tx, {
          userId: actor.id,
          entityType: AUDIT_ENTITY,
          entityId: created.id,
          action: 'CREATE',
          after: auditView(created),
        });
        return toDto(created);
      });
    } catch (err) {
      throw mapWriteError(err);
    }
  }

  async update(actor: SessionUser, id: string, input: UserUpdateInput): Promise<UserDto> {
    if (input.locationIds && !(await this.locations.exists(input.locationIds))) {
      throw badLocations();
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Lock the active admins so concurrent demotions serialise on this check.
        const admins = await tx.$queryRaw<{ id: string }[]>`
          SELECT id::text AS id FROM "User" WHERE role = 'ADMIN' AND active = true FOR UPDATE`;
        const before = await tx.user.findUnique({ where: { id }, include: withLocations });
        if (!before) throw notFound();

        const isSelf = actor.id === id;
        const changesOwnRole = input.role !== undefined && input.role !== before.role;
        if (isSelf && (input.active === false || changesOwnRole)) {
          throw conflict(
            'LAST_ADMIN',
            'You cannot deactivate or change the role of your own account',
          );
        }
        if (
          wouldLeaveNoActiveAdmin(
            admins.map((a) => a.id),
            id,
            input,
          )
        ) {
          throw conflict('LAST_ADMIN', 'At least one active admin is required');
        }

        const { locationIds, ...fields } = input;
        if (locationIds) {
          await tx.userLocation.deleteMany({ where: { userId: id } });
          await tx.userLocation.createMany({
            data: [...new Set(locationIds)].map((locationId) => ({ userId: id, locationId })),
          });
        }
        await tx.user.update({ where: { id }, data: fields });
        if (input.active === false) await tx.session.deleteMany({ where: { userId: id } });

        const updated = await tx.user.findUniqueOrThrow({ where: { id }, include: withLocations });
        await this.audit.record(tx, {
          userId: actor.id,
          entityType: AUDIT_ENTITY,
          entityId: id,
          action: 'UPDATE',
          before: auditView(before),
          after: auditView(updated),
        });
        return toDto(updated);
      });
    } catch (err) {
      throw mapWriteError(err);
    }
  }

  async resetPassword(actor: SessionUser, id: string, temporaryPassword: string): Promise<void> {
    const passwordHash = await hashPassword(temporaryPassword);
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findUnique({ where: { id }, include: withLocations });
      if (!before) throw notFound();
      const updated = await tx.user.update({
        where: { id },
        data: { passwordHash, mustChangePassword: true },
        include: withLocations,
      });
      await tx.session.deleteMany({ where: { userId: id } });
      await this.audit.record(tx, {
        userId: actor.id,
        entityType: AUDIT_ENTITY,
        entityId: id,
        action: 'UPDATE',
        before: auditView(before),
        // `passwordReset` keeps the event visible even when mustChangePassword was already true
        // (passwordHash itself is stripped by AuditService).
        after: { ...auditView(updated), passwordReset: true },
      });
    });
  }
}
