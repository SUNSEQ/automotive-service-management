# Phase 2a — Work Orders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Advisors open work orders, add jobs with labor and part lines, see server-calculated totals and tax, move orders through the status workflow, re-confirm the customer's approval when the total rises, and print an estimate PDF. Technicians see only the orders that have a job assigned to them.

**Architecture:** A new `work-orders` NestJS module owns the WorkOrder, WorkOrderJob, LaborLine, PartLine and LocationCounter tables. Totals, line amounts and status transitions are pure functions in `apps/api/src/work-orders/rules/`. Every mutation of an order, or of its jobs or lines, takes the order's `version` and bumps it, and returns the full `WorkOrderDetail`, so the web replaces its cache from the response. A `pdf` module renders HTML to PDF with `playwright-core` Chromium. The web gets a work order list, a new-order page and a work order page.

**Tech Stack:** Same as Phase 1: NestJS 11, Prisma 6, PostgreSQL 16, Zod 3, React 18, Mantine 7, TanStack Query 5, Vitest, Testcontainers and Playwright. New: `playwright-core` in `apps/api`, pinned to the exact version of `@playwright/test` in `apps/web`.

**Spec:** `docs/superpowers/specs/2026-12-30-phase-2-service-workflow-design.md` (the Phase 2 decisions), on top of the parent spec `docs/superpowers/specs/2026-10-30-automotive-service-management-design.md` (§1 roles, §3 access control and audit, §4 "Service workflow", §5 flows 1–3, §6 errors).

## Global Constraints

- All Phase 1 global constraints still hold. See the "Global Constraints" section of `docs/superpowers/plans/2026-10-30-phase-1-foundation.md`. Especially:
  - shared Zod schemas for every body and query
  - the error body shape
  - the `X-Requested-With: asm` header on mutating requests
  - audit rows written in the same transaction as the change
  - UUID ids and integer cents
- Every `docker compose` command needs `--env-file .env.dev` (Phase 1 ruling R22). Integration and E2E tests need Docker running.
- Money is integer cents. Labor hours have at most 2 decimals; part quantities have at most 3. In Postgres they are `Decimal(5,2)` and `Decimal(8,3)`, and they travel over JSON as numbers.
- Rounding is half-up to the cent:
  - each line amount is rounded once
  - tax is rounded once per work order, on the sum of taxable line amounts
  - totals are computed only on the server
- Work order number: `<location code>-<sequence>`, with the sequence per location starting at `1001`.
- Lines and jobs can be edited only in `ESTIMATE`, `APPROVED` and `IN_PROGRESS`. Anything else returns `409 WORK_ORDER_LOCKED`.
- Status transitions (2a): `ESTIMATE→APPROVED`, `APPROVED→IN_PROGRESS`, `IN_PROGRESS→COMPLETED`, and `ESTIMATE|APPROVED|IN_PROGRESS→CANCELLED`. Anything else returns `409 INVALID_TRANSITION`. (`COMPLETED→INVOICED` and the void back to `COMPLETED` belong to 2b.)
- Re-approval: `needsReapproval` is **derived**, never stored. It is `status ∈ {APPROVED, IN_PROGRESS} && totals.totalCents > approvedTotalCents`. `approvedTotalCents` is set when the order is approved and when the customer approves changes. `COMPLETED` is refused with `409 REAPPROVAL_REQUIRED` while the flag is true.
- Roles:
  - ADMIN, MANAGER and ADVISOR create, edit and transition orders, and print estimates.
  - TECHNICIAN can only list and get orders that have at least one job whose `technicianId` is their own, within their locations. Every other order returns `404`.
  - Technicians never see part `unitCostCents`; it is omitted from their responses.
- Module boundary (ruling for this phase): the work-orders module may **read** other modules' rows through Prisma relations for display (`select` of names, codes and labels only). Every lookup that drives a decision, and every write to another module's table, goes through that module's exported service.
- PDF rendering never runs page JavaScript and never fetches anything over the network: JavaScript is disabled and every request the page makes is aborted. All user text in templates is HTML-escaped.

## Review Focus

1. **Two people editing the same order.** The advisor and a manager both have the order open. The second save sends a stale `version` and gets `409 STALE_VERSION`. The web shows "This work order changed — reload" and reloads on click, with no silent overwrite. (Tests in Tasks 5 and 9.)
2. **User text printed on the estimate.** A customer named `O'Brien & Sons <b>Ltd</b>`, or a complaint containing `<script>`, prints literally on the PDF and is never interpreted as markup. (Test in Task 7.)
3. **Fractional hours and quantities.** 1.5 h at $95.00 is $142.50. 0.333 L at $12.99 is $4.33. 0.01 h at $0.50 rounds up to $0.01. Tax is computed once on the taxable sum, not per line. (Tests in Task 2.)
4. **Two advisors creating orders at once.** Ten orders created concurrently at one location get the numbers `1001`–`1010`, with no duplicates and no gaps. (Test in Task 3.)
5. **A technician's view changes with assignment.** A technician sees an order once a job is assigned to them, gets `404` after it's reassigned, and never sees orders at locations they aren't assigned to. (Test in Task 4.)

---

## File Structure

