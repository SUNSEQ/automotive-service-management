import { Controller, Get } from '@nestjs/common';

/** Registered by the test harness only. */
@Controller('__test')
export class ThrowController {
  @Get('throw')
  boom(): never {
    throw new Error('boom secret detail');
  }
}
