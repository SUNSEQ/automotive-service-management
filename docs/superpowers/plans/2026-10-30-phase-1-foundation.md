# Phase 1 — Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A deployable app where staff log in, admins manage locations and users, and advisors manage customers and vehicles, with role and location enforcement and an audit trail.

**Architecture:** pnpm monorepo with `apps/api` (NestJS modular monolith, Prisma, PostgreSQL), `apps/web` (React + Vite SPA) and `packages/shared` (Zod schemas and types used by both). Server-side sessions in Postgres behind an HTTP-only cookie. Docker Compose runs `web` (nginx), `api`, `postgres`.

**Tech Stack:** Node 22 LTS, pnpm 9, TypeScript 5 (strict), NestJS 11 (Express), Prisma 6, PostgreSQL 16, Zod 3, argon2, pino (nestjs-pino), React 19, Vite 6, React Router 7, TanStack Query 5, Mantine 7, Vitest 3, Testcontainers, Playwright, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-10-30-automotive-service-management-design.md` (sections 1, 3, 4 "Foundation", 6, 7, 8)

## Global Constraints

- Open-source dependencies only.
- TypeScript `strict: true` in every package; no `any` in exported signatures.
- All request bodies and query strings are parsed with the Zod schemas from `@asm/shared`; the web app uses the same schemas for form validation.
- Error response body is always `{ code: string, message: string, fieldErrors?: Record<string, string[]> }`. Status mapping: validation `400 VALIDATION_FAILED`, unauthenticated `401 UNAUTHENTICATED`, wrong role `403 FORBIDDEN`, missing or out-of-scope `404 NOT_FOUND`, business rule `409 <SPECIFIC_CODE>`, unexpected `500 INTERNAL_ERROR` with `correlationId` and no stack trace.
- All API routes are under `/api`. Mutating requests (POST/PUT/PATCH/DELETE) must carry header `X-Requested-With: asm` or get `403 CSRF_HEADER_MISSING`.
- Session cookie `asm_sid`: HTTP-only, `SameSite=Lax`, `Secure` when `NODE_ENV=production`; idle expiry 12 hours (`lastSeenAt` + 12h).
- Passwords: argon2id, minimum length 12.
- Login rate limit: 5 failed attempts per email per 15 minutes, 20 failed attempts per IP per 15 minutes → `429 RATE_LIMITED`.
- Roles: `ADMIN | MANAGER | ADVISOR | TECHNICIAN`. Admins see all locations; others see only locations in `UserLocation`.
- Every create/update/delete on User, Location, Customer, Vehicle writes an `AuditLog` row in the same transaction.
- IDs are UUIDs; all tables have `createdAt`, `updatedAt`.
- Integration and E2E tests need Docker running locally.

## Review Focus

1. **Email case** — `Advisor@Shop.com` and `advisor@shop.com` are the same user: emails are trimmed and lowercased on create and login; creating a duplicate differing only in case returns `409 EMAIL_TAKEN`. (Tests in Tasks 4 and 7.)
2. **VIN entry** — a VIN typed with lowercase or surrounding spaces is stored uppercased and trimmed; an empty VIN is stored as `null` so many vehicles may lack one; a VIN that duplicates another after normalization returns `409 VIN_TAKEN`; a VIN that is present must be 17 characters excluding I, O, Q. (Tests in Tasks 1 and 9.)
3. **Deactivated user mid-session** — when an admin deactivates a user, that user's existing sessions are deleted and their next request returns `401`. (Test in Task 7.)
4. **Locking out the last admin** — an admin cannot deactivate themself or change their own role, and the last active admin cannot be deactivated or demoted: `409 LAST_ADMIN`. (Test in Task 7.)
5. **Search input with SQL wildcards or blanks** — searching customers for `%`, `_` or `O'Brien` matches literally and never errors; a blank query returns the first page ordered by last name. (Test in Task 8.)

---

## File Structure

