import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { invoiceStatus, isReceivedOnAllowed } from '@asm/shared';
import type {
  DeletePaymentInput,
  IssueInvoiceInput,
  PaymentCreateInput,
  SessionUser,
  VoidInvoiceInput,
  WorkOrderDetail,
} from '@asm/shared';
import type { Invoice, InvoiceListQuery, InvoiceSnapshot, InvoiceSummary, Page } from '@asm/shared';
import { assertInScope, scopeFor } from '../../auth/location-scope';
import { AuditService } from '../../audit/audit.service';
import { AppError, conflict, notFound } from '../../common/app-errors';
import { CustomersService } from '../../customers/customers.service';
import { LocationsService } from '../../locations/locations.service';
import { PrismaService } from '../../prisma/prisma.service';
import { VehiclesService } from '../../vehicles/vehicles.service';
import { allocateNumber } from '../numbering';
import { WorkOrdersService } from '../work-orders.service';
import { buildInvoiceSnapshot } from './snapshot';

@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly orders: WorkOrdersService,
    private readonly locations: LocationsService,
    private readonly customers: CustomersService,
    private readonly vehicles: VehiclesService,
  ) {}

  /** One location's invoices, newest issued first; an out-of-scope location is 404. */
  async list(viewer: SessionUser, query: InvoiceListQuery): Promise<Page<InvoiceSummary>> {
    assertInScope(scopeFor(viewer), query.locationId);
    const total = this.prisma.invoice.fields.totalCents;
    const open = { voidedAt: null };
    const byStatus: Record<InvoiceListQuery['status'], Prisma.InvoiceWhereInput> = {
      OUTSTANDING: { ...open, paidCents: { lt: total } },
      // totalCents > 0: a $0 invoice is PAID (invoiceStatus), never UNPAID.
      UNPAID: { ...open, paidCents: 0, totalCents: { gt: 0 } },
      PARTLY_PAID: { ...open, paidCents: { gt: 0, lt: total } },
      PAID: { ...open, paidCents: { gte: total } },
      VOID: { voidedAt: { not: null } },
      ALL: {},
    };
    const where: Prisma.InvoiceWhereInput = {
      locationId: query.locationId,
      ...byStatus[query.status],
    };
    const [count, rows] = await this.prisma.$transaction([
      this.prisma.invoice.count({ where }),
      this.prisma.invoice.findMany({
        where,
        include: { workOrder: { select: { id: true, number: true } } },
        orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    const items = rows.map((r): InvoiceSummary => {
      const voided = r.voidedAt !== null;
      return {
        id: r.id,
        number: r.number,
        issuedAt: r.issuedAt.toISOString(),
        workOrder: r.workOrder,
        customerName: (r.snapshot as unknown as InvoiceSnapshot).customer.name,
        totalCents: r.totalCents,
        balanceCents: voided ? 0 : r.totalCents - r.paidCents,
        status: invoiceStatus({ totalCents: r.totalCents, paidCents: r.paidCents, voided }),
      };
    });
    return { items, total: count, page: query.page, pageSize: query.pageSize };
  }

  /** COMPLETED to INVOICED: freezes a snapshot and the money columns; one transaction. */
  issue(
    actor: SessionUser,
    workOrderId: string,
    input: IssueInvoiceInput,
  ): Promise<WorkOrderDetail> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.orders.lockForUpdate(tx, workOrderId, input.version, actor);
      if (before.status !== 'COMPLETED') {
        throw conflict('INVALID_TRANSITION', `Cannot invoice a ${before.status} work order`);
      }
      const { detail, taxRateBps } = await this.orders.loadDetailWithRate(tx, workOrderId, actor);
      // Allocate late: the counter row lock is held until commit.
      const seq = await allocateNumber(tx, before.locationId, 'INVOICE');
      const location = await this.locations.findForWorkOrder(before.locationId, tx);
      const customer = await this.customers.findAddress(before.customerId, tx);
      const vehicle = await this.vehicles.findVin(before.vehicleId, tx);
      if (!location || !customer || !vehicle) throw notFound();

      const invoice = await tx.invoice
        .create({
          data: {
            workOrderId,
            locationId: before.locationId,
            number: `${location.code}-INV-${seq}`,
            issuedById: actor.id,
            laborCents: detail.totals.laborCents,
            partsCents: detail.totals.partsCents,
            taxableCents: detail.totals.taxableCents,
            taxCents: detail.totals.taxCents,
            totalCents: detail.totals.totalCents,
            taxRateBps,
            snapshot: buildInvoiceSnapshot(
              detail,
              { ...location, taxRateBps },
              customer,
              vehicle,
            ) as object,
          },
        })
        .catch((err: unknown) => {
          // Active-invoice partial index or (locationId, number): a concurrent issue won.
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
            throw conflict('STALE_VERSION', 'This work order changed; reload and try again');
          }
          throw err;
        });
      await tx.workOrder.update({ where: { id: workOrderId }, data: { status: 'INVOICED' } });
      await this.audit.record(tx, {
        userId: actor.id,
        entityType: 'Invoice',
        entityId: invoice.id,
        action: 'CREATE',
        after: {
          number: invoice.number,
          workOrderId,
          locationId: invoice.locationId,
          laborCents: invoice.laborCents,
          partsCents: invoice.partsCents,
          taxCents: invoice.taxCents,
          totalCents: invoice.totalCents,
          taxRateBps: invoice.taxRateBps,
        },
      });
      await this.audit.record(tx, {
        userId: actor.id,
        entityType: 'WorkOrder',
        entityId: workOrderId,
        action: 'UPDATE',
        before: { status: before.status },
        after: { status: 'INVOICED' },
      });
      return this.orders.loadDetail(tx, workOrderId, actor);
    });
  }

  /** The invoice for printing; the order lookup applies the viewer's location scope (404 if out). */
  async findForPdf(viewer: SessionUser, workOrderId: string, invoiceId: string): Promise<Invoice> {
    const detail = await this.orders.get(viewer, workOrderId);
    const invoice = detail.invoices.find((i) => i.id === invoiceId);
    if (!invoice) throw notFound();
    return invoice;
  }

  /** The invoice must belong to this order; call after lockForUpdate. */
  private async findInvoice(tx: Prisma.TransactionClient, workOrderId: string, invoiceId: string) {
    const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, workOrderId } });
    if (!invoice) throw notFound();
    return invoice;
  }

  recordPayment(
    actor: SessionUser,
    workOrderId: string,
    invoiceId: string,
    input: PaymentCreateInput,
  ): Promise<WorkOrderDetail> {
    return this.prisma.$transaction(async (tx) => {
      await this.orders.lockForUpdate(tx, workOrderId, input.version, actor);
      const invoice = await this.findInvoice(tx, workOrderId, invoiceId);
      if (invoice.voidedAt) throw conflict('INVOICE_VOID', 'This invoice is void');
      if (!isReceivedOnAllowed(input.receivedOn, new Date())) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Request validation failed', {
          receivedOn: ['Date is too far in the future'],
        });
      }
      if (input.amountCents > invoice.totalCents - invoice.paidCents) {
        throw conflict('OVERPAYMENT', 'The payment is more than the balance due');
      }
      const payment = await tx.payment.create({
        data: {
          invoiceId,
          method: input.method,
          amountCents: input.amountCents,
          reference: input.reference ?? null,
          receivedOn: new Date(`${input.receivedOn}T00:00:00Z`),
          recordedById: actor.id,
        },
      });
      await tx.invoice.update({
        where: { id: invoiceId },
        data: { paidCents: { increment: input.amountCents } },
      });
      await this.audit.record(tx, {
        userId: actor.id,
        entityType: 'Payment',
        entityId: payment.id,
        action: 'CREATE',
        after: {
          invoiceId,
          method: payment.method,
          amountCents: payment.amountCents,
          reference: payment.reference,
          receivedOn: input.receivedOn,
        },
      });
      return this.orders.loadDetail(tx, workOrderId, actor);
    });
  }

  /** Removes a payment; the audit row keeps the full payment and the reason (who, when, why). */
  deletePayment(
    actor: SessionUser,
    workOrderId: string,
    invoiceId: string,
    paymentId: string,
    input: DeletePaymentInput,
  ): Promise<WorkOrderDetail> {
    return this.prisma.$transaction(async (tx) => {
      await this.orders.lockForUpdate(tx, workOrderId, input.version, actor);
      await this.findInvoice(tx, workOrderId, invoiceId);
      const payment = await tx.payment.findFirst({ where: { id: paymentId, invoiceId } });
      if (!payment) throw notFound();
      await tx.payment.delete({ where: { id: paymentId } });
      await tx.invoice.update({
        where: { id: invoiceId },
        data: { paidCents: { decrement: payment.amountCents } },
      });
      await this.audit.record(tx, {
        userId: actor.id,
        entityType: 'Payment',
        entityId: paymentId,
        action: 'DELETE',
        before: {
          invoiceId,
          method: payment.method,
          amountCents: payment.amountCents,
          reference: payment.reference,
          receivedOn: payment.receivedOn.toISOString().slice(0, 10),
          recordedById: payment.recordedById,
          createdAt: payment.createdAt.toISOString(),
        },
        after: { reason: input.reason },
      });
      return this.orders.loadDetail(tx, workOrderId, actor);
    });
  }

  /** Voids an invoice that has no payments and returns the order to COMPLETED. */
  voidInvoice(
    actor: SessionUser,
    workOrderId: string,
    invoiceId: string,
    input: VoidInvoiceInput,
  ): Promise<WorkOrderDetail> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.orders.lockForUpdate(tx, workOrderId, input.version, actor);
      const invoice = await this.findInvoice(tx, workOrderId, invoiceId);
      if (invoice.voidedAt) throw conflict('INVOICE_VOID', 'This invoice is already void');
      const payments = await tx.payment.count({ where: { invoiceId } });
      if (payments > 0 || invoice.paidCents > 0) {
        throw conflict('INVOICE_HAS_PAYMENTS', 'Delete the payments before voiding this invoice');
      }
      const voidedAt = new Date();
      await tx.invoice.update({
        where: { id: invoiceId },
        data: { voidedAt, voidedById: actor.id, voidReason: input.reason },
      });
      await tx.workOrder.update({ where: { id: workOrderId }, data: { status: 'COMPLETED' } });
      await this.audit.record(tx, {
        userId: actor.id,
        entityType: 'Invoice',
        entityId: invoiceId,
        action: 'UPDATE',
        before: { voidedAt: null, voidedById: null, voidReason: null },
        after: { voidedAt: voidedAt.toISOString(), voidedById: actor.id, voidReason: input.reason },
      });
      await this.audit.record(tx, {
        userId: actor.id,
        entityType: 'WorkOrder',
        entityId: workOrderId,
        action: 'UPDATE',
        before: { status: before.status },
        after: { status: 'COMPLETED' },
      });
      return this.orders.loadDetail(tx, workOrderId, actor);
    });
  }
}
