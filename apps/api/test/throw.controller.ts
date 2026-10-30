import { Controller, Get } from '@nestjs/common';
import { Public } from '../src/auth/current-user.decorator';

/** Registered by the test harness only. */
@Public()
@Controller('__test')
export class ThrowController {
  @Get('throw')
  boom(): never {
    throw new Error('boom secret detail');
  }
}
