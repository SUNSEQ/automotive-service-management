import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { LocationInput } from '@asm/shared';
import type { Location, SessionUser } from '@asm/shared';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { notFound } from '../common/app-errors';
import { ZodPipe } from '../common/zod-pipe';
import { LocationsService } from './locations.service';

const uuid = z.string().uuid();

/** Malformed ids are reported as missing rather than as validation errors. */
const idPipe: PipeTransform<unknown, string> = {
  transform(value) {
    const result = uuid.safeParse(value);
    if (!result.success) throw notFound();
    return result.data;
  },
};

@Controller('locations')
export class LocationsController {
  constructor(private readonly locations: LocationsService) {}

  @Get()
  list(@CurrentUser() user: SessionUser): Promise<Location[]> {
    return this.locations.list(user);
  }

  @Get(':id')
  get(@CurrentUser() user: SessionUser, @Param('id', idPipe) id: string): Promise<Location> {
    return this.locations.get(user, id);
  }

  @Roles('ADMIN')
  @Post()
  create(
    @CurrentUser() user: SessionUser,
    @Body(new ZodPipe(LocationInput)) body: LocationInput,
  ): Promise<Location> {
    return this.locations.create(user, body);
  }

  @Roles('ADMIN')
  @Put(':id')
  update(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Body(new ZodPipe(LocationInput)) body: LocationInput,
  ): Promise<Location> {
    return this.locations.update(user, id, body);
  }
}
