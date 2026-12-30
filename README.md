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

Set `APP_TIME_ZONE` in `.env` to the shop's IANA time zone (for example `America/Chicago`; default
`UTC`). Dates printed on invoices and estimates (issued, printed) use it, so an invoice issued in
the evening is not dated the next day. The API refuses to start if the name is not a valid zone.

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

## Work orders

Advisors, managers and admins open a work order from a vehicle row on the customer page ("New work
order"), then work it through the status flow:

1. **Estimate**: add jobs, each with labor lines (hours x rate) and part lines (quantity x price).
   Totals and tax are calculated by the server; the page only shows them. "Print estimate" renders
   the order as a PDF.
2. **Approved** (customer agreed to the estimate), **In progress** (work started), **Completed**.
   An order can be cancelled until it is completed. Completed and cancelled orders are read-only.
3. **Invoiced**: on a completed order an advisor presses "Issue invoice". The invoice freezes the
   order's totals, customer, vehicle and location details at that moment (later edits to them never
   change it) and gets a number like `NO-INV-1001`. "Print invoice" renders it as a PDF.

**Re-approval.** Approving records the approved total. If lines are added or changed afterwards so
the total goes above it, a yellow "Re-approval needed" banner appears and the order cannot be
completed. Call the customer, then press "Customer approved changes" to record the new total.

**Payments.** Advisors and above record payments on an invoice: method (cash, card, check, other),
amount, the date received and an optional reference. The form defaults to the remaining balance and
to today's date in the browser's time zone. A payment larger than the balance is refused
(overpayment), and so is a received-on date more than a day ahead. The invoice shows Unpaid, Partly
paid or Paid, derived from the payments. A $0.00 invoice counts as Paid.

**Voiding and deleting.** Managers and admins can delete a payment and void an invoice. Both need a
reason, which is kept in the audit log with who did it and when; a deleted payment's audit entry
also keeps the full payment (amount, method, reference, dates, who recorded it). A void is allowed
only once the invoice has no payments, so delete payments first. Voiding
returns the order to Completed, and the voided invoice stays in the order's history. Issuing again
creates a new invoice with the next number.

**Reopening.** An advisor or above can reopen a completed order ("Reopen") to correct it. It goes
back to In progress and keeps the approved total. An invoiced order cannot be reopened until the
invoice is voided.

**Invoices page.** The "Invoices" item in the navigation lists invoices for the current location,
newest first. It defaults to outstanding invoices (unpaid and partly paid); filter by Unpaid, Partly
paid, Paid, Void or All.

**Technicians never see invoices.** Invoices and payments are hidden from technicians in the
interface and refused by the API.

**Technician visibility.** A technician sees only orders that have at least one job assigned to
them, at their own locations. Any other order is "not found" for them, and an order disappears from
their list when its job is reassigned. Technicians never see part costs.

**Chromium for estimate PDFs.** The API renders estimates with Chromium (`playwright-core`). The
Docker image installs it. On a fresh machine, install it once before running the integration tests
(`pnpm test:int`) and the E2E suite:

```sh
pnpm --filter web exec playwright install chromium
```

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

Always start the full E2E from a fresh stack (`down -v` first): `foundation.spec.ts` creates location
`NO`, so it cannot be re-run against the same database. Both specs sign in through
`e2e/admin-login.ts`, which completes the seeded admin's forced password change to
`E2E_ADMIN_PASSWORD` (default `E2E-Admin-Pass-1`) or, if that already happened, logs in with it.
`service-workflow.spec.ts` can be re-run on its own against the same stack.

CI (`.github/workflows/ci.yml`) runs all of the above on pull requests and pushes to `main`.
