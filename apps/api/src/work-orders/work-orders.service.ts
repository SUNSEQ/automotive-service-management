import { Injectable } from '@nestjs/common';
import type { Prisma, WorkOrder } from '@prisma/client';
import type {
  ApproveChangesInput,
  Page,
  SessionUser,
  TransitionInput,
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
import { invoiceInclude, toInvoice } from './invoices/invoice.dto';
import { allocateNumber } from './numbering';
import { canTransition, completionProblems, needsReapproval } from './rules/status';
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
    return (await this.loadDetailWithRate(db, id, viewer)).detail;
  }

  /** Detail plus the tax rate its totals were computed from (the same location read). */
  async loadDetailWithRate(
    db: Db,
    id: string,
    viewer: SessionUser,
  ): Promise<{ detail: WorkOrderDetail; taxRateBps: number }> {
    const row = await db.workOrder.findFirst({
      where: { id, ...visibleWhere(viewer) },
      include: workOrderInclude,
    });
    if (!row) throw notFound();
    // Technicians never see invoice data, so it is not even read for them.
    const invoices =
      viewer.role === 'TECHNICIAN'
        ? []
        : (
            await db.invoice.findMany({
              where: { workOrderId: id },
              include: invoiceInclude,
              orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
            })
          ).map(toInvoice);
    return { detail: toDetail(row, viewer, invoices), taxRateBps: row.location.taxRateBps };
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

  /** Data for the printable estimate; 409 ESTIMATE_UNAVAILABLE once invoiced or cancelled. */
  async estimateView(
    viewer: SessionUser,
    id: string,
  ): Promise<{
    location: { name: string; address: string; phone: string };
    detail: WorkOrderDetail;
  }> {
    const detail = await this.loadDetail(this.prisma, id, viewer);
    if (detail.status === 'INVOICED' || detail.status === 'CANCELLED') {
      throw conflict('ESTIMATE_UNAVAILABLE', 'No estimate is available for this work order');
    }
    // Display-only read through the Prisma relation (module-boundary rule).
    const row = await this.prisma.workOrder.findUniqueOrThrow({
      where: { id },
      select: { location: { select: { name: true, address: true, phone: true } } },
    });
    return { location: row.location, detail };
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
      // allocateNumber takes the counter row lock and holds it until commit, so keep the
      // rest of this transaction short.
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
        data.advisorId = await this.assertAdvisor(input.advisorId, before.locationId, tx);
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

  /** Lock, validate the move and its guards, change status, audit; all in one transaction. */
  transition(actor: SessionUser, id: string, input: TransitionInput): Promise<WorkOrderDetail> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForUpdate(tx, id, input.version, actor);
      if (!canTransition(before.status, input.to)) {
        throw conflict('INVALID_TRANSITION', `Cannot move from ${before.status} to ${input.to}`);
      }
      const current = await this.loadDetail(tx, id, actor);
      const data: Prisma.WorkOrderUncheckedUpdateInput = { status: input.to };
      if (input.to === 'APPROVED') {
        const lineCount = current.jobs.reduce(
          (n, j) => n + j.laborLines.length + j.partLines.length,
          0,
        );
        if (lineCount === 0) throw conflict('NOTHING_TO_APPROVE', 'Add at least one line first');
        data.approvedTotalCents = current.totals.totalCents;
      } else if (input.to === 'COMPLETED') {
        const problems = completionProblems(
          current.jobs.map((j) => ({
            title: j.title,
            lineCount: j.laborLines.length + j.partLines.length,
          })),
        );
        if (problems.length > 0)
          throw conflict('COMPLETION_REQUIREMENTS_UNMET', problems.join('; '));
        if (needsReapproval(before.status, current.totals.totalCents, before.approvedTotalCents)) {
          throw conflict('REAPPROVAL_REQUIRED', 'The total increased; approve the changes first');
        }
        data.completedAt = new Date();
      } else if (input.to === 'IN_PROGRESS' && before.status === 'COMPLETED') {
        // Reopen: approvedTotalCents is kept so a higher total still needs re-approval.
        data.completedAt = null;
      }
      const after = await tx.workOrder.update({ where: { id }, data });
      await this.audit.record(tx, {
        userId: actor.id,
        entityType: AUDIT_ENTITY,
        entityId: id,
        action: 'UPDATE',
        before: {
          status: before.status,
          completedAt: before.completedAt?.toISOString() ?? null,
          approvedTotalCents: before.approvedTotalCents,
        },
        after: {
          status: after.status,
          completedAt: after.completedAt?.toISOString() ?? null,
          approvedTotalCents: after.approvedTotalCents,
        },
      });
      return this.loadDetail(tx, id, actor);
    });
  }

  /** The customer accepted the higher total: record it as the new approved total. */
  approveChanges(
    actor: SessionUser,
    id: string,
    input: ApproveChangesInput,
  ): Promise<WorkOrderDetail> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForUpdate(tx, id, input.version, actor);
      const current = await this.loadDetail(tx, id, actor);
      if (!current.needsReapproval) {
        throw conflict('NOTHING_TO_APPROVE', 'There are no changes to approve');
      }
      await tx.workOrder.update({
        where: { id },
        data: { approvedTotalCents: current.totals.totalCents },
      });
      await this.audit.record(tx, {
        userId: actor.id,
        entityType: AUDIT_ENTITY,
        entityId: id,
        action: 'UPDATE',
        before: { approvedTotalCents: before.approvedTotalCents },
        after: { approvedTotalCents: current.totals.totalCents },
      });
      return this.loadDetail(tx, id, actor);
    });
  }

  /** An advisor must be an active non-technician user who works at the order's location. */
  private async assertAdvisor(
    userId: string,
    locationId: string,
    db?: Prisma.TransactionClient,
  ): Promise<string> {
    const user = await this.users.findAssignable(userId, db);
    const ok =
      user !== null &&
      user.active &&
      user.role !== 'TECHNICIAN' &&
      (user.role === 'ADMIN' || user.locationIds.includes(locationId));
    if (!ok) throw invalid('advisorId', 'Advisor must be an active staff member at this location');
    return userId;
  }
}
