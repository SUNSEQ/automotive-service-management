import { Controller, Get } from '@nestjs/common';
import type { SessionUser } from '@asm/shared';
import { CurrentUser } from '../src/auth/current-user.decorator';

/** Registered by the test harness only. */
@Controller('__test')
export class TestController {
  @Get('guarded')
  guarded(@CurrentUser() user: SessionUser): { id: string } {
    return { id: user.id };
  }
}