```
packages/shared/src/work-orders.ts          status enum, inputs, outputs (exported from index.ts)
packages/shared/src/common.ts               + new ErrorCodes
apps/api/prisma/schema.prisma               + WorkOrder, WorkOrderJob, LaborLine, PartLine, LocationCounter
apps/api/prisma/migrations/*_work_orders/   generated
apps/api/src/work-orders/
  rules/money.ts, rules/money.test.ts       line amounts, tax, totals (pure)
  rules/status.ts, rules/status.test.ts     transition table, completion checks, needsReapproval (pure)
  numbering.ts                              allocateNumber(tx, locationId, kind)
  work-order.dto.ts                         Prisma row → WorkOrderSummary / WorkOrderDetail
  work-orders.service.ts                    orders: create/list/get/update, transitions, approve-changes
  lines.service.ts                          jobs and lines
  work-orders.controller.ts, lines.controller.ts, work-orders.module.ts
apps/api/src/pdf/pdf.service.ts, pdf.module.ts, html.ts (escapeHtml)
apps/api/src/work-orders/estimate/estimate-html.ts, estimate-html.test.ts
apps/api/src/users/technicians.controller.ts
apps/api/test/{scope,work-orders,lines,transitions,estimate}.int.test.ts
apps/web/src/money.ts                       moved from admin/money.ts
apps/web/src/work-orders/WorkOrdersPage.tsx, NewWorkOrderPage.tsx, WorkOrderPage.tsx,
  JobCard.tsx, LineForms.tsx, TotalsPanel.tsx, StatusActions.tsx, api.ts, *.test.tsx
apps/web/e2e/admin-login.ts, service-workflow.spec.ts
```

---

### Task 1: Scope test hardening

The Phase 1 final review asked for these tests before any location-owned table exists.

**Files:**
- Create: `apps/api/test/scope.int.test.ts`
- Modify: `apps/api/src/auth/location-scope.test.ts`, `apps/api/test/test.controller.ts`

**Interfaces:**
- Consumes: `scopeFor`, `locationWhere` and `assertInScope` (`apps/api/src/auth/location-scope.ts`), `RolesGuard`, `@Roles`, `@Public`, and the harness `startTestApp`, `createUser` and `loginAs`.
- Produces: test-only routes on `TestController`, `GET /api/__test/class-roles/a` and `GET /api/__test/class-roles/b` (b has method-level `@Roles('ADMIN')`). They live on a second controller class `ClassRolesTestController` with class-level `@Roles('MANAGER','ADMIN')`, registered through the harness like `TestController`.

- [ ] **Step 1: Write failing unit tests** in `location-scope.test.ts`:
  - `locationWhere({ all: false, ids: [] })` equals `{ locationId: { in: [] } }`. An empty scope must match nothing, never everything.
  - `assertInScope({ all: false, ids: [] }, 'x')` throws `AppError` with status 404.
  - `scopeFor` for a MANAGER with `locationIds: []` returns `{ all: false, ids: [] }`.
- [ ] **Step 2: Write failing integration tests** in `scope.int.test.ts`:
  - `GET /api/__test/class-roles/a` returns 403 for ADVISOR and 200 for MANAGER.
  - `/b` returns 403 for MANAGER (the method-level setting overrides the class) and 200 for ADMIN.
  - A MANAGER created with no locations gets `GET /api/locations` → 200 with `items: []`, and `GET /api/locations/<seeded id>` → 404.
- [ ] **Step 3: Run** `pnpm --filter api test location-scope && pnpm --filter api test:int scope`. Expected: the new integration tests FAIL (routes missing). If the unit tests already pass, record that in the report; they pin existing behavior.
- [ ] **Step 4: Implement** `ClassRolesTestController` and register it in `test/harness.ts`. Fix `RolesGuard` only if a test shows it ignores class-level metadata (it must use `reflector.getAllAndOverride` with `[handler, class]`).
- [ ] **Step 5: Run** both commands again. Expected: PASS.
- [ ] **Step 6: Commit** `test(api): empty scope and class-level roles`

---

### Task 2: Shared work order contracts and money rules

**Files:**
- Create: `packages/shared/src/work-orders.ts`, `packages/shared/src/work-orders.test.ts`, `apps/api/src/work-orders/rules/money.ts`, `apps/api/src/work-orders/rules/money.test.ts`
- Modify: `packages/shared/src/index.ts`, `packages/shared/src/common.ts`

**Interfaces:**
- Produces (from `@asm/shared`):
  - `WorkOrderStatus = z.enum(['ESTIMATE','APPROVED','IN_PROGRESS','COMPLETED','INVOICED','CANCELLED'])`
  - New `ErrorCode` members: `'WORK_ORDER_LOCKED' | 'INVALID_TRANSITION' | 'COMPLETION_REQUIREMENTS_UNMET' | 'REAPPROVAL_REQUIRED' | 'NOTHING_TO_APPROVE' | 'LOCATION_INACTIVE' | 'ESTIMATE_UNAVAILABLE'`
  - `hours = z.number().positive().max(999.99)`, refined to at most 2 decimals. `quantity = z.number().positive().max(99999.999)`, refined to at most 3 decimals. `cents = z.number().int().min(0).max(10_000_000)`.
  - `WorkOrderCreateInput { locationId: uuid; customerId: uuid; vehicleId: uuid; mileageIn: int 0..9_999_999; complaint: string trimmed 1..2000; promisedAt?: ISO datetime | null; advisorId?: uuid }`
  - `WorkOrderUpdateInput { version: int ≥1; mileageIn?; complaint?; promisedAt?: ISO datetime | null; advisorId?: uuid }`
  - `WorkOrderListQuery = PageQuery.extend({ locationId?: uuid; status?: WorkOrderStatus; customerId?: uuid })`
  - `JobCreateInput { version; title: trimmed 1..200; technicianId?: uuid | null; cause?: ≤2000; correction?: ≤2000 }`. `JobUpdateInput` = `version` plus a partial of the other fields.
  - `LaborLineCreateInput { version; description: trimmed 1..200; hours; rateCents?: cents; taxable?: boolean }`. `LaborLineUpdateInput` = `version` plus a partial.
  - `PartLineCreateInput { version; partNumber?: trimmed ≤50; description: trimmed 1..200; quantity; unitCostCents: cents; unitPriceCents: cents; taxable?: boolean }`. `PartLineUpdateInput` = `version` plus a partial.
  - `VersionQuery { version: z.coerce.number().int().min(1) }` (used by DELETE).
  - `TransitionInput { version; to: WorkOrderStatus }`. `ApproveChangesInput { version }`.
  - Output types:
    - `WorkOrderTotals { laborCents; partsCents; taxableCents; taxCents; totalCents }`
    - `LaborLine { id; description; hours; rateCents; taxable; amountCents }`
    - `PartLine { id; partNumber: string | null; description; quantity; unitCostCents?: number; unitPriceCents; taxable; amountCents }`
    - `Job { id; title; technician: { id; name } | null; cause: string | null; correction: string | null; sortOrder; laborLines; partLines }`
    - `WorkOrderSummary { id; number; status; locationId; customer: { id; name }; vehicle: { id; label }; advisor: { id; name }; promisedAt: string | null; totalCents; needsReapproval; updatedAt }`
    - `WorkOrderDetail = WorkOrderSummary & { version; mileageIn; complaint; completedAt: string | null; approvedTotalCents: number | null; totals: WorkOrderTotals; jobs: Job[] }`
    - `TechnicianOption { id; name }`
  - `vehicle.label` is `"<year> <make> <model>"`, plus `" · <licensePlate>"` when there is a plate. `customer.name` is `"<firstName> <lastName>"`, plus `" (<companyName>)"` when there is a company.
