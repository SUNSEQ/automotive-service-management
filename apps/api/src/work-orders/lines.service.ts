import { Injectable } from '@nestjs/common';
import type { LaborLine, PartLine, Prisma, WorkOrder, WorkOrderJob } from '@prisma/client';
import type {
  JobCreateInput,
  JobUpdateInput,
  LaborLineCreateInput,
  LaborLineUpdateInput,
  PartLineCreateInput,
  PartLineUpdateInput,
  SessionUser,
  WorkOrderDetail,
} from '@asm/shared';
import { AuditService } from '../audit/audit.service';
import { AppError, notFound } from '../common/app-errors';
import { LocationsService } from '../locations/locations.service';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { laborAmountCents, MAX_LINE_CENTS, MAX_ORDER_CENTS, partAmountCents } from './rules/money';
import { WorkOrdersService } from './work-orders.service';

type Tx = Prisma.TransactionClient;
type EntityType = 'WorkOrderJob' | 'LaborLine' | 'PartLine';

const jobView = (j: WorkOrderJob, workOrderId: string) => ({
  workOrderId,
  title: j.title,
  technicianId: j.technicianId,
  cause: j.cause,
  correction: j.correction,
  sortOrder: j.sortOrder,
});
const laborView = (l: LaborLine, workOrderId: string) => ({
  workOrderId,
  jobId: l.jobId,
  description: l.description,
  hours: Number(l.hours),
  rateCents: l.rateCents,
  taxable: l.taxable,
});
const partView = (p: PartLine, workOrderId: string) => ({
  workOrderId,
  jobId: p.jobId,
  partNumber: p.partNumber,
  description: p.description,
  quantity: Number(p.quantity),
  unitCostCents: p.unitCostCents,
  unitPriceCents: p.unitPriceCents,
  taxable: p.taxable,
});

