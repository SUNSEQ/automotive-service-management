import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module';
import { LocationsModule } from '../locations/locations.module';
import { PdfModule } from '../pdf/pdf.module';
import { UsersModule } from '../users/users.module';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { InvoicesController, InvoicesListController } from './invoices/invoices.controller';
import { InvoicesService } from './invoices/invoices.service';
import { LinesController } from './lines.controller';
import { LinesService } from './lines.service';
import { WorkOrdersController } from './work-orders.controller';
import { WorkOrdersService } from './work-orders.service';

@Module({
  imports: [LocationsModule, CustomersModule, VehiclesModule, UsersModule, PdfModule],
  controllers: [WorkOrdersController, LinesController, InvoicesController, InvoicesListController],
  providers: [WorkOrdersService, LinesService, InvoicesService],
  exports: [WorkOrdersService],
})
export class WorkOrdersModule {}
