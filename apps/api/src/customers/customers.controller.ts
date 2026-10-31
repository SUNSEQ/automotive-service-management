import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { CustomerInput, CustomerSearchQuery } from '@asm/shared';
import type { Customer, Page, SessionUser } from '@asm/shared';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { ParseUuidPipe } from '../common/uuid-param.pipe';
import { ZodPipe } from '../common/zod-pipe';
import { CustomersService } from './customers.service';
import type { CustomerDetail, CustomerListItem } from './customers.service';

const idPipe = new ParseUuidPipe();

@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  list(
    @Query(new ZodPipe(CustomerSearchQuery)) query: CustomerSearchQuery,
  ): Promise<Page<CustomerListItem>> {
    return this.customers.list(query);
  }

  @Get(':id')
  get(@Param('id', idPipe) id: string): Promise<CustomerDetail> {
    return this.customers.get(id);
  }

  @Roles('ADMIN', 'MANAGER', 'ADVISOR')
  @Post()
  create(
    @CurrentUser() user: SessionUser,
    @Body(new ZodPipe(CustomerInput)) body: CustomerInput,
  ): Promise<Customer> {
    return this.customers.create(user, body);
  }

  @Roles('ADMIN', 'MANAGER', 'ADVISOR')
  @Put(':id')
  update(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Body(new ZodPipe(CustomerInput)) body: CustomerInput,
  ): Promise<Customer> {
    return this.customers.update(user, id, body);
  }
}
