import { Body, Controller, Delete, HttpCode, Param, Post, Query } from '@nestjs/common';
import { IssueInvoiceInput, PaymentCreateInput, VersionQuery, VoidInvoiceInput } from '@asm/shared';
import type { SessionUser, WorkOrderDetail } from '@asm/shared';
import { CurrentUser } from '../../auth/current-user.decorator';
import { Roles } from '../../auth/roles.decorator';
import { ParseUuidPipe } from '../../common/uuid-param.pipe';
import { ZodPipe } from '../../common/zod-pipe';
import { InvoicesService } from './invoices.service';

const idPipe = new ParseUuidPipe();

@Roles('ADMIN', 'MANAGER', 'ADVISOR')
@Controller('work-orders/:id/invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Post()
  issue(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Body(new ZodPipe(IssueInvoiceInput)) body: IssueInvoiceInput,
  ): Promise<WorkOrderDetail> {
    return this.invoices.issue(user, id, body);
  }

  @Post(':invoiceId/payments')
  recordPayment(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Param('invoiceId', idPipe) invoiceId: string,
    @Body(new ZodPipe(PaymentCreateInput)) body: PaymentCreateInput,
  ): Promise<WorkOrderDetail> {
    return this.invoices.recordPayment(user, id, invoiceId, body);
  }

  @Roles('ADMIN', 'MANAGER')
  @Delete(':invoiceId/payments/:paymentId')
  deletePayment(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Param('invoiceId', idPipe) invoiceId: string,
    @Param('paymentId', idPipe) paymentId: string,
    @Query(new ZodPipe(VersionQuery)) query: VersionQuery,
  ): Promise<WorkOrderDetail> {
    return this.invoices.deletePayment(user, id, invoiceId, paymentId, query);
  }

  @Roles('ADMIN', 'MANAGER')
  @Post(':invoiceId/void')
  @HttpCode(200)
  voidInvoice(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Param('invoiceId', idPipe) invoiceId: string,
    @Body(new ZodPipe(VoidInvoiceInput)) body: VoidInvoiceInput,
  ): Promise<WorkOrderDetail> {
    return this.invoices.voidInvoice(user, id, invoiceId, body);
  }
}