```
package.json, pnpm-workspace.yaml, tsconfig.base.json, eslint.config.js, .prettierrc, .gitignore, .nvmrc
docker-compose.yml                     postgres (dev) + api + web (prod profile)
.github/workflows/ci.yml
packages/shared/src/
  index.ts                             re-exports
  roles.ts                             Role enum
  errors.ts                            ErrorCode union, ApiError type
  pagination.ts                        PageQuery, Page<T>
  auth.ts                              LoginInput, ChangePasswordInput, SessionUser
  locations.ts                         LocationInput, Location
  users.ts                             UserCreateInput, UserUpdateInput, User
  customers.ts                         CustomerInput, Customer, CustomerSearchQuery
  vehicles.ts                          VehicleInput, Vehicle, normalizeVin
apps/api/
  prisma/schema.prisma, prisma/seed.ts
  src/main.ts, src/app.module.ts
  src/common/                          zod-pipe.ts, error-filter.ts, app-errors.ts, csrf.guard.ts, health.controller.ts
  src/prisma/prisma.service.ts
  src/audit/                           audit.module.ts, audit.service.ts
  src/auth/                            auth.module.ts, auth.controller.ts, auth.service.ts, password.ts,
                                       session.guard.ts, roles.guard.ts, roles.decorator.ts,
                                       current-user.decorator.ts, location-scope.ts, login-rate-limiter.ts
  src/locations/                       module, controller, service
  src/users/                           module, controller, service
  src/customers/                       module, controller, service
  src/vehicles/                        module, controller, service
  test/                                harness.ts (Testcontainers + app factory), *.int.test.ts
  Dockerfile
apps/web/
  src/main.tsx, src/App.tsx, src/routes.tsx
  src/api/client.ts                    fetch wrapper
  src/auth/                            AuthProvider.tsx, LoginPage.tsx, ChangePasswordPage.tsx, RequireAuth.tsx
  src/layout/                          AppShell.tsx, LocationSelector.tsx
  src/admin/                           LocationsPage.tsx, UsersPage.tsx, UserForm.tsx
  src/customers/                       CustomersPage.tsx, CustomerDetailPage.tsx, CustomerForm.tsx, VehicleForm.tsx
  e2e/                                 foundation.spec.ts, playwright.config.ts
  nginx.conf, Dockerfile
```

---

### Task 1: Monorepo and shared package

**Files:**
- Create: root config files listed above, `packages/shared/**`, `packages/shared/src/*.test.ts`

**Interfaces:**
- Produces (from `@asm/shared`):
  - `Role = z.enum(['ADMIN','MANAGER','ADVISOR','TECHNICIAN'])`, `type Role`
  - `type ErrorCode = 'VALIDATION_FAILED'|'UNAUTHENTICATED'|'FORBIDDEN'|'CSRF_HEADER_MISSING'|'NOT_FOUND'|'RATE_LIMITED'|'EMAIL_TAKEN'|'VIN_TAKEN'|'LOCATION_CODE_TAKEN'|'LAST_ADMIN'|'INVALID_CREDENTIALS'|'PASSWORD_CHANGE_REQUIRED'|'STALE_VERSION'|'INTERNAL_ERROR'`; `type ApiError = { code: ErrorCode; message: string; fieldErrors?: Record<string,string[]>; correlationId?: string }`
  - `PageQuery = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) })`; `type Page<T> = { items: T[]; total: number; page: number; pageSize: number }`
  - `email` schema: trimmed, lowercased, valid email. `password` schema: string min 12.
  - `LoginInput {email, password}`, `ChangePasswordInput {currentPassword, newPassword}`, `SessionUser {id, name, email, role, locationIds: string[], mustChangePassword: boolean}`
  - `LocationInput {name, code /^[A-Z]{2,4}$/, address, phone, taxRateBps int 0..10000, laborRateCents int ≥0, laborTaxable bool, active bool}`
  - `UserCreateInput {name, email, role, locationIds: uuid[], temporaryPassword}`, `UserUpdateInput` = partial of `{name, email, role, locationIds, active}`
  - `CustomerInput {firstName, lastName, companyName?, phone, email?, address?, notes?}`, `CustomerSearchQuery = PageQuery.extend({ q: z.string().trim().default('') })`
  - `normalizeVin(raw: string | null | undefined): string | null`; `VehicleInput {customerId, vin?, year int 1900..(currentYear+1), make, model, trim?, licensePlate?, color?, lastMileage? int ≥0}` where `vin` is transformed by `normalizeVin` then refined to `/^[A-HJ-NPR-Z0-9]{17}$/` when non-null.
  - Output types `Location`, `User`, `Customer`, `Vehicle` mirror the inputs plus `id`, `createdAt`, `updatedAt` (ISO strings); `User` never includes a password hash.

- [ ] **Step 1: Scaffold workspace** — root `package.json` (private, scripts `lint`, `typecheck`, `test`, `test:int`, `test:e2e` delegating via `pnpm -r`), `pnpm-workspace.yaml` (`apps/*`, `packages/*`), `tsconfig.base.json` (strict, ES2022, moduleResolution bundler), ESLint flat config with typescript-eslint, Prettier, `.nvmrc` = `22`, `.gitignore` (node_modules, dist, .env, coverage, playwright-report). `packages/shared` builds with `tsc` to `dist`, name `@asm/shared`.

