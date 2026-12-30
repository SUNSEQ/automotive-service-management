import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import type { INestApplication, Type } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { csrfMiddleware } from './common/csrf.middleware';
import { ErrorFilter } from './common/error.filter';
import { appTimeZone } from './common/time-zone';
import { CustomersModule } from './customers/customers.module';
import { HealthController } from './health/health.controller';
import { LocationsModule } from './locations/locations.module';
import { UsersModule } from './users/users.module';
import { PrismaModule } from './prisma/prisma.module';
import { VehiclesModule } from './vehicles/vehicles.module';
import { WorkOrdersModule } from './work-orders/work-orders.module';

@Module({
  imports: [
    PrismaModule,
    AuditModule,
    AuthModule,
    LocationsModule,
    UsersModule,
    CustomersModule,
    VehiclesModule,
    WorkOrdersModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}

function trustProxyHops(): number {
  const raw = process.env.TRUST_PROXY_HOPS?.trim();
  if (!raw) return 1;
  const hops = Number(raw);
  if (!Number.isInteger(hops) || hops < 0) {
    throw new Error(`TRUST_PROXY_HOPS must be a non-negative integer, got "${raw}"`);
  }
  return hops;
}

/** `extraControllers` exists for the test harness only (e.g. a throwing route). */
export async function createApp(extraControllers: Type<unknown>[] = []): Promise<INestApplication> {
  appTimeZone(); // Validate APP_TIME_ZONE at startup: a bad value fails fast, not at print time.

  @Module({ imports: [AppModule], controllers: extraControllers })
  class RootModule {}

  const app = await NestFactory.create(RootModule, { logger: ['error', 'warn'] });
  if (process.env.NODE_ENV === 'production') {
    // Runs behind nginx (and optionally an outer TLS proxy): trust exactly TRUST_PROXY_HOPS
    // proxy hops (default 1) so req.ip is the real client (login rate limiting is per IP).
    app.getHttpAdapter().getInstance().set('trust proxy', trustProxyHops());
  }
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.use(csrfMiddleware);
  app.useGlobalFilters(new ErrorFilter());
  return app;
}