- Produces (`apps/api/src/work-orders/rules/money.ts`, pure):
  - `laborAmountCents(hours: number, rateCents: number): number`
  - `partAmountCents(quantity: number, unitPriceCents: number): number`
  - `computeTotals(lines: { kind: 'LABOR' | 'PART'; amountCents: number; taxable: boolean }[], taxRateBps: number): WorkOrderTotals`

- [ ] **Step 1: Write failing tests.** In `money.test.ts`:
  ```ts
  expect(laborAmountCents(1.5, 9500)).toBe(14250);
  expect(laborAmountCents(0.01, 50)).toBe(1);     // half-up
  expect(laborAmountCents(0.01, 49)).toBe(0);
  expect(partAmountCents(0.333, 1299)).toBe(433); // 432.567
  expect(partAmountCents(2, 2499)).toBe(4998);
  expect(computeTotals([
    { kind: 'LABOR', amountCents: 14250, taxable: false },
    { kind: 'PART', amountCents: 433, taxable: true },
    { kind: 'PART', amountCents: 4998, taxable: true },
  ], 825)).toEqual({ laborCents: 14250, partsCents: 5431, taxableCents: 5431, taxCents: 448, totalCents: 20129 });
  expect(computeTotals([], 825)).toEqual({ laborCents: 0, partsCents: 0, taxableCents: 0, taxCents: 0, totalCents: 0 });
  // tax once on the sum: three taxable lines of 1 cent at 5000 bps → tax 2 (1.5 rounds half-up), not 3 (per-line 0.5 → 1 each)
  expect(computeTotals([1, 1, 1].map((a) => ({ kind: 'PART' as const, amountCents: a, taxable: true })), 5000).taxCents).toBe(2);
  ```
  In `work-orders.test.ts`:
  - `LaborLineCreateInput` rejects `hours: 1.255`, `0` and `1000`, and accepts `0.25`.
  - `PartLineCreateInput` rejects `quantity: 0.0005` and accepts `0.333`.
  - `WorkOrderCreateInput` trims `complaint` and rejects one made only of whitespace.
  - `TransitionInput` rejects `to: 'DONE'`.
- [ ] **Step 2: Run** `pnpm --filter @asm/shared test && pnpm --filter api test money`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement.** Use integer math so floats never accumulate:
  - hours → `Math.round(hours * 100)` hundredths; amount = `Math.floor((h100 * rate + 50) / 100)`
  - quantity → thousandths; amount = `Math.floor((q1000 * price + 500) / 1000)`
  - tax = `Math.floor((taxable * bps + 5000) / 10000)`

  Rebuild `@asm/shared` (`pnpm --filter @asm/shared build`) so the api sees the new exports.
- [ ] **Step 4: Run** the Step 2 commands. Expected: PASS.
- [ ] **Step 5: Commit** `feat: work order contracts and money rules`

---

### Task 3: Work order tables and numbering

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: migration `work_orders` (generated), `apps/api/src/work-orders/numbering.ts`, `apps/api/test/numbering.int.test.ts`

**Interfaces:**
- Produces (Prisma):
  - `enum WorkOrderStatus` (same members as the shared enum).
  - `WorkOrder`:
    - `id`, `number String`, `locationId`, `customerId`, `vehicleId`, `advisorId` (User)
    - `mileageIn Int`, `complaint String`, `status WorkOrderStatus @default(ESTIMATE)`, `version Int @default(1)`
    - `approvedTotalCents Int?`, `promisedAt DateTime?`, `completedAt DateTime?`, timestamps
    - constraints: `@@unique([locationId, number])`, `@@index([locationId, status])`, `@@index([customerId])`
  - `WorkOrderJob`: `id`, `workOrderId` (onDelete Cascade), `title`, `technicianId String? @db.Uuid` (User), `cause String?`, `correction String?`, `sortOrder Int`, timestamps; `@@index([technicianId])`.
  - `LaborLine`: `id`, `jobId` (Cascade), `description`, `hours Decimal @db.Decimal(5,2)`, `rateCents Int`, `taxable Boolean`, `sortOrder Int`, timestamps.
  - `PartLine`: `id`, `jobId` (Cascade), `partNumber String?`, `description`, `quantity Decimal @db.Decimal(8,3)`, `unitCostCents Int`, `unitPriceCents Int`, `taxable Boolean`, `sortOrder Int`, timestamps. There is no `partId` yet; it comes in Phase 3.
  - `LocationCounter`: `locationId`, `kind String`, `next Int`, `@@id([locationId, kind])`.