- [ ] **Step 2: Write failing tests** in `packages/shared/src/vehicles.test.ts` and `users.test.ts`:

```ts
test('normalizeVin uppercases and trims', () => expect(normalizeVin('  1hgcm82633a004352 ')).toBe('1HGCM82633A004352'));
test('normalizeVin maps blank to null', () => { expect(normalizeVin('')).toBeNull(); expect(normalizeVin('   ')).toBeNull(); expect(normalizeVin(undefined)).toBeNull(); });
test('VehicleInput rejects VIN with I/O/Q or wrong length', () => {
  expect(VehicleInput.safeParse({ ...validVehicle, vin: '1HGCM82633A00435' }).success).toBe(false);
  expect(VehicleInput.safeParse({ ...validVehicle, vin: '1HGCM82633A00435O' }).success).toBe(false);
});
test('VehicleInput accepts missing VIN', () => expect(VehicleInput.parse({ ...validVehicle, vin: '' }).vin).toBeNull());
test('UserCreateInput lowercases email', () => expect(UserCreateInput.parse({ ...validUser, email: ' Advisor@Shop.COM ' }).email).toBe('advisor@shop.com'));
test('password under 12 chars rejected', () => expect(UserCreateInput.safeParse({ ...validUser, temporaryPassword: 'short' }).success).toBe(false));
```

- [ ] **Step 3: Run** `pnpm --filter @asm/shared test` — Expected: FAIL (modules not found).
- [ ] **Step 4: Implement** the schemas listed under Interfaces.
- [ ] **Step 5: Run** `pnpm install && pnpm lint && pnpm typecheck && pnpm --filter @asm/shared test` — Expected: all PASS.
- [ ] **Step 6: Commit** `feat: scaffold monorepo and shared schemas`

---

### Task 2: API skeleton, database and test harness

**Files:**
- Create: `apps/api/package.json`, `nest-cli.json`, `tsconfig.json`, `vitest.config.ts`, `vitest.int.config.ts`, `src/main.ts`, `src/app.module.ts`, `src/prisma/prisma.service.ts`, `src/common/*`, `prisma/schema.prisma`, `test/harness.ts`, `test/health.int.test.ts`, `docker-compose.yml`, `.env.example`

**Interfaces:**
- Produces:
  - `class AppError extends Error { constructor(status: number, code: ErrorCode, message: string, fieldErrors?: Record<string,string[]>) }` in `src/common/app-errors.ts`; helpers `notFound()`, `conflict(code, message)`.
  - `ZodPipe(schema)` in `src/common/zod-pipe.ts` — throws `AppError(400,'VALIDATION_FAILED', …, fieldErrors)` from `error.flatten().fieldErrors`.
  - Global `ErrorFilter` producing the Global Constraints error body; logs 500s with a `correlationId` (uuid) via pino.
  - Global `CsrfGuard` per Global Constraints.
  - `PrismaService extends PrismaClient`.
  - `createApp(): Promise<INestApplication>` in `src/app.module.ts` applying global prefix `/api`, cookie-parser, filter, guards — used by `main.ts` and the harness.
  - Test harness `test/harness.ts`: `startTestApp(): Promise<{ app: INestApplication; prisma: PrismaService; http: () => supertest.Agent; reset(): Promise<void>; stop(): Promise<void> }>` — starts a `PostgreSqlContainer('postgres:16-alpine')`, runs `prisma migrate deploy`, builds the app; `http()` returns a supertest agent that keeps cookies and sets `X-Requested-With: asm` on every request; `reset()` truncates all tables except `_prisma_migrations`.

- [ ] **Step 1: Write failing test** `test/health.int.test.ts`:

```ts
test('GET /api/health returns ok with database up', async () => {
  const res = await t.http().get('/api/health');
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ status: 'ok', db: 'up' });
});
test('POST without X-Requested-With is rejected', async () => {
  const res = await request(t.app.getHttpServer()).post('/api/health');
  expect(res.status).toBe(403);
  expect(res.body.code).toBe('CSRF_HEADER_MISSING');
});
test('unknown route returns NOT_FOUND body', async () => {
  const res = await t.http().get('/api/nope');
  expect(res.status).toBe(404);
  expect(res.body.code).toBe('NOT_FOUND');
});
```

