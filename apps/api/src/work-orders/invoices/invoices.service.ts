import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { IssueInvoiceInput, SessionUser, WorkOrderDetail } from '@asm/shared';
import { AuditService } from '../../audit/audit.service';
import { conflict, notFound } from '../../common/app-errors';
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
}