- Produces: `allocateNumber(tx: Prisma.TransactionClient, locationId: string, kind: 'WORK_ORDER' | 'INVOICE'): Promise<number>`. The first call for a location and kind returns `1001`, and each later call returns one more.

- [ ] **Step 1: Write failing test** `numbering.int.test.ts`:
  - Two sequential calls in two transactions for location A return `1001` and `1002`.
  - The first call for location B returns `1001`.
  - The first `'INVOICE'` call for A returns `1001`, independent of the work order counter.
  - Ten concurrent `prisma.$transaction(tx => allocateNumber(tx, A, 'WORK_ORDER'))` calls on a fresh location resolve to exactly the set `1001..1010` (Review Focus 4).
- [ ] **Step 2: Run** `pnpm --filter api test:int numbering`. Expected: FAIL.
- [ ] **Step 3: Implement** the schema, then run `pnpm --filter api exec prisma migrate dev --name work_orders`. Implement `allocateNumber` as one atomic statement:
  ```sql
  INSERT INTO "LocationCounter" ("locationId", kind, next) VALUES ($1::uuid, $2, 1002)
  ON CONFLICT ("locationId", kind) DO UPDATE SET next = "LocationCounter".next + 1
  RETURNING next - 1 AS value
  ```
- [ ] **Step 4: Run** `pnpm --filter api test:int`. Expected: PASS, with all earlier integration tests still green.
- [ ] **Step 5: Commit** `feat(api): work order tables and per-location numbering`

---

### Task 4: Work orders API — create, list, get, edit header, technicians

**Files:**
- Create: `apps/api/src/work-orders/{work-orders.module.ts, work-orders.controller.ts, work-orders.service.ts, work-order.dto.ts}`, `apps/api/src/users/technicians.controller.ts`, `apps/api/test/work-orders.int.test.ts`
- Modify: `apps/api/src/app.module.ts`, and add exported service methods to `apps/api/src/{locations,customers,vehicles,users}/*.service.ts`

