# Automotive Service Management

pnpm monorepo: `apps/api` (NestJS, Prisma, PostgreSQL), `apps/web` (React, Vite),
`packages/shared` (Zod schemas shared by both).

Requirements: Node >= 22.12 (see `.nvmrc`), pnpm 12, Docker (integration and E2E tests need it running).

## Run the whole stack in containers (dev / E2E)

The compose file contains no secrets: `POSTGRES_PASSWORD`, `SEED_ADMIN_EMAIL` and
`SEED_ADMIN_PASSWORD` are required and compose refuses to start the `app` profile without them.
For local use, E2E and CI, pass the committed dev-only values in `.env.dev`:

```sh
docker compose --env-file .env.dev --profile app up --build
```

Open http://localhost:8080. The API container applies migrations and seeds on start.

Seeded admin (dev/E2E only, from `.env.dev`): `admin@example.com` / `ChangeMe-Admin-1`.
You are forced to change the password on first login.

Stop and wipe data: `docker compose --env-file .env.dev --profile app down -v`.
(Every `docker compose` command for this stack needs `--env-file .env.dev`, or a real `.env`,
because the variables are required.)

## Deploying

1. `cp .env.example .env` and set real values: `POSTGRES_PASSWORD` (letters and digits only, it is
   embedded in `DATABASE_URL`), `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`. Do not use `.env.dev`.
   `.env` is git-ignored and is read automatically by `docker compose`.
2. `docker compose --profile app up -d --build --wait`
3. Log in as the seeded admin immediately: the seed password is forced to be changed on first
   login, and anyone who knows it can take over the admin account until then.

HTTPS is required in front of the web container. In production the session cookie is `Secure`, so
over plain HTTP on any host other than `localhost` the browser drops it: login returns 200 and then
the app bounces you back to the login page. Terminate TLS in a reverse proxy in front of nginx
(port 8080).

When an outer TLS proxy sits in front of the web container:

- In `apps/web/nginx.conf` change `proxy_set_header X-Forwarded-For $remote_addr;` to
  `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` (otherwise every user appears to
  come from the proxy IP and shares one login rate-limit bucket).
- Set `TRUST_PROXY_HOPS` in `.env` to the number of proxies in front of the API (nginx plus each
  outer proxy; default `1` is nginx alone).

Postgres is published on `127.0.0.1:5432` only.

## Develop locally

```sh
pnpm install
docker compose --env-file .env.dev up -d postgres   # database only (127.0.0.1:5432, dev password)
cp apps/api/.env.example apps/api/.env   # then adjust values
pnpm --filter api exec prisma migrate deploy
pnpm --filter api exec prisma db seed
pnpm --filter api dev
pnpm --filter web dev
```

## Seed

The seed creates the first location and admin user from `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`,
`SEED_LOCATION_NAME`, `SEED_LOCATION_CODE` (2-4 uppercase letters). It is idempotent and runs automatically in the API container.

## Tests

```sh
pnpm lint
pnpm typecheck
pnpm test        # unit tests
pnpm test:int    # integration tests (Testcontainers, Docker required)
docker compose --env-file .env.dev --profile app down -v
docker compose --env-file .env.dev --profile app up -d --build --wait
pnpm --filter web exec playwright install chromium   # once
pnpm --filter web test:e2e                           # end-to-end against http://localhost:8080
```

Always start the E2E from a fresh stack (`down -v` first): the test changes the seeded admin's
password and creates location `NO`, so it cannot be re-run against the same database.

CI (`.github/workflows/ci.yml`) runs all of the above on pull requests and pushes to `main`.