- [ ] **Step 2: Run** `pnpm --filter api test:int` — Expected: FAIL.
- [ ] **Step 3: Implement** the Nest app, `HealthController` (`GET /api/health` runs `SELECT 1`), common pieces above, empty Prisma schema with `datasource db { provider = "postgresql" }`, and `docker-compose.yml` with a `postgres:16-alpine` service on 5432 (volume `pgdata`) for local dev.
- [ ] **Step 4: Run** `pnpm --filter api test:int` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): nest skeleton, error handling, csrf guard, test harness`

---

### Task 3: Foundation data model and seed

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/*` (generated), `apps/api/prisma/seed.ts`, `test/schema.int.test.ts`

**Interfaces:**
- Produces Prisma models exactly per spec §4 Foundation, plus these decisions:
  - `User.email` unique (stored lowercased), `User.mustChangePassword Boolean @default(true)`, `User.active Boolean @default(true)`.
  - `Location.code` unique; `taxRateBps Int`, `laborRateCents Int`, `laborTaxable Boolean @default(false)`.
  - `UserLocation` composite primary key `(userId, locationId)`, cascade on user delete.
  - `Session { id String @id (32 random bytes, base64url), userId, expiresAt, lastSeenAt }`, index on `userId`.
  - `Vehicle.vin String? @unique` (Postgres allows many NULLs).
  - `Customer` indexes on `lastName`, `phone`; `Vehicle` indexes on `licensePlate`, `customerId`.
  - `AuditLog { id, userId?, entityType String, entityId String, action ('CREATE'|'UPDATE'|'DELETE'), changes Json, createdAt }`, index `(entityType, entityId)`.
  - Seed: if no user exists, create admin from env `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` (mustChangePassword true) and location from `SEED_LOCATION_NAME` / `SEED_LOCATION_CODE`.

- [ ] **Step 1: Write failing test** `test/schema.int.test.ts`: inserting two vehicles with `vin: null` succeeds; inserting two with the same VIN throws Prisma `P2002`; seed run twice creates exactly one admin.
- [ ] **Step 2: Run** `pnpm --filter api test:int schema` — Expected: FAIL.
- [ ] **Step 3: Implement** schema, run `pnpm --filter api prisma migrate dev --name foundation`, write seed.
- [ ] **Step 4: Run** `pnpm --filter api test:int` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): foundation schema and seed`

---

### Task 4: Authentication and sessions

**Files:**
- Create: `src/auth/auth.module.ts`, `auth.controller.ts`, `auth.service.ts`, `password.ts`, `session.guard.ts`, `current-user.decorator.ts`, `login-rate-limiter.ts`, `src/auth/password.test.ts`, `src/auth/login-rate-limiter.test.ts`, `test/auth.int.test.ts`
- Modify: `test/harness.ts` (add `createUser`, `loginAs`)

**Interfaces:**
- Consumes: `LoginInput`, `ChangePasswordInput`, `SessionUser` (Task 1); `AppError`, harness (Task 2); `User`, `Session` models (Task 3).
- Produces:
  - `hashPassword(plain: string): Promise<string>`, `verifyPassword(hash: string, plain: string): Promise<boolean>` (argon2id).
  - `class LoginRateLimiter { constructor(now: () => number = Date.now); isBlocked(email: string, ip: string): boolean; recordFailure(email: string, ip: string): void; reset(email: string): void }` — in-memory sliding window, limits from Global Constraints.
  - Global `SessionGuard`: reads `asm_sid`, loads session + active user + locationIds, rejects expired (`lastSeenAt` older than 12h) with 401 and deletes it, otherwise bumps `lastSeenAt` and `expiresAt`, sets `req.user: SessionUser`. Routes marked `@Public()` skip it. If `mustChangePassword` is true, every route except `GET /api/auth/me`, `POST /api/auth/change-password`, `POST /api/auth/logout` returns `403 PASSWORD_CHANGE_REQUIRED`.
  - `@CurrentUser()` param decorator → `SessionUser`.
  - Routes: `POST /api/auth/login` (public) → `200 SessionUser` + cookie; bad credentials or inactive user → `401 INVALID_CREDENTIALS`. `POST /api/auth/logout` → `204`, deletes session, clears cookie. `GET /api/auth/me` → `SessionUser`. `POST /api/auth/change-password` → `204`; wrong current → `401 INVALID_CREDENTIALS`; sets `mustChangePassword=false`; deletes the user's other sessions.
  - Harness registers a test-only `TestController` (only when built by `startTestApp`) with `GET /api/__test/guarded` (any authenticated user) and `GET /api/__test/admin-only` (`@Roles('ADMIN')`, added in Task 5).
  - Harness: `createUser(opts: { role: Role; locationIds?: string[]; email?: string; password?: string; mustChangePassword?: boolean; active?: boolean }): Promise<{ id: string; email: string; password: string }>` (defaults: `mustChangePassword: false`, `active: true`); `loginAs(user): Promise<supertest.Agent>`.

- [ ] **Step 1: Write failing unit tests** — `verifyPassword(await hashPassword('correct horse battery'), 'correct horse battery')` is true and with a different string false; rate limiter blocks the 6th failure for one email within 15 min, unblocks after 15 min using an injected clock, blocks an IP after 20 failures across different emails, and `reset(email)` clears the email counter.
- [ ] **Step 2: Write failing integration tests** `test/auth.int.test.ts`:
  - login returns `SessionUser` and sets an `asm_sid` cookie with `HttpOnly` and `SameSite=Lax`;
  - login with `'  ADMIN@Example.com '` succeeds for user created as `admin@example.com` (Review Focus 1);
  - wrong password and inactive user both return `401 INVALID_CREDENTIALS`;
  - 6th bad attempt returns `429 RATE_LIMITED`;
  - `GET /api/auth/me` without cookie returns `401 UNAUTHENTICATED`;
  - session with `lastSeenAt` set 12h+1m ago returns 401 and the row is gone;
  - user with `mustChangePassword` gets `GET /api/auth/me` → 200 but `GET /api/__test/guarded` → `403 PASSWORD_CHANGE_REQUIRED`, and 200 after change-password;
  - change-password with an 11-char new password returns `400 VALIDATION_FAILED`;
  - logout then `me` returns 401.
- [ ] **Step 3: Run** `pnpm --filter api test && pnpm --filter api test:int auth` — Expected: FAIL.
- [ ] **Step 4: Implement** the Interfaces above. Mark `HealthController` `@Public()`.
- [ ] **Step 5: Run** both commands — Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): login, sessions, password change, rate limiting`

