import { Injectable } from '@nestjs/common';
import type { Prisma, WorkOrder } from '@prisma/client';
import type {
  Page,
  SessionUser,
  WorkOrderCreateInput,
  WorkOrderDetail,
  WorkOrderListQuery,
  WorkOrderSummary,
  WorkOrderUpdateInput,
} from '@asm/shared';
import { AuditService } from '../audit/audit.service';
import { assertInScope, locationWhere, scopeFor } from '../auth/location-scope';
import { AppError, conflict, notFound } from '../common/app-errors';
import { CustomersService } from '../customers/customers.service';
import { LocationsService } from '../locations/locations.service';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { VehiclesService } from '../vehicles/vehicles.service';
import { allocateNumber } from './numbering';
import { toDetail, toSummary, workOrderInclude } from './work-order.dto';

const AUDIT_ENTITY = 'WorkOrder';
const EDITABLE: readonly string[] = ['ESTIMATE', 'APPROVED', 'IN_PROGRESS'];

type Db = Prisma.TransactionClient | PrismaService;

const invalid = (field: string, message: string): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Request validation failed', { [field]: [message] });

/** Audited header fields (no version/timestamps). */
function auditView(row: WorkOrder): Record<string, unknown> {
  return {
    number: row.number,
    locationId: row.locationId,
    customerId: row.customerId,
    vehicleId: row.vehicleId,
    advisorId: row.advisorId,
    mileageIn: row.mileageIn,
    complaint: row.complaint,
    status: row.status,
    promisedAt: row.promisedAt?.toISOString() ?? null,
  };
}

/** Rows the viewer may see: location scope, and for technicians only orders with their own job. */
function visibleWhere(viewer: SessionUser): Prisma.WorkOrderWhereInput {
  const where: Prisma.WorkOrderWhereInput = { ...locationWhere(scopeFor(viewer)) };
  if (viewer.role === 'TECHNICIAN') where.jobs = { some: { technicianId: viewer.id } };
  return where;
}

