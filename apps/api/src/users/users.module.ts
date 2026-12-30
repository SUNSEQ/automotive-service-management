import { Module } from '@nestjs/common';
import { LocationsModule } from '../locations/locations.module';
import { AdvisorsController } from './advisors.controller';
import { TechniciansController } from './technicians.controller';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [LocationsModule],
  controllers: [UsersController, TechniciansController, AdvisorsController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