---

### Task 5: Roles, location scope and audit

**Files:**
- Create: `src/auth/roles.decorator.ts`, `roles.guard.ts`, `location-scope.ts`, `src/audit/audit.module.ts`, `audit.service.ts`, `src/auth/location-scope.test.ts`, `test/access.int.test.ts`

**Interfaces:**
- Consumes: `SessionUser`, `@CurrentUser()` (Task 4).
- Produces:
  - `@Roles(...roles: Role[])` and global `RolesGuard` → `403 FORBIDDEN` when the user's role is not listed. Routes without `@Roles` allow any authenticated user.
  - `type LocationScope = { all: true } | { all: false; ids: string[] }`; `scopeFor(user: SessionUser): LocationScope` (ADMIN → all); `locationWhere(scope: LocationScope, field = 'locationId'): Prisma where fragment` (all → `{}`, else `{ [field]: { in: ids } }`); `assertInScope(scope, locationId): void` → throws `notFound()`.
  - `AuditService.record(tx: Prisma.TransactionClient, entry: { userId: string; entityType: string; entityId: string; action: 'CREATE'|'UPDATE'|'DELETE'; before?: object; after?: object }): Promise<void>` — stores `changes` as `{ before, after }` reduced to changed keys only for UPDATE, and strips any key named `passwordHash`.

- [ ] **Step 1: Write failing unit tests** — `scopeFor` for ADMIN returns `{all:true}`; for ADVISOR with `['a','b']` returns those ids; `locationWhere({all:false, ids:['a']})` equals `{ locationId: { in: ['a'] } }`; `assertInScope({all:false, ids:['a']}, 'b')` throws an AppError with status 404.
- [ ] **Step 2: Write failing integration tests** `test/access.int.test.ts` `GET /api/__test/admin-only` returns 403 for ADVISOR and 200 for ADMIN; `AuditService.record` for an UPDATE with `before {name:'A', phone:'1'}`, `after {name:'B', phone:'1'}` stores `changes = { before: {name:'A'}, after: {name:'B'} }`; a `passwordHash` key is never stored.
- [ ] **Step 3: Run** — Expected: FAIL.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** `pnpm --filter api test && pnpm --filter api test:int` — Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): role guard, location scope, audit service`

---

### Task 6: Locations module

**Files:**
- Create: `src/locations/locations.module.ts`, `locations.controller.ts`, `locations.service.ts`, `test/locations.int.test.ts`

**Interfaces:**
- Consumes: `LocationInput`, `Location` (Task 1); `@Roles`, `scopeFor`, `locationWhere`, `AuditService` (Task 5).
- Produces:
  - `GET /api/locations` → `Location[]` in caller's scope, ordered by name (any role).
  - `GET /api/locations/:id` → `Location` or 404 if out of scope.
  - `POST /api/locations` (ADMIN) → `201 Location`; duplicate code → `409 LOCATION_CODE_TAKEN`.
  - `PUT /api/locations/:id` (ADMIN) → `Location`.
  - No delete; deactivate via `active: false`.
  - `LocationsService.exists(ids: string[]): Promise<boolean>` for Task 7.

- [ ] **Step 1: Write failing tests** — advisor assigned to A sees only A in the list and gets 404 for B; admin sees both; advisor POST → 403; admin POST with `code: 'dt'` → 400 (lowercase rejected); duplicate code → 409 `LOCATION_CODE_TAKEN`; create and update each write one `AuditLog` row with `entityType 'Location'`.
- [ ] **Step 2: Run** `pnpm --filter api test:int locations` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): locations module`

