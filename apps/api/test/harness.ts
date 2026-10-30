import { execFileSync } from 'node:child_process';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { ThrowController } from './throw.controller';

export type TestApp = {
  app: INestApplication;
  prisma: PrismaService;
  http: () => ReturnType<typeof request.agent>;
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
    app = await createApp([ThrowController]);
    await app.init();
  } catch (err) {
    await container.stop();
    throw err;
  }
  const prisma = app.get(PrismaService);

  return {
    app,
    prisma,
    http: () => request.agent(app.getHttpServer()).set('X-Requested-With', 'asm'),
    async reset() {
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
