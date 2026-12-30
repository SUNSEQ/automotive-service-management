import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  ApproveChangesInput,
  TransitionInput,
  WorkOrderCreateInput,
  WorkOrderListQuery,
  WorkOrderUpdateInput,
} from '@asm/shared';
import type { Page, SessionUser, WorkOrderDetail, WorkOrderSummary } from '@asm/shared';
import { CurrentUser } from '../auth/current-user.decorator';
import { appTimeZone } from '../common/time-zone';
import { Roles } from '../auth/roles.decorator';
import { ParseUuidPipe } from '../common/uuid-param.pipe';
import { ZodPipe } from '../common/zod-pipe';
import { PdfService } from '../pdf/pdf.service';
import { renderEstimateHtml } from './estimate/estimate-html';
import { WorkOrdersService } from './work-orders.service';

const idPipe = new ParseUuidPipe();

@Controller('work-orders')
export class WorkOrdersController {
  constructor(
    private readonly orders: WorkOrdersService,
    private readonly pdf: PdfService,
  ) {}

  @Get()
  list(
    @CurrentUser() user: SessionUser,
    @Query(new ZodPipe(WorkOrderListQuery)) query: WorkOrderListQuery,
  ): Promise<Page<WorkOrderSummary>> {
    return this.orders.list(user, query);
  }

  @Roles('ADMIN', 'MANAGER', 'ADVISOR')
  @Post()
  create(
    @CurrentUser() user: SessionUser,
    @Body(new ZodPipe(WorkOrderCreateInput)) body: WorkOrderCreateInput,
  ): Promise<WorkOrderDetail> {
    return this.orders.create(user, body);
  }

  @Get(':id')
  get(@CurrentUser() user: SessionUser, @Param('id', idPipe) id: string): Promise<WorkOrderDetail> {
    return this.orders.get(user, id);
  }

  @Roles('ADMIN', 'MANAGER', 'ADVISOR')
  @Get(':id/estimate.pdf')
  async estimate(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Res() res: Response,
  ): Promise<void> {
    const { location, detail } = await this.orders.estimateView(user, id);
    const pdf = await this.pdf.render(
      renderEstimateHtml({ location, detail, printedAt: new Date(), timeZone: appTimeZone() }),
    );
    res
      .status(200)
      .set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="estimate-${detail.number}.pdf"`,
        'Cache-Control': 'no-store',
      })
      .send(pdf);
  }

  @Roles('ADMIN', 'MANAGER', 'ADVISOR')
  @Patch(':id')
  update(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Body(new ZodPipe(WorkOrderUpdateInput)) body: WorkOrderUpdateInput,
  ): Promise<WorkOrderDetail> {
    return this.orders.update(user, id, body);
  }

  @Roles('ADMIN', 'MANAGER', 'ADVISOR')
  @Post(':id/transitions')
  @HttpCode(200)
  transition(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Body(new ZodPipe(TransitionInput)) body: TransitionInput,
  ): Promise<WorkOrderDetail> {
    return this.orders.transition(user, id, body);
  }

  @Roles('ADMIN', 'MANAGER', 'ADVISOR')
  @Post(':id/approve-changes')
  @HttpCode(200)
  approveChanges(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Body(new ZodPipe(ApproveChangesInput)) body: ApproveChangesInput,
  ): Promise<WorkOrderDetail> {
    return this.orders.approveChanges(user, id, body);
  }
}