---

### Task 7: Users module

**Files:**
- Create: `src/users/users.module.ts`, `users.controller.ts`, `users.service.ts`, `test/users.int.test.ts`

**Interfaces:**
- Consumes: `UserCreateInput`, `UserUpdateInput`, `User` (Task 1); `hashPassword` (Task 4); `LocationsService.exists` (Task 6); `AuditService` (Task 5).
- Produces (all ADMIN only):
  - `GET /api/users?page&pageSize&q` → `Page<User>` (q matches name or email, case-insensitive).
  - `GET /api/users/:id` → `User` (includes `locationIds`).
  - `POST /api/users` → `201 User` with `mustChangePassword: true`; duplicate email → `409 EMAIL_TAKEN`; unknown location id → `400 VALIDATION_FAILED` on `locationIds`.
  - `PATCH /api/users/:id` → `User`. Setting `active: false` deletes the user's sessions. Replaces `UserLocation` rows when `locationIds` given.
  - `POST /api/users/:id/reset-password` body `{ temporaryPassword }` → `204`, sets `mustChangePassword: true`, deletes sessions.
  - Last-admin rule: an admin cannot set their own `active: false` or change their own `role`, and no update may leave zero active admins → `409 LAST_ADMIN`.

- [ ] **Step 1: Write failing tests:**
  - create returns user without any password field; `mustChangePassword` is true;
  - creating `Advisor@Shop.com` when `advisor@shop.com` exists → `409 EMAIL_TAKEN` (Review Focus 1);
  - non-admin GET `/api/users` → 403;
  - deactivating a logged-in advisor makes that advisor's next `GET /api/auth/me` return 401 (Review Focus 3);
  - admin PATCHing self `{active:false}` or `{role:'MANAGER'}` → `409 LAST_ADMIN`, even when another active admin exists; with admins A and B, A deactivating or demoting B succeeds (Review Focus 4). The "zero active admins" check is a backstop in the service; cover it with a unit test of the pure check `wouldLeaveNoActiveAdmin(activeAdminIds: string[], targetId: string, change: UserUpdateInput): boolean`;
  - reset-password forces password change on next login;
  - each create/update writes an `AuditLog` row without `passwordHash`.
- [ ] **Step 2: Run** `pnpm --filter api test:int users` — Expected: FAIL.
- [ ] **Step 3: Implement.** Do the last-admin check and the update inside one transaction.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): user management`

---

### Task 8: Customers module

**Files:**
- Create: `src/customers/customers.module.ts`, `customers.controller.ts`, `customers.service.ts`, `test/customers.int.test.ts`

**Interfaces:**
- Consumes: `CustomerInput`, `Customer`, `CustomerSearchQuery` (Task 1); `AuditService` (Task 5).
- Produces (ADMIN, MANAGER, ADVISOR may write; TECHNICIAN read-only):
  - `GET /api/customers?q&page&pageSize` → `Page<Customer & { vehicleCount: number }>`. `q` matches, case-insensitive substring, any of: first name, last name, `"first last"`, company name, phone digits (non-digits stripped from both sides), email, a vehicle's license plate, a vehicle's VIN. Ordered by `lastName, firstName`. Use Prisma `contains` with `mode: 'insensitive'` (Prisma escapes `%` and `_`).
  - `GET /api/customers/:id` → `Customer & { vehicles: Vehicle[] }`.
  - `POST /api/customers` → `201 Customer`; `PUT /api/customers/:id` → `Customer`.
  - No delete in Phase 1.

- [ ] **Step 1: Write failing tests:**
  - search `smi` finds `Jane Smith`; `jane smith` finds her; `555-0101` finds phone `(555) 0101`; plate `ABC123` and a VIN fragment find the owner;
  - search `%`, `_`, and `O'Brien` return 200 and match only literal occurrences (Review Focus 5);
  - blank `q` returns first page ordered by last name, `total` correct;
  - technician POST → 403; technician GET → 200;
  - create/update write `AuditLog` rows.
