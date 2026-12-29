import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import type { INestApplication, Type } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { csrfMiddleware } from './common/csrf.middleware';
import { ErrorFilter } from './common/error.filter';
import { CustomersModule } from './customers/customers.module';
import { HealthController } from './health/health.controller';
import { LocationsModule } from './locations/locations.module';
import { UsersModule } from './users/users.module';
import { PrismaModule } from './prisma/prisma.module';
import { VehiclesModule } from './vehicles/vehicles.module';

@Module({
  imports: [
    PrismaModule,
    AuditModule,
    AuthModule,
    LocationsModule,
    UsersModule,
    CustomersModule,
    VehiclesModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}

/** `extraControllers` exists for the test harness only (e.g. a throwing route). */
export async function createApp(extraControllers: Type<unknown>[] = []): Promise<INestApplication> {
  @Module({ imports: [AppModule], controllers: extraControllers })
  class RootModule {}

  const app = await NestFactory.create(RootModule, { logger: ['error', 'warn'] });
  if (process.env.NODE_ENV === 'production') {
    // Runs behind nginx: trust exactly one proxy hop so req.ip is the real client
    // (login rate limiting is per IP).
    app.getHttpAdapter().getInstance().set('trust proxy', 1);
  }
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.use(csrfMiddleware);
  app.useGlobalFilters(new ErrorFilter());
  return app;
}