**Interfaces:**
- Consumes: `allocateNumber`, `computeTotals`, `laborAmountCents`, `partAmountCents` and the shared schemas (Tasks 2–3); `AuditService.record`; `scopeFor` and `assertInScope`; `ZodPipe`; `ParseUuidPipe` (`common/uuid-param.pipe.ts`).
- Produces (other modules' services, used only by work-orders):
  - `LocationsService.findForWorkOrder(id): Promise<{ id; code; name; address; phone; active; taxRateBps; laborRateCents; laborTaxable } | null>`
  - `CustomersService.exists(id): Promise<boolean>`
  - `VehiclesService.findOwner(id): Promise<{ customerId: string } | null>`
  - `VehiclesService.recordMileage(tx, vehicleId, mileage): Promise<void>`. It sets `lastMileage = max(lastMileage ?? 0, mileage)` and writes an audit row only when the value changes.
  - `UsersService.findAssignable(id): Promise<{ id; name; role; active; locationIds: string[] } | null>`
  - `UsersService.listTechnicians(locationId): Promise<TechnicianOption[]>` (active technicians assigned to that location, ordered by name)
- Produces (work-orders):
  - `WorkOrdersService.loadDetail(tx | prisma, id, viewer: SessionUser): Promise<WorkOrderDetail>`. It throws 404 when the order is outside scope, or when the viewer is a technician with no job on it. Tasks 5–7 reuse it to build every response.
  - `WorkOrdersService.lockForUpdate(tx, id, version, viewer): Promise<WorkOrder>` (the Prisma `WorkOrder` row). It applies scope, then runs `updateMany({ where: { id, version }, data: { version: { increment: 1 } } })`. A count of 0 means 404 if the row doesn't exist or is out of scope, and otherwise `409 STALE_VERSION`. It returns the row after the increment. Tasks 5 and 6 call it first in every mutation.
  - `toDetail(row, viewer)` and `toSummary(row)` in `work-order.dto.ts`. They omit `unitCostCents` for TECHNICIAN viewers.
- Routes:
  - `GET /api/work-orders` (all roles): `WorkOrderListQuery` → `Page<WorkOrderSummary>`, ordered by `createdAt desc`. A `locationId` outside scope gives an empty page, not 404.
  - `POST /api/work-orders` (ADMIN, MANAGER, ADVISOR) → 201 `WorkOrderDetail`.
  - `GET /api/work-orders/:id` (all roles) → `WorkOrderDetail`.
  - `PATCH /api/work-orders/:id` (ADMIN, MANAGER, ADVISOR): `WorkOrderUpdateInput` → `WorkOrderDetail`. Returns `409 WORK_ORDER_LOCKED` unless the status is editable.
  - `GET /api/technicians?locationId=` (ADMIN, MANAGER, ADVISOR) → `TechnicianOption[]`. A location outside scope returns 404.

- [ ] **Step 1: Write failing tests** in `work-orders.int.test.ts`. The fixture has locations A (code `DT`, `taxRateBps 825`, `laborRateCents 9500`, `laborTaxable false`) and B, an ADVISOR at A, a MANAGER at A, an ADMIN, and TECHNICIANs T1 and T2 at A and T3 at B.
  - Advisor creates an order at A: 201, `number` = `DT-1001`, `status` ESTIMATE, `version` 1, `advisor.id` = the advisor, `totals.totalCents` 0. One `AuditLog` row has `entityType 'WorkOrder'` and action `CREATE`.
  - With `mileageIn` above the vehicle's `lastMileage`, the vehicle's `lastMileage` updates. A lower value leaves it unchanged.
  - Creating at location B returns 404 for the advisor.
  - A vehicle belonging to a different customer returns 400 `VALIDATION_FAILED` with `fieldErrors.vehicleId`.
  - An inactive location returns `409 LOCATION_INACTIVE`.
  - `advisorId` naming another user: ignored when the creator is an ADVISOR (the creator stays advisor). Honored when the creator is a MANAGER. When it names a TECHNICIAN, the response is 400 with `fieldErrors.advisorId`.
  - A TECHNICIAN calling POST gets 403.
  - Technician visibility (Review Focus 5): add a job assigned to T1 by inserting it directly with `prisma.workOrderJob.create`, since the jobs API comes in Task 5.
    - T1 lists and gets the order.
    - T2 gets 404 on it, and its list excludes it.
    - After the job's `technicianId` is changed to T2, T1 gets 404.
    - T3 never sees location A orders.
  - Insert one part line, then compare a technician `GET` with an advisor `GET`: the technician's has no `unitCostCents`, the advisor's does.
  - PATCH with a stale version returns `409 STALE_VERSION`. PATCH with the current version updates `complaint`, bumps `version` to 2 and audits only the changed field. PATCH on a CANCELLED order (status set through prisma) returns `409 WORK_ORDER_LOCKED`.
  - `GET /api/technicians?locationId=A` for the advisor returns T1 and T2 only. For location B it returns 404.
  - List filters `status` and `customerId` each narrow the results.
- [ ] **Step 2: Run** `pnpm --filter api test:int work-orders`. Expected: FAIL.
- [ ] **Step 3: Implement.** Create runs in one transaction: validate references through the owning services, `allocateNumber`, create the order, `recordMileage`, audit.
- [ ] **Step 4: Run** `pnpm --filter api test:int`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): work orders create, list, get, edit; technician lookup`

---

### Task 5: Jobs and lines API

**Files:**
- Create: `apps/api/src/work-orders/{lines.service.ts, lines.controller.ts}`, `apps/api/test/lines.int.test.ts`
- Modify: `work-orders.module.ts`

**Interfaces:**
- Consumes: `lockForUpdate`, `loadDetail` (Task 4); `UsersService.findAssignable`; `laborAmountCents` and `partAmountCents` (Task 2); `AuditService`.
- Routes (all ADMIN, MANAGER, ADVISOR; every one returns `WorkOrderDetail`):
  - `POST /api/work-orders/:id/jobs` with `JobCreateInput` → 201
  - `PATCH /api/work-orders/:id/jobs/:jobId` with `JobUpdateInput`
  - `DELETE /api/work-orders/:id/jobs/:jobId?version=N` (deletes its lines too)
  - `POST /api/work-orders/:id/jobs/:jobId/labor-lines` → 201; `PATCH` and `DELETE` on `.../labor-lines/:lineId`
  - `POST /api/work-orders/:id/jobs/:jobId/part-lines` → 201; `PATCH` and `DELETE` on `.../part-lines/:lineId`
- Rules:
  - Each mutation runs in one transaction: `lockForUpdate`, then the editable-status check (`WORK_ORDER_LOCKED`), then the change, then an audit row (`entityType` `WorkOrderJob`, `LaborLine` or `PartLine`, with the order id inside `after`/`before`), then `loadDetail`.
  - A job or line id that doesn't belong to that order or job returns 404.
  - `technicianId` must be an active TECHNICIAN assigned to the order's location; otherwise 400 with `fieldErrors.technicianId`.
  - A labor line with no `rateCents` takes the location's `laborRateCents`, and with no `taxable` takes `laborTaxable`. A part line's `taxable` defaults to `true`.
  - New jobs and lines get `sortOrder` = the current max + 1.

- [ ] **Step 1: Write failing tests** in `lines.int.test.ts`, using the Task 4 fixture (location A: 825 bps, 9500 rate, labor not taxable):
  - Add a job, then a labor line `{ hours: 1.5 }` with no rate: the line has `rateCents 9500`, `taxable false`, `amountCents 14250`.
  - Add part lines `{ quantity: 0.333, unitPriceCents: 1299, unitCostCents: 800 }` and `{ quantity: 2, unitPriceCents: 2499, unitCostCents: 1500 }`. `totals` equals `{ laborCents: 14250, partsCents: 5431, taxableCents: 5431, taxCents: 448, totalCents: 20129 }` and `version` is 5 (create 1, job 2, labor 3, parts 4 and 5).
  - Stale version (Review Focus 1): two agents read version N. The first adds a line (200). The second sends version N and gets `409 STALE_VERSION`, and no line was added.
  - Setting `technicianId` to T3 (another location) returns 400 `fieldErrors.technicianId`. Setting it to T1 succeeds, and T1's `GET` now returns the order.
  - Deleting the job removes its lines, `totals.totalCents` drops accordingly, and the audit has a `DELETE` row for `WorkOrderJob`.
  - With the order's status set to COMPLETED (through prisma), any line POST returns `409 WORK_ORDER_LOCKED`.
  - A line id from another order's job returns 404.
  - A TECHNICIAN calling any of these routes gets 403.
  - `hours: 1.255` returns 400 `fieldErrors.hours`.
- [ ] **Step 2: Run** `pnpm --filter api test:int lines`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter api test:int`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): work order jobs and lines`

---

### Task 6: Status transitions and re-approval

**Files:**
- Create: `apps/api/src/work-orders/rules/status.ts`, `rules/status.test.ts`, `apps/api/test/transitions.int.test.ts`
- Modify: `work-orders.service.ts`, `work-orders.controller.ts`, `work-order.dto.ts` (use `needsReapproval`)

**Interfaces:**
- Produces (pure):
  - `canTransition(from: WorkOrderStatus, to: WorkOrderStatus): boolean`, the 2a table from Global Constraints.
  - `completionProblems(jobs: { lineCount: number }[]): string[]`. It returns `[]` when completion is allowed, otherwise human-readable messages: "Add at least one job", or "Job "<title>" has no lines" (the caller passes titles).
  - `needsReapproval(status: WorkOrderStatus, totalCents: number, approvedTotalCents: number | null): boolean`
- Routes (ADMIN, MANAGER, ADVISOR):
  - `POST /api/work-orders/:id/transitions` with `TransitionInput` → `WorkOrderDetail`
  - `POST /api/work-orders/:id/approve-changes` with `ApproveChangesInput` → `WorkOrderDetail`
- Rules:
  - Each transition runs in one transaction: `lockForUpdate`, then `canTransition` (otherwise `409 INVALID_TRANSITION`), then these guards:
    - to APPROVED with no lines at all → `409 NOTHING_TO_APPROVE`; otherwise set `approvedTotalCents` = the current total
    - to COMPLETED with problems → `409 COMPLETION_REQUIREMENTS_UNMET` with the problems joined into `message`; when `needsReapproval` → `409 REAPPROVAL_REQUIRED`; otherwise set `completedAt` = now
  - Each transition is audited as an UPDATE on `WorkOrder` with before and after `status`.
  - `approve-changes` returns `409 NOTHING_TO_APPROVE` unless `needsReapproval`. Otherwise it sets `approvedTotalCents` = the current total and audits before and after `approvedTotalCents`.

- [ ] **Step 1: Write failing unit tests** in `status.test.ts`:
  - The allowed pairs from Global Constraints are true, and `COMPLETED→ESTIMATE`, `ESTIMATE→IN_PROGRESS`, `CANCELLED→ESTIMATE` and `ESTIMATE→INVOICED` are false.
  - `completionProblems([])` has length 1, and `completionProblems([{ lineCount: 0 }])` has length 1.
  - `needsReapproval('APPROVED', 101, 100)` is true; `('APPROVED', 100, 100)` and `('ESTIMATE', 500, null)` are false; `('IN_PROGRESS', 99, 100)` is false.
- [ ] **Step 2: Write failing integration tests** in `transitions.int.test.ts`:
  - Full path: ESTIMATE → APPROVED (`approvedTotalCents` = total) → IN_PROGRESS → COMPLETED (`completedAt` set). Each step bumps `version` and writes an audit row.
  - Approving an order with a job but no lines returns `409 NOTHING_TO_APPROVE`.
  - Completing with one job that has no lines returns `409 COMPLETION_REQUIREMENTS_UNMET`, and its message names the job.
  - Re-approval:
    - After APPROVED, add a part line that raises the total. `needsReapproval` is true, in both the detail and the list summary.
    - Moving to IN_PROGRESS is allowed.
    - COMPLETED returns `409 REAPPROVAL_REQUIRED`.
    - `approve-changes` clears the flag and sets `approvedTotalCents` to the new total.
    - COMPLETED then succeeds.
  - Deleting the added line before `approve-changes` clears the flag on its own, because it is derived.
  - `approve-changes` when nothing changed returns `409 NOTHING_TO_APPROVE`.
  - `ESTIMATE→COMPLETED` returns `409 INVALID_TRANSITION`. CANCELLED from APPROVED works, and any line edit afterwards returns `409 WORK_ORDER_LOCKED`.
  - A stale version on a transition returns `409 STALE_VERSION`.
- [ ] **Step 3: Run** `pnpm --filter api test status && pnpm --filter api test:int transitions`. Expected: FAIL.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** `pnpm --filter api test && pnpm --filter api test:int`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): work order status workflow and re-approval`

