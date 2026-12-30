import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  InvoiceListQuery,
  IssueInvoiceInput,
  PaymentCreateInput,
  VersionQuery,
  VoidInvoiceInput,
} from '@asm/shared';
import type { InvoiceSummary, Page, SessionUser, WorkOrderDetail } from '@asm/shared';
import { CurrentUser } from '../../auth/current-user.decorator';
import { Roles } from '../../auth/roles.decorator';
import { ParseUuidPipe } from '../../common/uuid-param.pipe';
import { ZodPipe } from '../../common/zod-pipe';
import { PdfService } from '../../pdf/pdf.service';
import { renderInvoiceHtml } from './invoice-html';
import { InvoicesService } from './invoices.service';

const idPipe = new ParseUuidPipe();

@Roles('ADMIN', 'MANAGER', 'ADVISOR')
@Controller('work-orders/:id/invoices')
export class InvoicesController {
  constructor(
    private readonly invoices: InvoicesService,
    private readonly pdf: PdfService,
  ) {}

  @Get(':invoiceId/invoice.pdf')
  async invoicePdf(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Param('invoiceId', idPipe) invoiceId: string,
    @Res() res: Response,
  ): Promise<void> {
    const invoice = await this.invoices.findForPdf(user, id, invoiceId);
    const pdf = await this.pdf.render(renderInvoiceHtml(invoice, new Date()));
    res
      .status(200)
      .set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="invoice-${invoice.number}.pdf"`,
      })
      .send(pdf);
  }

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

@Roles('ADMIN', 'MANAGER', 'ADVISOR')
@Controller('invoices')
export class InvoicesListController {
  constructor(private readonly invoices: InvoicesService) {}

  @Get()
  list(
    @CurrentUser() user: SessionUser,
    @Query(new ZodPipe(InvoiceListQuery)) query: InvoiceListQuery,
  ): Promise<Page<InvoiceSummary>> {
    return this.invoices.list(user, query);
  }
}
