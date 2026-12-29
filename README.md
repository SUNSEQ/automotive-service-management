# Automotive Service Management

pnpm monorepo: `apps/api` (NestJS, Prisma, PostgreSQL), `apps/web` (React, Vite),
`packages/shared` (Zod schemas shared by both).

Requirements: Node >= 22.12 (see `.nvmrc`), pnpm 12, Docker (integration and E2E tests need it running).

## Run the whole stack in containers

```sh
docker compose --profile app up --build
```

Open http://localhost:8080. The API container applies migrations and seeds on start.

Seeded admin (dev/E2E only, set in `docker-compose.yml`):
`admin@example.com` / `ChangeMe-Admin-1`. You are forced to change the password on first login.
Change the `SEED_*` variables for anything other than local use.

Stop and wipe data: `docker compose --profile app down -v`.

## Develop locally

```sh
pnpm install
docker compose up -d postgres        # database only
cp apps/api/.env.example apps/api/.env   # then adjust values
pnpm --filter api exec prisma migrate deploy
pnpm --filter api exec prisma db seed
pnpm --filter api dev
pnpm --filter web dev
```

## Seed

The seed creates the first location and admin user from `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`,
`SEED_LOCATION_NAME`, `SEED_LOCATION_CODE`. It is idempotent and runs automatically in the API container.

## Tests

```sh
pnpm lint
pnpm typecheck
pnpm test        # unit tests
pnpm test:int    # integration tests (Testcontainers, Docker required)
docker compose --profile app down -v && docker compose --profile app up -d --build --wait
pnpm --filter web exec playwright install chromium   # once
pnpm --filter web test:e2e                           # end-to-end against http://localhost:8080
```

Always start the E2E from a fresh stack (`down -v` first): the test changes the seeded admin's
password and creates location `NO`, so it cannot be re-run against the same database.

CI (`.github/workflows/ci.yml`) runs all of the above on pull requests and pushes to `main`.