---

### Task 7: Estimate PDF

**Files:**
- Create: `apps/api/src/pdf/{pdf.module.ts, pdf.service.ts, html.ts, html.test.ts}`, `apps/api/src/work-orders/estimate/{estimate-html.ts, estimate-html.test.ts}`, `apps/api/test/estimate.int.test.ts`
- Modify: `apps/api/package.json` (adds `playwright-core`, pinned to the exact version of `@playwright/test` in `apps/web/package.json`), `apps/api/Dockerfile`, `docker-compose.yml`, `.github/workflows/ci.yml`, `work-orders.controller.ts`, `work-orders.module.ts`

**Interfaces:**
- Produces:
  - `escapeHtml(s: string): string`, which escapes `& < > " '`.
  - `PdfService.render(html: string): Promise<Buffer>`. It launches one Chromium lazily and reuses it, and closes it in `onModuleDestroy`. Each render uses a fresh context with `javaScriptEnabled: false`, `context.route('**/*', r => r.abort())`, then `page.setContent(html)` and `page.pdf({ format: 'Letter', printBackground: true, margin: 12mm all sides })`. The executable path comes from `CHROMIUM_PATH` when set; otherwise playwright-core uses its default browser. Launch args are `['--no-sandbox']` only when `CHROMIUM_PATH` is set (inside the container).
  - `renderEstimateHtml(view: { location: { name; address; phone }; detail: WorkOrderDetail; printedAt: Date }): string`. It's a pure function returning a complete HTML document with inline CSS:
    - title "Estimate" and the order number
    - location name, address and phone
    - customer name, vehicle label, mileage in, complaint
    - each job's title, its labor lines (description, hours, rate, amount) and its part lines (part number, description, quantity, unit price, amount)
    - labor, parts and tax totals and the grand total
    - the printed date
    - money formatted as `$1,234.56`
  - Route: `GET /api/work-orders/:id/estimate.pdf` (ADMIN, MANAGER, ADVISOR) → `200` with `Content-Type: application/pdf` and `Content-Disposition: inline; filename="estimate-<number>.pdf"`. An INVOICED or CANCELLED order returns `409 ESTIMATE_UNAVAILABLE`.

