import { Controller, Get, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { SessionUser } from '@asm/shared';
import { Roles } from '../src/auth/roles.decorator';
import { CurrentUser, Public } from '../src/auth/current-user.decorator';

/** Registered by the test harness only. */
@Controller('__test')
export class TestController {
  @Get('guarded')
  guarded(@CurrentUser() user: SessionUser): { id: string } {
    return { id: user.id };
  }

  @Public()
  @Get('ip')
  ip(@Req() req: Request): { ip: string } {
    return { ip: req.ip ?? '' };
  }

  @Get('admin-only')
  @Roles('ADMIN')
  adminOnly(): { ok: true } {
    return { ok: true };
  }
}
