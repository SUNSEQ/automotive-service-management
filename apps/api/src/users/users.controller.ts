import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { PageQuery, UserCreateInput, UserUpdateInput, password } from '@asm/shared';
import type { Page, SessionUser } from '@asm/shared';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { ParseUuidPipe } from '../common/uuid-param.pipe';
import { ZodPipe } from '../common/zod-pipe';
import { UsersService, type UserDto } from './users.service';

const idPipe = new ParseUuidPipe();

const UserListQuery = PageQuery.extend({ q: z.string().trim().default('') });
type UserListQuery = z.infer<typeof UserListQuery>;

const ResetPasswordInput = z.object({ temporaryPassword: password });
type ResetPasswordInput = z.infer<typeof ResetPasswordInput>;

@Roles('ADMIN')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list(@Query(new ZodPipe(UserListQuery)) query: UserListQuery): Promise<Page<UserDto>> {
    return this.users.list(query);
  }

  @Get(':id')
  get(@Param('id', idPipe) id: string): Promise<UserDto> {
    return this.users.get(id);
  }

  @Post()
  create(
    @CurrentUser() actor: SessionUser,
    @Body(new ZodPipe(UserCreateInput)) body: UserCreateInput,
  ): Promise<UserDto> {
    return this.users.create(actor, body);
  }

  @Patch(':id')
  update(
    @CurrentUser() actor: SessionUser,
    @Param('id', idPipe) id: string,
    @Body(new ZodPipe(UserUpdateInput)) body: UserUpdateInput,
  ): Promise<UserDto> {
    return this.users.update(actor, id, body);
  }

  @Post(':id/reset-password')
  @HttpCode(204)
  async resetPassword(
    @CurrentUser() actor: SessionUser,
    @Param('id', idPipe) id: string,
    @Body(new ZodPipe(ResetPasswordInput)) body: ResetPasswordInput,
  ): Promise<void> {
    await this.users.resetPassword(actor, id, body.temporaryPassword);
  }
}