- [ ] **Step 2: Run** `pnpm --filter api test:int customers` — Expected: FAIL.
- [ ] **Step 3: Implement.** Store phone as entered and add a generated column or `phoneDigits` field (add `Customer.phoneDigits String` + index via migration `customer_phone_digits`) for digit search.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): customers with search`

---

### Task 9: Vehicles module

**Files:**
- Create: `src/vehicles/vehicles.module.ts`, `vehicles.controller.ts`, `vehicles.service.ts`, `test/vehicles.int.test.ts`

**Interfaces:**
- Consumes: `VehicleInput`, `Vehicle`, `normalizeVin` (Task 1); `AuditService` (Task 5).
- Produces (same role rules as customers):
  - `POST /api/vehicles` → `201 Vehicle`; unknown `customerId` → `400 VALIDATION_FAILED`; duplicate VIN → `409 VIN_TAKEN`.
  - `PUT /api/vehicles/:id` → `Vehicle` (may move to another customer).
  - `GET /api/vehicles/:id` → `Vehicle`.
  - `licensePlate` stored uppercased with spaces removed.

- [ ] **Step 1: Write failing tests:** VIN `' 1hgcm82633a004352 '` stored as `1HGCM82633A004352`; second vehicle with `'1HGCM82633A004352'` → `409 VIN_TAKEN`; two vehicles with `vin: ''` both succeed and store null (Review Focus 2); plate `'abc 123'` stored `ABC123`; technician POST → 403; create/update audited.
- [ ] **Step 2: Run** `pnpm --filter api test:int vehicles` — Expected: FAIL.
- [ ] **Step 3: Implement.** Map Prisma `P2002` on `vin` to `VIN_TAKEN`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): vehicles`

---

### Task 10: Web app shell and authentication

**Files:**
- Create: `apps/web/package.json`, `vite.config.ts` (dev proxy `/api` → `http://localhost:3000`), `index.html`, `src/main.tsx`, `src/App.tsx`, `src/routes.tsx`, `src/api/client.ts`, `src/auth/*`, `src/layout/*`, `src/api/client.test.ts`

**Interfaces:**
- Consumes: shared schemas and `ApiError`; auth routes (Task 4); `GET /api/locations` (Task 6).
- Produces:
  - `api<T>(method: 'GET'|'POST'|'PUT'|'PATCH'|'DELETE', path: string, body?: unknown): Promise<T>` — sends `credentials: 'include'`, `X-Requested-With: asm`, JSON; on non-2xx throws `ApiRequestError { status: number; error: ApiError }`; on 401 from any path except `/auth/login` dispatches a `asm:unauthenticated` window event.
  - `useAuth(): { user: SessionUser | null; login(input: LoginInput): Promise<void>; logout(): Promise<void>; refresh(): Promise<void> }`.
  - `<RequireAuth roles?: Role[]>` — no user → `/login`; `mustChangePassword` → `/change-password`; wrong role → "You don't have access to this page".
  - `useCurrentLocation(): { locationId: string; setLocationId(id: string): void }` — persisted in `localStorage` key `asm.locationId` (wrapped in try/catch), defaults to first accessible location.
  - Routes: `/login`, `/change-password`, `/customers`, `/customers/:id`, `/admin/locations`, `/admin/users`; `/` redirects to `/customers`. Nav shows Admin links only to ADMIN.
  - Use `zodResolver` with Mantine `useForm` so forms use the shared schemas; map `fieldErrors` from 400 responses onto form fields.

- [ ] **Step 1: Write failing test** `src/api/client.test.ts` (Vitest + mocked `fetch`): sends the CSRF header and `credentials: 'include'`; throws `ApiRequestError` carrying `error.code` on 409; dispatches `asm:unauthenticated` on 401.
- [ ] **Step 2: Run** `pnpm --filter web test` — Expected: FAIL.
- [ ] **Step 3: Implement** the Interfaces above.
- [ ] **Step 4: Run** `pnpm --filter web test && pnpm --filter web typecheck` — Expected: PASS. Manually: `docker compose up -d postgres`, `pnpm --filter api dev`, `pnpm --filter web dev`, log in as seeded admin, get forced to change password, land on `/customers`.
- [ ] **Step 5: Commit** `feat(web): app shell, login, password change`