- [ ] **Step 1: Write failing unit tests:**
  - `escapeHtml(`O'Brien & Sons <b>`)` equals `O&#39;Brien &amp; Sons &lt;b&gt;`.
  - `renderEstimateHtml` with customer `O'Brien & Sons <b>Ltd</b>` and complaint `<script>alert(1)</script>`: the output contains `&lt;script&gt;` and contains neither `<script>` nor `<b>Ltd</b>` (Review Focus 2). It contains `DT-1001`, `$142.50` and `$201.29`, and an `<h1>` whose text is "Estimate".
- [ ] **Step 2: Write failing integration test** `estimate.int.test.ts`. Install the browser first with `pnpm --filter web exec playwright install chromium`.
  - For an order with lines, the advisor gets 200 with `content-type` `application/pdf`, and the body starts with `%PDF-`.
  - A TECHNICIAN assigned to a job on the order gets 403.
  - A CANCELLED order returns `409 ESTIMATE_UNAVAILABLE`.
- [ ] **Step 3: Run** `pnpm --filter api test html estimate-html && pnpm --filter api test:int estimate`. Expected: FAIL.
- [ ] **Step 4: Implement.** Then the container changes:
  - **Dockerfile runtime stage:** `apk add --no-cache chromium nss freetype harfbuzz ttf-freefont`, plus `ENV CHROMIUM_PATH=/usr/bin/chromium`. Confirm the binary path inside the image with `docker compose --env-file .env.dev --profile app run --rm --entrypoint sh api -c 'ls -l /usr/bin/chromium*'` and use the real path. Keep `USER node`.
  - **ci.yml:** move the `playwright install --with-deps chromium` step before `pnpm test:int`.
- [ ] **Step 5: Run** the Step 3 commands. Expected: PASS. Then run `docker compose --env-file .env.dev --profile app down -v && docker compose --env-file .env.dev --profile app up -d --build --wait`. Create an order through the API with curl or a small script, fetch `/api/work-orders/<id>/estimate.pdf` through `http://localhost:8080`, check that the body starts with `%PDF-`, then `down -v`.
- [ ] **Step 6: Commit** `feat(api): estimate PDF`

---

### Task 8: Web — work order list, new order, entry points

**Files:**
- Create: `apps/web/src/work-orders/{api.ts, WorkOrdersPage.tsx, NewWorkOrderPage.tsx, WorkOrdersPage.test.tsx, NewWorkOrderPage.test.tsx}`
- Move: `apps/web/src/admin/money.ts` and `money.test.ts` → `apps/web/src/money.ts` and `money.test.ts` (update imports)
- Modify: `apps/web/src/routes.tsx`, `apps/web/src/layout/AppLayout.tsx`, `apps/web/src/customers/CustomerDetailPage.tsx`

**Interfaces:**
- Consumes: the routes from Tasks 4–7, `apiRequest` from `src/api/client.ts`, `useLocationContext` (current location), the shared schemas, and the `zodResolver` + Mantine `useForm` pattern from Phase 1 forms.
- Produces (`work-orders/api.ts`):
  - TanStack Query keys `['work-orders', query]` and `['work-order', id]`
  - hooks `useWorkOrders(query)`, `useWorkOrder(id)`, `useCreateWorkOrder()` and `useTechnicians(locationId)`
  - `useWorkOrderMutation()`, which wraps any order or line mutation and on success calls `queryClient.setQueryData(['work-order', id], detail)` and invalidates `['work-orders']`
- Routes:
  - `/work-orders`: list for the current location; status filter; columns number, customer, vehicle, status, promised, total. A row with `needsReapproval` shows a "Needs re-approval" badge.
  - `/work-orders/new?customerId=&vehicleId=`: create form; the location is the current location. On success it navigates to `/work-orders/<id>`.
  - `/work-orders/:id`: detail (Task 9).
- Nav: "Work orders" for ADMIN, MANAGER and ADVISOR; "My jobs" linking to `/work-orders` for TECHNICIAN. Technicians land on `/work-orders` after login instead of `/customers`.
- On the customer detail page, each vehicle row gets a "New work order" button linking to `/work-orders/new?customerId=…&vehicleId=…`, and the page lists that customer's work orders (`useWorkOrders({ customerId })`) with number, status and total.

- [ ] **Step 1: Write failing tests** (Testing Library, with `fetch` mocked as in the Phase 1 web tests):
  - `WorkOrdersPage` renders rows from a mocked page, shows the "Needs re-approval" badge only on the flagged row, and formats `totalCents 20129` as `$201.29`.
  - `NewWorkOrderPage`, opened with `customerId` and `vehicleId` in the URL: submitting a whitespace-only complaint shows a field error and does not POST. A valid submit POSTs a body with `locationId` set to the current location, `mileageIn` as a number, and the trimmed complaint. On 201 it navigates to `/work-orders/<id>`.
  - A 400 response with `fieldErrors.vehicleId` shows that message on the vehicle field.
