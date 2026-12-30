import { Body, Controller, Param, Post } from '@nestjs/common';
import { IssueInvoiceInput } from '@asm/shared';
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
}
