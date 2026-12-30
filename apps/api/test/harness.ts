import { execFileSync } from 'node:child_process';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import request from 'supertest';
import type { Role } from '@asm/shared';
import { AuthService } from '../src/auth/auth.service';
import { hashPassword } from '../src/auth/password';
import { PrismaService } from '../src/prisma/prisma.service';
import { ClassRolesTestController, TestController } from './test.controller';
import { ThrowController } from './throw.controller';

export type CreateUserOpts = {
  role: Role;
  locationIds?: string[];
  email?: string;
  password?: string;
  mustChangePassword?: boolean;
  active?: boolean;
};
export type CreatedUser = { id: string; email: string; password: string };
type Agent = ReturnType<typeof request.agent>;

export type TestApp = {
  app: INestApplication;
  prisma: PrismaService;
  http: () => Agent;
  createUser: (opts: CreateUserOpts) => Promise<CreatedUser>;
  loginAs: (user: CreatedUser) => Promise<Agent>;
  reset: () => Promise<void>;
  stop: () => Promise<void>;
};

export async function startTestApp(): Promise<TestApp> {
  const container = await new PostgreSqlContainer('postgres:16-alpine').start();
  const url = container.getConnectionUri();
  process.env.DATABASE_URL = url;

  let app: INestApplication;
  try {
    const apiRoot = path.resolve(__dirname, '..');
    const prismaBin = path.join(apiRoot, 'node_modules', 'prisma', 'build', 'index.js');
    execFileSync(process.execPath, [prismaBin, 'migrate', 'deploy'], {
      cwd: apiRoot,
      env: { ...process.env, DATABASE_URL: url },
      stdio: 'pipe',
    });

    // Import after DATABASE_URL is set so PrismaClient picks it up.
    const { createApp } = await import('../src/app.module');
    app = await createApp([ThrowController, TestController, ClassRolesTestController]);
    await app.init();
  } catch (err) {
    await container.stop();
    throw err;
  }
  const prisma = app.get(PrismaService);
  const http = (): Agent => request.agent(app.getHttpServer()).set('X-Requested-With', 'asm');
  let seq = 0;

  return {
    app,
    prisma,
    http,
    async createUser(opts) {
      seq += 1;
      const email = (opts.email ?? `user${seq}-${Date.now()}@example.com`).toLowerCase();
      const password = opts.password ?? 'test password 123';
      const user = await prisma.user.create({
        data: {
          name: `Test ${opts.role} ${seq}`,
          email,
          passwordHash: await hashPassword(password),
          role: opts.role,
          mustChangePassword: opts.mustChangePassword ?? false,
          active: opts.active ?? true,
          locations: { create: (opts.locationIds ?? []).map((locationId) => ({ locationId })) },
        },
      });
      return { id: user.id, email, password };
    },
    async loginAs(user) {
      const agent = http();
      const res = await agent
        .post('/api/auth/login')
        .send({ email: user.email, password: user.password });
      if (res.status !== 200) {
        throw new Error(`loginAs failed: ${res.status} ${JSON.stringify(res.body)}`);
      }
      return agent;
    },
    async reset() {
      app.get(AuthService).limiter.clear();
      const tables = await prisma.$queryRaw<{ tablename: string }[]>`
        SELECT tablename FROM pg_tables
        WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
      if (tables.length === 0) return;
      const list = tables.map((t) => `"public"."${t.tablename}"`).join(', ');
      await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
    },
    async stop() {
      await app.close();
      await container.stop();
    },
  };
}