- [ ] **Step 2: Run** `pnpm --filter web test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web test && pnpm --filter web typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): work order list and new work order`

---

### Task 9: Web — work order page

**Files:**
- Create: `apps/web/src/work-orders/{WorkOrderPage.tsx, JobCard.tsx, LineForms.tsx, TotalsPanel.tsx, StatusActions.tsx, WorkOrderPage.test.tsx, StatusActions.test.tsx}`
- Modify: `apps/web/src/routes.tsx`

**Interfaces:**
- Consumes: `useWorkOrder`, `useWorkOrderMutation` and `useTechnicians` (Task 8); the `formatCurrency` and dollar-parsing helpers from `src/money.ts`.
- Behavior:
  - **Header:** number, status badge, customer (linked to the customer page), vehicle, mileage in, complaint, promised time, advisor. Advisor and up can edit mileage, complaint and promised time while the order is editable.
  - **Jobs:** one `JobCard` per job showing title, technician select (options from `useTechnicians(order.locationId)`, plus "Unassigned"), cause, correction, a labor lines table and a part lines table. Each table has inline add, edit and delete. Money inputs are entered in dollars and sent as cents. An "Add job" button sits below the cards.
  - **Totals:** `TotalsPanel` shows labor, parts, tax and total exactly as returned by the server. The web never adds amounts up itself.
  - **Status actions:** `StatusActions` shows only buttons valid for the current status: Approve, Start work, Complete, Cancel (with a confirm). It also shows "Print estimate", which opens `/api/work-orders/<id>/estimate.pdf` in a new tab, unless the order is INVOICED or CANCELLED. When `needsReapproval`, it shows a yellow banner: "Total is $X above what the customer approved ($Y). Call the customer, then:" with a "Customer approved changes" button. Complete stays visible, but a 409 `REAPPROVAL_REQUIRED` shows the server message.
  - **Locked orders:** when the status is not editable, all edit controls are hidden.
  - **Technicians:** they get the same page read-only, with no edit controls, no status actions, no estimate button and no cost column.
  - **409 handling:** `STALE_VERSION` shows a modal "This work order was changed by someone else." with a "Reload" button that refetches. Any other 409 shows its message in a notification.

- [ ] **Step 1: Write failing tests:**
  - `StatusActions`: ESTIMATE shows Approve and Cancel, not Start or Complete. IN_PROGRESS shows Complete. CANCELLED shows no buttons and no "Print estimate". With `needsReapproval` and `approvedTotalCents 20000` / `totalCents 20563`, the banner reads "$5.63 above" and "($200.00)", and clicking "Customer approved changes" POSTs `approve-changes` with the current `version`.
  - `WorkOrderPage`:
    - Adding a labor line with hours `1.5` and rate `95.00` POSTs `{ hours: 1.5, rateCents: 9500, version }`, and the totals then show the server's numbers from the mocked response, not a client sum.
    - A mocked 409 `STALE_VERSION` on a line add shows the reload modal, and "Reload" refetches the order (Review Focus 1).
    - For a TECHNICIAN user, no "Add job" button, no line edit controls and no cost column are shown.
- [ ] **Step 2: Run** `pnpm --filter web test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web test && pnpm --filter web typecheck && pnpm lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): work order page`

---

### Task 10: End-to-end workflow test and docs

**Files:**
- Create: `apps/web/e2e/admin-login.ts`, `apps/web/e2e/service-workflow.spec.ts`
- Modify: `apps/web/e2e/foundation.spec.ts` (use the helper), `README.md`

**Interfaces:**
- Produces: `loginAsAdmin(page): Promise<void>` in `admin-login.ts`. It tries the seed password from `SEED_ADMIN_PASSWORD`, completing the forced change to `E2E_ADMIN_PASSWORD` (default `E2E-Admin-Pass-1`) if asked. If the seed password is rejected, it logs in with `E2E_ADMIN_PASSWORD`. Either spec file then works in any order on a fresh stack.

- [ ] **Step 1: Write the E2E test** `service-workflow.spec.ts`, as the seeded admin at the seeded location:
  1. Create a customer and vehicle, open the vehicle's "New work order", enter mileage `42000` and the complaint "Brakes squeal", and save. The URL is `/work-orders/<id>` and the number matches `/^[A-Z]{2,4}-\d{4,}$/`.
  2. Add job "Front brakes", a labor line of 1.5 h at `95.00`, and a part line of quantity 2 at `24.99`. The total shows `$192.48` (the seeded location has 0% tax).
  3. Approve. The status badge reads "Approved".
  4. Add a part line of quantity 1 at `5.00`. The "Customer approved changes" banner appears. Click it, and the banner disappears.
  5. Start work, then Complete. The status badge reads "Completed".
  6. Open "Print estimate". The popup's response has `content-type` `application/pdf`.
- [ ] **Step 2: Run** `docker compose --env-file .env.dev --profile app down -v && docker compose --env-file .env.dev --profile app up -d --build --wait && pnpm --filter web test:e2e`. Expected: FAIL until `admin-login.ts` exists and the specs use it.
- [ ] **Step 3: Implement** `admin-login.ts` and switch `foundation.spec.ts` to it. In the README, add a "Work orders" section covering the flow, re-approval, technician visibility and the Chromium requirement for estimate PDFs (`pnpm --filter web exec playwright install chromium` before integration tests on a fresh machine).
- [ ] **Step 4: Run** the Step 2 command again. Expected: both specs PASS. Then run `pnpm lint && pnpm typecheck && pnpm test && pnpm test:int`. Expected: PASS. Finish with `docker compose --env-file .env.dev --profile app down -v`.
- [ ] **Step 5: Commit** `test(e2e): service workflow; docs for work orders`
