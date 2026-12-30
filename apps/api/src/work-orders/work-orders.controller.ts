import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { WorkOrderCreateInput, WorkOrderListQuery, WorkOrderUpdateInput } from '@asm/shared';
import type { Page, SessionUser, WorkOrderDetail, WorkOrderSummary } from '@asm/shared';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { ParseUuidPipe } from '../common/uuid-param.pipe';
import { ZodPipe } from '../common/zod-pipe';
import { WorkOrdersService } from './work-orders.service';

const idPipe = new ParseUuidPipe();

@Controller('work-orders')
export class WorkOrdersController {
  constructor(private readonly orders: WorkOrdersService) {}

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
  @Patch(':id')
  update(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Body(new ZodPipe(WorkOrderUpdateInput)) body: WorkOrderUpdateInput,
  ): Promise<WorkOrderDetail> {
    return this.orders.update(user, id, body);
  }
}