---

### Task 11: Web admin screens — locations and users

**Files:**
- Create: `src/admin/LocationsPage.tsx`, `UsersPage.tsx`, `UserForm.tsx`, `src/admin/UserForm.test.tsx`

**Interfaces:**
- Consumes: `api`, `useAuth` (Task 10); location and user routes (Tasks 6, 7).
- Produces:
  - Locations page: table (name, code, tax rate shown as %, labor rate as currency, active) with create/edit modal. Tax rate is entered as a percentage with up to 2 decimals and converted to basis points; labor rate entered in currency and converted to cents.
  - Users page: searchable paginated table (name, email, role, locations, active), create modal (temporary password field), edit modal, "Reset password" action.
  - `409 LAST_ADMIN` / `EMAIL_TAKEN` / `LOCATION_CODE_TAKEN` show as form-level messages using the server's `message`.

- [ ] **Step 1: Write failing test** `UserForm.test.tsx` (Testing Library): submitting with an 11-char temporary password shows a field error and does not call `onSubmit`; selecting role ADMIN hides the location multiselect and submits `locationIds: []`.
- [ ] **Step 2: Run** `pnpm --filter web test` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): location and user admin`

---

### Task 12: Web customers and vehicles screens

**Files:**
- Create: `src/customers/CustomersPage.tsx`, `CustomerDetailPage.tsx`, `CustomerForm.tsx`, `VehicleForm.tsx`, `src/customers/VehicleForm.test.tsx`

**Interfaces:**
- Consumes: `api` (Task 10); customer and vehicle routes (Tasks 8, 9).
- Produces:
  - Customers page: search box (debounced 300 ms) driving `GET /api/customers?q=`, paginated table (name, company, phone, email, vehicles), "New customer" button. Placeholder copy: `Search by name, phone, email, plate or VIN`.
  - Customer detail: contact info with edit, vehicles table (year make model, plate, VIN, mileage) with add/edit vehicle modals.
  - Write actions hidden for TECHNICIAN.
  - `409 VIN_TAKEN` shown as a field error on VIN.

- [ ] **Step 1: Write failing test** `VehicleForm.test.tsx`: a VIN of 16 characters shows a field error; a blank VIN submits with `vin: null`; a lowercase VIN is submitted uppercased.
- [ ] **Step 2: Run** `pnpm --filter web test` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): customers and vehicles`

---

### Task 13: Containers, end-to-end tests and CI

**Files:**
- Create: `apps/api/Dockerfile`, `apps/web/Dockerfile`, `apps/web/nginx.conf`, `apps/web/e2e/playwright.config.ts`, `apps/web/e2e/foundation.spec.ts`, `.github/workflows/ci.yml`
- Modify: `docker-compose.yml` (add `api` and `web` services under profile `app`), `README.md` (create: run, seed, test commands)

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `api` image: multi-stage Node 22 alpine; on start runs `prisma migrate deploy`, then the seed, then `node dist/main.js` on port 3000. Reads `DATABASE_URL`, `NODE_ENV`, `SEED_*`.
  - `web` image: Vite build served by nginx on port 8080; `/api` proxied to `api:3000`; SPA fallback to `index.html`.
  - `docker compose --profile app up --build` brings up the whole stack at `http://localhost:8080`.
  - CI on pull requests and pushes to `main`: `pnpm install --frozen-lockfile`, `lint`, `typecheck`, `test`, `test:int`, then build the compose stack and run Playwright against it.

- [ ] **Step 1: Write failing E2E** `foundation.spec.ts` against `http://localhost:8080`:
  1. Seeded admin logs in, is forced to change password, changes it, lands on Customers.
  2. Admin creates location `North` (`NO`) and an advisor assigned to it; logs out.
  3. Advisor logs in, changes password, creates customer `Jane Smith` with vehicle VIN `1HGCM82633A004352` and plate `ABC123`.
  4. Searching `abc123` lists Jane Smith; opening her shows the vehicle.
  5. Advisor visiting `/admin/users` sees "You don't have access to this page".
- [ ] **Step 2: Run** `docker compose --profile app up -d --build && pnpm --filter web test:e2e` — Expected: FAIL until the containers and config exist.
- [ ] **Step 3: Implement** Dockerfiles, nginx config, compose services, README, CI workflow.
- [ ] **Step 4: Run** `docker compose --profile app down -v && docker compose --profile app up -d --build && pnpm --filter web test:e2e` — Expected: PASS. Then `pnpm lint && pnpm typecheck && pnpm test && pnpm test:int` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: containers, e2e tests, CI`
