import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import { VehicleInput } from '@asm/shared';
import type { SessionUser, Vehicle } from '@asm/shared';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { ParseUuidPipe } from '../common/uuid-param.pipe';
import { ZodPipe } from '../common/zod-pipe';
import { VehiclesService } from './vehicles.service';

const idPipe = new ParseUuidPipe();

@Roles('ADMIN', 'MANAGER', 'ADVISOR')
@Controller('vehicles')
export class VehiclesController {
  constructor(private readonly vehicles: VehiclesService) {}

  @Get(':id')
  get(@Param('id', idPipe) id: string): Promise<Vehicle> {
    return this.vehicles.get(id);
  }

  @Post()
  create(
    @CurrentUser() user: SessionUser,
    @Body(new ZodPipe(VehicleInput)) body: VehicleInput,
  ): Promise<Vehicle> {
    return this.vehicles.create(user, body);
  }

  @Put(':id')
  update(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Body(new ZodPipe(VehicleInput)) body: VehicleInput,
  ): Promise<Vehicle> {
    return this.vehicles.update(user, id, body);
  }
}