@Injectable()
export class LinesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly orders: WorkOrdersService,
    private readonly locations: LocationsService,
    private readonly users: UsersService,
  ) {}

  /** One transaction: version lock, editable check, the change, then the full detail. */
  private mutate(
    actor: SessionUser,
    orderId: string,
    version: number,
    change: (tx: Tx, order: WorkOrder) => Promise<void>,
  ): Promise<WorkOrderDetail> {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.orders.lockForUpdate(tx, orderId, version, actor);
      this.orders.assertEditable(order);
      await change(tx, order);
      const detail = await this.orders.loadDetail(tx, orderId, actor);
      if (detail.totals.totalCents > MAX_ORDER_CENTS) {
        throw new AppError(
          400,
          'VALIDATION_FAILED',
          `The order total would exceed the maximum of ${MAX_ORDER_CENTS / 100} dollars`,
          { total: ['Order total is too large'] },
        );
      }
      return detail;
    });
  }

  private record(
    tx: Tx,
    actor: SessionUser,
    entityType: EntityType,
    entityId: string,
    action: 'CREATE' | 'UPDATE' | 'DELETE',
    before?: object,
    after?: object,
  ): Promise<void> {
    return this.audit.record(tx, { userId: actor.id, entityType, entityId, action, before, after });
  }

  private async findJob(tx: Tx, orderId: string, jobId: string): Promise<WorkOrderJob> {
    const job = await tx.workOrderJob.findFirst({ where: { id: jobId, workOrderId: orderId } });
    if (!job) throw notFound();
    return job;
  }

  private assertLineAmount(amountCents: number, fields: Record<string, string[]>): void {
    if (amountCents > MAX_LINE_CENTS) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Request validation failed', fields);
    }
  }

  private assertLaborAmount(hours: number, rateCents: number): void {
    const msg = ['Line amount may not exceed $1,000,000'];
    this.assertLineAmount(laborAmountCents(hours, rateCents), { hours: msg, rateCents: msg });
  }

  private assertPartAmount(quantity: number, unitPriceCents: number): void {
    const msg = ['Line amount may not exceed $1,000,000'];
    this.assertLineAmount(partAmountCents(quantity, unitPriceCents), {
      quantity: msg,
      unitPriceCents: msg,
    });
  }

  /** The technician must be an active TECHNICIAN assigned to the order's location. */
  private async assertTechnician(tx: Tx, technicianId: string, locationId: string): Promise<void> {
    const user = await this.users.findAssignable(technicianId, tx);
    const ok =
      user !== null &&
      user.active &&
      user.role === 'TECHNICIAN' &&
      user.locationIds.includes(locationId);
    if (!ok) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Request validation failed', {
        technicianId: ['Technician must be active and assigned to this location'],
      });
    }
  }

  // ---- jobs ----

  createJob(actor: SessionUser, orderId: string, input: JobCreateInput): Promise<WorkOrderDetail> {
    return this.mutate(actor, orderId, input.version, async (tx, order) => {
      if (input.technicianId) await this.assertTechnician(tx, input.technicianId, order.locationId);
      const max = await tx.workOrderJob.aggregate({
        where: { workOrderId: orderId },
        _max: { sortOrder: true },
      });
      const job = await tx.workOrderJob.create({
        data: {
          workOrderId: orderId,
          title: input.title,
          technicianId: input.technicianId ?? null,
          cause: input.cause,
          correction: input.correction,
          sortOrder: (max._max.sortOrder ?? 0) + 1,
        },
      });
      await this.record(
        tx,
        actor,
        'WorkOrderJob',
        job.id,
        'CREATE',
        undefined,
        jobView(job, orderId),
      );
    });
  }

  updateJob(
    actor: SessionUser,
    orderId: string,
    jobId: string,
    input: JobUpdateInput,
  ): Promise<WorkOrderDetail> {
    return this.mutate(actor, orderId, input.version, async (tx, order) => {
      const before = await this.findJob(tx, orderId, jobId);
      if (input.technicianId) await this.assertTechnician(tx, input.technicianId, order.locationId);
      const data: Prisma.WorkOrderJobUncheckedUpdateInput = {};
      if (input.title !== undefined) data.title = input.title;
      if (input.technicianId !== undefined) data.technicianId = input.technicianId;
      if (input.cause !== undefined) data.cause = input.cause;
      if (input.correction !== undefined) data.correction = input.correction;
      const after = await tx.workOrderJob.update({ where: { id: jobId }, data });
      await this.record(
        tx,
        actor,
        'WorkOrderJob',
        jobId,
        'UPDATE',
        jobView(before, orderId),
        jobView(after, orderId),
      );
    });
  }

  deleteJob(
    actor: SessionUser,
    orderId: string,
    jobId: string,
    version: number,
  ): Promise<WorkOrderDetail> {
    return this.mutate(actor, orderId, version, async (tx) => {
      const job = await this.findJob(tx, orderId, jobId);
      await tx.workOrderJob.delete({ where: { id: jobId } });
      await this.record(tx, actor, 'WorkOrderJob', jobId, 'DELETE', jobView(job, orderId));
    });
  }

  // ---- labor lines ----

  createLaborLine(
    actor: SessionUser,
    orderId: string,
    jobId: string,
    input: LaborLineCreateInput,
  ): Promise<WorkOrderDetail> {
    return this.mutate(actor, orderId, input.version, async (tx, order) => {
      await this.findJob(tx, orderId, jobId);
      const location = await this.locations.findForWorkOrder(order.locationId, tx);
      if (!location) throw notFound();
      const rateCents = input.rateCents ?? location.laborRateCents;
      this.assertLaborAmount(input.hours, rateCents);
      const max = await tx.laborLine.aggregate({ where: { jobId }, _max: { sortOrder: true } });
      const created = await tx.laborLine.create({
        data: {
          jobId,
          description: input.description,
          hours: input.hours,
          rateCents,
          taxable: input.taxable ?? location.laborTaxable,
          sortOrder: (max._max.sortOrder ?? 0) + 1,
        },
      });
      await this.record(
        tx,
        actor,
        'LaborLine',
        created.id,
        'CREATE',
        undefined,
        laborView(created, orderId),
      );
    });
  }

  updateLaborLine(
    actor: SessionUser,
    orderId: string,
    jobId: string,
    lineId: string,
    input: LaborLineUpdateInput,
  ): Promise<WorkOrderDetail> {
    return this.mutate(actor, orderId, input.version, async (tx) => {
      await this.findJob(tx, orderId, jobId);
      const before = await tx.laborLine.findFirst({ where: { id: lineId, jobId } });
      if (!before) throw notFound();
      this.assertLaborAmount(
        input.hours ?? Number(before.hours),
        input.rateCents ?? before.rateCents,
      );
      const data: Prisma.LaborLineUncheckedUpdateInput = {};
      if (input.description !== undefined) data.description = input.description;
      if (input.hours !== undefined) data.hours = input.hours;
      if (input.rateCents !== undefined) data.rateCents = input.rateCents;
      if (input.taxable !== undefined) data.taxable = input.taxable;
      const after = await tx.laborLine.update({ where: { id: lineId }, data });
      await this.record(
        tx,
        actor,
        'LaborLine',
        lineId,
        'UPDATE',
        laborView(before, orderId),
        laborView(after, orderId),
      );
    });
  }

  deleteLaborLine(
    actor: SessionUser,
    orderId: string,
    jobId: string,
    lineId: string,
    version: number,
  ): Promise<WorkOrderDetail> {
    return this.mutate(actor, orderId, version, async (tx) => {
      await this.findJob(tx, orderId, jobId);
      const line = await tx.laborLine.findFirst({ where: { id: lineId, jobId } });
      if (!line) throw notFound();
      await tx.laborLine.delete({ where: { id: lineId } });
      await this.record(tx, actor, 'LaborLine', lineId, 'DELETE', laborView(line, orderId));
    });
  }

  // ---- part lines ----

  createPartLine(
    actor: SessionUser,
    orderId: string,
    jobId: string,
    input: PartLineCreateInput,
  ): Promise<WorkOrderDetail> {
    return this.mutate(actor, orderId, input.version, async (tx) => {
      await this.findJob(tx, orderId, jobId);
      this.assertPartAmount(input.quantity, input.unitPriceCents);
      const max = await tx.partLine.aggregate({ where: { jobId }, _max: { sortOrder: true } });
      const created = await tx.partLine.create({
        data: {
          jobId,
          partNumber: input.partNumber ?? null,
          description: input.description,
          quantity: input.quantity,
          unitCostCents: input.unitCostCents,
          unitPriceCents: input.unitPriceCents,
          taxable: input.taxable ?? true,
          sortOrder: (max._max.sortOrder ?? 0) + 1,
        },
      });
      await this.record(
        tx,
        actor,
        'PartLine',
        created.id,
        'CREATE',
        undefined,
        partView(created, orderId),
      );
    });
  }

  updatePartLine(
    actor: SessionUser,
    orderId: string,
    jobId: string,
    lineId: string,
    input: PartLineUpdateInput,
  ): Promise<WorkOrderDetail> {
    return this.mutate(actor, orderId, input.version, async (tx) => {
      await this.findJob(tx, orderId, jobId);
      const before = await tx.partLine.findFirst({ where: { id: lineId, jobId } });
      if (!before) throw notFound();
      this.assertPartAmount(
        input.quantity ?? Number(before.quantity),
        input.unitPriceCents ?? before.unitPriceCents,
      );
      const data: Prisma.PartLineUncheckedUpdateInput = {};
      // null clears the part number; undefined (absent or blank) leaves it alone.
      if (input.partNumber !== undefined) data.partNumber = input.partNumber;
      if (input.description !== undefined) data.description = input.description;
      if (input.quantity !== undefined) data.quantity = input.quantity;
      if (input.unitCostCents !== undefined) data.unitCostCents = input.unitCostCents;
      if (input.unitPriceCents !== undefined) data.unitPriceCents = input.unitPriceCents;
      if (input.taxable !== undefined) data.taxable = input.taxable;
      const after = await tx.partLine.update({ where: { id: lineId }, data });
      await this.record(
        tx,
        actor,
        'PartLine',
        lineId,
        'UPDATE',
        partView(before, orderId),
        partView(after, orderId),
      );
    });
  }

  deletePartLine(
    actor: SessionUser,
    orderId: string,
    jobId: string,
    lineId: string,
    version: number,
  ): Promise<WorkOrderDetail> {
    return this.mutate(actor, orderId, version, async (tx) => {
      await this.findJob(tx, orderId, jobId);
      const line = await tx.partLine.findFirst({ where: { id: lineId, jobId } });
      if (!line) throw notFound();
      await tx.partLine.delete({ where: { id: lineId } });
      await this.record(tx, actor, 'PartLine', lineId, 'DELETE', partView(line, orderId));
    });
  }
}
