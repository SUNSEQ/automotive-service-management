import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import type { SessionUser, TechnicianOption } from '@asm/shared';
import { assertInScope, scopeFor } from '../auth/location-scope';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { notFound } from '../common/app-errors';
import { ZodPipe } from '../common/zod-pipe';
import { LocationsService } from '../locations/locations.service';
import { UsersService } from './users.service';

const TechniciansQuery = z.object({ locationId: z.string().uuid() });
type TechniciansQuery = z.infer<typeof TechniciansQuery>;

@Roles('ADMIN', 'MANAGER', 'ADVISOR')
@Controller('technicians')
export class TechniciansController {
  constructor(
    private readonly users: UsersService,
    private readonly locations: LocationsService,
  ) {}

  @Get()
  async list(
    @CurrentUser() user: SessionUser,
    @Query(new ZodPipe(TechniciansQuery)) query: TechniciansQuery,
  ): Promise<TechnicianOption[]> {
    assertInScope(scopeFor(user), query.locationId);
    if (!(await this.locations.exists([query.locationId]))) throw notFound();
    return this.users.listTechnicians(query.locationId);
  }
}