@Injectable()
export class WorkOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly locations: LocationsService,
    private readonly customers: CustomersService,
    private readonly vehicles: VehiclesService,
    private readonly users: UsersService,
  ) {}

  /** Full detail; 404 when out of scope, or a technician with no job on the order. */
  async loadDetail(db: Db, id: string, viewer: SessionUser): Promise<WorkOrderDetail> {
    const row = await db.workOrder.findFirst({
      where: { id, ...visibleWhere(viewer) },
      include: workOrderInclude,
    });
    if (!row) throw notFound();
    return toDetail(row, viewer);
  }

  /**
   * Optimistic lock for every mutation: applies scope, then bumps `version` only if it matches.
   * 0 rows updated is 404 (missing or out of scope) or 409 STALE_VERSION. Returns the row after
   * the increment. Call first in the transaction; a later failure rolls the bump back.
   */
  async lockForUpdate(
    tx: Prisma.TransactionClient,
    id: string,
    version: number,
    viewer: SessionUser,
  ): Promise<WorkOrder> {
    const scoped = visibleWhere(viewer);
    const { count } = await tx.workOrder.updateMany({
      where: { id, version, ...scoped },
      data: { version: { increment: 1 } },
    });
    if (count === 0) {
      const exists = await tx.workOrder.findFirst({
        where: { id, ...scoped },
        select: { id: true },
      });
      if (!exists) throw notFound();
      throw conflict('STALE_VERSION', 'This work order changed; reload and try again');
    }
    return tx.workOrder.findUniqueOrThrow({ where: { id } });
  }

  /** Jobs, lines and header fields change only while the order is still open. */
  assertEditable(order: Pick<WorkOrder, 'status'>): void {
    if (!EDITABLE.includes(order.status)) {
      throw conflict('WORK_ORDER_LOCKED', 'This work order can no longer be edited');
    }
  }

  async list(viewer: SessionUser, query: WorkOrderListQuery): Promise<Page<WorkOrderSummary>> {
    const where: Prisma.WorkOrderWhereInput = {
      AND: [
        visibleWhere(viewer),
        query.locationId ? { locationId: query.locationId } : {},
        query.status ? { status: query.status } : {},
        query.customerId ? { customerId: query.customerId } : {},
      ],
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.workOrder.count({ where }),
      this.prisma.workOrder.findMany({
        where,
        include: workOrderInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return { items: rows.map(toSummary), total, page: query.page, pageSize: query.pageSize };
  }

  get(viewer: SessionUser, id: string): Promise<WorkOrderDetail> {
    return this.loadDetail(this.prisma, id, viewer);
  }

  async create(actor: SessionUser, input: WorkOrderCreateInput): Promise<WorkOrderDetail> {
    assertInScope(scopeFor(actor), input.locationId);
    const location = await this.locations.findForWorkOrder(input.locationId);
    if (!location) throw notFound();
    if (!location.active) throw conflict('LOCATION_INACTIVE', 'This location is inactive');
    if (!(await this.customers.exists(input.customerId))) {
      throw invalid('customerId', 'Customer does not exist');
    }
    const owner = await this.vehicles.findOwner(input.vehicleId);
    if (!owner) throw invalid('vehicleId', 'Vehicle does not exist');
    if (owner.customerId !== input.customerId) {
      throw invalid('vehicleId', 'Vehicle does not belong to this customer');
    }
    const advisorId =
      actor.role === 'ADVISOR' || !input.advisorId
        ? actor.id
        : await this.assertAdvisor(input.advisorId, input.locationId);

    const id = await this.prisma.$transaction(async (tx) => {
      // Last, so the counter row lock is held as briefly as possible.
      const seq = await allocateNumber(tx, location.id, 'WORK_ORDER');
      const created = await tx.workOrder.create({
        data: {
          number: `${location.code}-${seq}`,
          locationId: location.id,
          customerId: input.customerId,
          vehicleId: input.vehicleId,
          advisorId,
          mileageIn: input.mileageIn,
          complaint: input.complaint,
          promisedAt: input.promisedAt ? new Date(input.promisedAt) : null,
        },
      });
      await this.vehicles.recordMileage(tx, actor, input.vehicleId, input.mileageIn);
      await this.audit.record(tx, {
        userId: actor.id,
        entityType: AUDIT_ENTITY,
        entityId: created.id,
        action: 'CREATE',
        after: auditView(created),
      });
      return created.id;
    });
    return this.loadDetail(this.prisma, id, actor);
  }

  async update(
    actor: SessionUser,
    id: string,
    input: WorkOrderUpdateInput,
  ): Promise<WorkOrderDetail> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForUpdate(tx, id, input.version, actor);
      this.assertEditable(before);
      const data: Prisma.WorkOrderUncheckedUpdateInput = {};
      if (input.mileageIn !== undefined) data.mileageIn = input.mileageIn;
      if (input.complaint !== undefined) data.complaint = input.complaint;
      if (input.promisedAt !== undefined) {
        data.promisedAt = input.promisedAt === null ? null : new Date(input.promisedAt);
      }
      // Like create, only ADMIN/MANAGER may choose the advisor.
      if (input.advisorId !== undefined && actor.role !== 'ADVISOR') {
        data.advisorId = await this.assertAdvisor(input.advisorId, before.locationId);
      }
      const after = await tx.workOrder.update({ where: { id }, data });
      const beforeView = auditView(before);
      const afterView = auditView(after);
      if (JSON.stringify(beforeView) !== JSON.stringify(afterView)) {
        await this.audit.record(tx, {
          userId: actor.id,
          entityType: AUDIT_ENTITY,
          entityId: id,
          action: 'UPDATE',
          before: beforeView,
          after: afterView,
        });
      }
      return this.loadDetail(tx, id, actor);
    });
  }

  /** An advisor must be an active non-technician user who works at the order's location. */
  private async assertAdvisor(userId: string, locationId: string): Promise<string> {
    const user = await this.users.findAssignable(userId);
    const ok =
      user !== null &&
      user.active &&
      user.role !== 'TECHNICIAN' &&
      (user.role === 'ADMIN' || user.locationIds.includes(locationId));
    if (!ok) throw invalid('advisorId', 'Advisor must be an active staff member at this location');
    return userId;
  }
}
