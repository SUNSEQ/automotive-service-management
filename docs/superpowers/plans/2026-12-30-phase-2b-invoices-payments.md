# Phase 2b — Invoices and Payments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An advisor issues an invoice on a completed work order, records payments against it, and prints it. A manager voids an invoice or deletes a payment. A completed order can be reopened for correction. The counter sees outstanding invoices on an Invoices page.

**Architecture:**
- Invoices and payments live inside the existing `work-orders` NestJS module, in `apps/api/src/work-orders/invoices/`. Issuing, voiding and reopening change the work order's status, and that status is owned by this module.
- Every invoice and payment mutation goes through the work order's `lockForUpdate`. It takes and bumps the order's `version`, and returns the full `WorkOrderDetail`, which now embeds the order's invoices.
- An invoice stores a frozen JSON snapshot: header, jobs and lines. Its money columns are copied from the order's totals at issue time.
- `paidCents` on the invoice is a running sum, kept in the same transaction as every payment write. The invoice status is derived from it.

**Tech Stack:** Same as Phase 2a. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-30-phase-2b-invoices-payments-design.md`. Its parent section is "Invoicing and payments (2b)" in `docs/superpowers/specs/2026-12-30-phase-2-service-workflow-design.md`, which is binding.

## Global Constraints

- All Phase 1 and Phase 2a global constraints still hold. See the "Global Constraints" sections of `docs/superpowers/plans/2026-10-30-phase-1-foundation.md` and `docs/superpowers/plans/2026-12-30-phase-2a-work-orders.md`. In particular:
  - shared Zod schemas for every body and query;
  - the error body shape;
  - `X-Requested-With: asm` on mutations;
  - audit in the same transaction;
  - integer cents;
  - `--env-file .env.dev` on every `docker compose`;
  - the module-boundary rule as amended by 2a ruling R16: other modules' configuration values may be read for computation.
- **Invoice number:** `<location code>-INV-<sequence>`. It is per location, starts at `1001`, and is allocated with `allocateNumber(tx, locationId, 'INVOICE')`.
- **One active invoice per work order.** "Active" means `voidedAt IS NULL`. This is enforced by a partial unique index as well as in code.
- **Issue:**
  - Allowed only from `COMPLETED`.
  - Sets the order to `INVOICED`.
  - Advisor and above.
  - Returns `409 INVALID_TRANSITION` from any other status.
  - `TransitionInput` with `to: 'INVOICED'` is refused with `409 INVALID_TRANSITION`. Only the issue route invoices an order.
- **Reopen:** `COMPLETED → IN_PROGRESS` through the existing transitions route. It is advisor and above, clears `completedAt` and keeps `approvedTotalCents`. Nothing cancels a `COMPLETED` or `INVOICED` order.
- **Payments:**
  - Methods: `CASH | CARD | CHECK | OTHER`.
  - `amountCents` is an integer between 1 and 100,000,000.
  - `reference` is optional and at most 100 characters, trimmed; blank becomes null.
  - `receivedOn` is `YYYY-MM-DD`. A date later than the server's UTC date + 1 day returns `400 VALIDATION_FAILED` on `receivedOn`.
  - Advisor and above record payments. Manager and above delete them.
- **Error codes:**
  - A payment that would exceed the balance: `409 OVERPAYMENT`.
  - A payment on a void invoice: `409 INVOICE_VOID`.
  - Voiding an invoice that has payments: `409 INVOICE_HAS_PAYMENTS`.
  - Voiding an already void invoice: `409 INVOICE_VOID`.
- **Void:**
  - Manager and above.
  - `reason` is required: 1–500 characters after trimming.
  - Sets `voidedAt`, `voidedById` and `voidReason`, and returns the order to `COMPLETED`.
- **Invoice status** is derived, never stored, by the pure `invoiceStatus`:
  - `VOID` if voided;
  - else `PAID` if `paidCents >= totalCents`;
  - else `PARTLY_PAID` if `paidCents > 0`;
  - else `UNPAID`.
- **Balance:** `balanceCents = totalCents − paidCents`, and it is `0` when void.
- **Invoice snapshot** (frozen at issue):
  - location `name`, `address`, `phone`, `taxRateBps`;
  - customer `name` (2a label rule), `address`;
  - vehicle `label` (2a label rule), `vin`;
  - `mileageIn`, `complaint`, work order `number`;
  - `jobs` with labor and part lines. Part lines have no `unitCostCents`.
  - The invoice panel and the PDF read only the snapshot and the invoice's money columns.
- **Technicians:** never see invoices or payments. Their `WorkOrderDetail.invoices` is `[]`, and every invoice and payment route returns `403` for them.
- **Invoices page:**
  - `GET /api/invoices?locationId&status&page&pageSize`, advisor and above, location-scoped (out of scope means 404, as with work orders).
  - `status` is one of `OUTSTANDING` (the default), `UNPAID`, `PARTLY_PAID`, `PAID`, `VOID` or `ALL`.
  - Newest `issuedAt` first.
- **Advisors endpoint:** `GET /api/advisors?locationId=`, admin and manager only. It returns active ADMIN, MANAGER and ADVISOR users who can access the location, as `{ id, name }[]` sorted by name.
- **PDF hardening:**
  - Chromium launch args include `--disable-dev-shm-usage`.
  - At most 2 renders run at once. Later ones wait their turn.
  - Every user string is HTML-escaped (2a rule).

## Review Focus

1. **Two people recording payments at once.**
   - Two advisors pay the same invoice's remaining balance from stale screens. The second gets `409 STALE_VERSION`, and the invoice is never overpaid.
   - `paidCents` always equals the sum of the invoice's payments.
   - Tests: Task 4.
2. **A customer, vehicle or location is edited after invoicing.**
   - Renaming the customer, changing the plate or changing the tax rate after issue leaves the invoice panel and the invoice PDF exactly as issued.
   - Tests: Tasks 3 and 5.
3. **Paying the exact balance in dollars.**
   - With $197.48 due, paying `197.48` makes the invoice Paid with $0.00 balance.
   - Paying `197.49` gets `409 OVERPAYMENT`.
   - A payment form opened on a partly paid invoice defaults to the remaining balance, not the total.
   - Tests: Tasks 4 and 8.
4. **Payment dates near midnight.**
   - Today's date in the browser's time zone is accepted even when the server's UTC date is already tomorrow.
   - A date two days ahead is refused.
   - Tests: Tasks 1 and 4.
5. **Void and re-issue.**
   - Void, reopen, change a line, complete and issue again. The new invoice gets the next number. The voided invoice stays in the history with its own number and VOID stamp. A second active invoice can never exist, even under a race.
   - Tests: Tasks 3 and 4.

---

## File Structure

```
packages/shared/src/invoices.ts              invoice/payment inputs and outputs, InvoiceStatus, invoiceStatus(), isReceivedOnAllowed()
packages/shared/src/invoices.test.ts
packages/shared/src/work-orders.ts           + WorkOrderDetail.invoices, AdvisorsQuery, AdvisorOption
packages/shared/src/common.ts                + OVERPAYMENT, INVOICE_VOID, INVOICE_HAS_PAYMENTS
packages/shared/src/index.ts                 + export invoices
scripts/with-shared.mjs                      builds @asm/shared once, then runs a recursive pnpm script with ASM_SHARED_PREBUILT=1
scripts/ensure-shared.mjs                    builds @asm/shared unless ASM_SHARED_PREBUILT=1
apps/api/prisma/schema.prisma                + PaymentMethod enum, Invoice, Payment
apps/api/prisma/migrations/*_invoices/       generated + hand-added partial unique index
apps/api/src/work-orders/rules/status.ts     + COMPLETED → IN_PROGRESS
apps/api/src/work-orders/invoices/
  snapshot.ts, snapshot.test.ts              buildInvoiceSnapshot(...) (pure)
  invoice.dto.ts                             Invoice row → Invoice / InvoiceSummary
  invoices.service.ts                        issue, recordPayment, deletePayment, voidInvoice, list
  invoices.controller.ts                     routes under /work-orders/:id/invoices and /invoices
  invoice-html.ts, invoice-html.test.ts      renderInvoiceHtml(...) (pure)
apps/api/src/work-orders/work-order.dto.ts   + invoices on detail
apps/api/src/pdf/pdf.service.ts              + --disable-dev-shm-usage, concurrency cap 2
apps/api/src/users/advisors.controller.ts    GET /advisors
apps/api/test/invoices.int.test.ts, payments.int.test.ts, invoice-pdf.int.test.ts, invoices-list.int.test.ts, advisors.int.test.ts
apps/web/src/work-orders/invoices/
  InvoicePanel.tsx, PaymentForm.tsx, VoidInvoiceModal.tsx, InvoiceHistory.tsx, InvoicePanel.test.tsx
apps/web/src/invoices/InvoicesPage.tsx, InvoicesPage.test.tsx, api.ts
apps/web/e2e/service-workflow.spec.ts        + invoice and payment steps
```

---

### Task 1: Shared contracts, error codes, one shared build

**Files:**
- Create: `packages/shared/src/invoices.ts`, `packages/shared/src/invoices.test.ts`, `scripts/with-shared.mjs`, `scripts/ensure-shared.mjs`
- Modify: `packages/shared/src/work-orders.ts`, `packages/shared/src/common.ts`, `packages/shared/src/index.ts`, `package.json` (root `typecheck`, `test`, `test:int`), `apps/api/package.json` and `apps/web/package.json` (every `pnpm --filter @asm/shared build` in a `pre*` script becomes `node ../../scripts/ensure-shared.mjs`), `.github/workflows/ci.yml` (no change needed if it calls the root scripts; verify)

**Interfaces:**
- Produces (exported from `@asm/shared`):
  - `PaymentMethod = z.enum(['CASH','CARD','CHECK','OTHER'])`
  - `InvoiceStatus = z.enum(['UNPAID','PARTLY_PAID','PAID','VOID'])`
  - `InvoiceListStatus = z.enum(['OUTSTANDING','UNPAID','PARTLY_PAID','PAID','VOID','ALL'])`
  - `IssueInvoiceInput = { version }`
  - `PaymentCreateInput = { version, method, amountCents: int 1..100_000_000, reference?: string ≤100 (trimmed, blank → undefined), receivedOn: /^\d{4}-\d{2}-\d{2}$/ valid calendar date }`
  - `VoidInvoiceInput = { version, reason: trimmed string 1..500 }`
  - `InvoiceListQuery = PageQuery.extend({ locationId: uuid, status: InvoiceListStatus.default('OUTSTANDING') })`
  - `AdvisorsQuery = { locationId: uuid }`
  - `AdvisorOption = { id: string; name: string }`
  - `invoiceStatus(i: { totalCents: number; paidCents: number; voided: boolean }): InvoiceStatus`
  - `isReceivedOnAllowed(receivedOn: string, now: Date): boolean`: true iff the date is ≤ the UTC date of `now` plus 1 day.
  - `InvoiceSnapshot`, which holds:
    - `location: { name; address; phone; taxRateBps }`
    - `customer: { name; address: string | null }`
    - `vehicle: { label; vin: string | null }`
    - `workOrderNumber`, `mileageIn`, `complaint`
    - `jobs: { title; laborLines: Omit<LaborLine,'id'>[]; partLines: Omit<PartLine,'id'|'unitCostCents'>[] }[]`
  - `Payment = { id; method; amountCents; reference: string | null; receivedOn: string; recordedBy: { id; name }; createdAt: string }`
  - `Invoice`, which holds:
    - `id`, `number`, `issuedAt`, `issuedBy: { id; name }`
    - `laborCents`, `partsCents`, `taxCents`, `totalCents`, `paidCents`, `balanceCents`
    - `status: InvoiceStatus`
    - `voidedAt: string | null`, `voidedBy: { id; name } | null`, `voidReason: string | null`
    - `snapshot: InvoiceSnapshot`
    - `payments: Payment[]`
  - `InvoiceSummary = { id; number; issuedAt; workOrder: { id; number }; customerName; totalCents; balanceCents; status }`
  - `WorkOrderDetail` gains `invoices: Invoice[]`, newest first.
  - `ErrorCode` gains `'OVERPAYMENT' | 'INVOICE_VOID' | 'INVOICE_HAS_PAYMENTS'`.
  - `PaymentCreateInput` only checks the date's format and validity. The service applies `isReceivedOnAllowed`, so the rule has one clock.

- [ ] **Step 1: Write failing tests** in `invoices.test.ts`:
  - `invoiceStatus({totalCents:100, paidCents:0, voided:false})` is `'UNPAID'`; 50 gives `'PARTLY_PAID'`; 100 gives `'PAID'`; `voided:true` with 0 paid gives `'VOID'`.
  - `isReceivedOnAllowed`:
    - `('2026-12-31', new Date('2026-12-30T23:30:00Z'))` is true;
    - `('2027-01-01', new Date('2026-12-30T23:30:00Z'))` is false;
    - `('2026-12-31', new Date('2026-12-31T00:30:00Z'))` is true;
    - `('2020-02-28', any)` is true.
  - `PaymentCreateInput` rejects `amountCents: 0`, `100_000_001`, `1.5`, `receivedOn: '2026-02-30'` and `'12/30/2026'`, and a 101-character reference. It turns `reference: '  '` into `undefined`.
  - `VoidInvoiceInput` rejects `reason: '   '` and a 501-character reason.
- [ ] **Step 2: Run** `pnpm --filter @asm/shared test`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the contracts and the two scripts.
  - `with-shared.mjs <script>` runs `pnpm --filter @asm/shared build` once. It then runs `pnpm -r --if-present <script>` with `ASM_SHARED_PREBUILT=1` in the environment, using `child_process.spawnSync` with `shell: true` and inherited stdio, and exits with the child's code.
  - The root `typecheck`, `test` and `test:int` become `node scripts/with-shared.mjs <name>`.
  - `ensure-shared.mjs` exits 0 at once when `ASM_SHARED_PREBUILT=1`. Otherwise it runs the shared build.
- [ ] **Step 4: Run** `pnpm --filter @asm/shared test && pnpm lint && pnpm typecheck && pnpm test`. Expected: PASS. The shared build appears once in the root `typecheck` output, not three times.
- [ ] **Step 5: Commit** `feat(shared): invoice and payment contracts; build shared once`

---

### Task 2: Invoice and Payment tables

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/<timestamp>_invoices/migration.sql` (generated, then edited), `apps/api/test/invoice-schema.int.test.ts`

**Interfaces:**
- Produces:
  - `enum PaymentMethod { CASH CARD CHECK OTHER }`
  - `model Invoice`, with these columns:
    - `id` uuid
    - `workOrderId`, `locationId` (uuid FKs)
    - `number String`
    - `issuedAt DateTime @default(now())`
    - `issuedById` uuid FK to User
    - `laborCents`, `partsCents`, `taxableCents`, `taxCents`, `totalCents`, `taxRateBps`, `paidCents Int @default(0)` (all Int)
    - `snapshot Json`
    - `voidedAt DateTime?`, `voidedById` uuid? FK to User, `voidReason String?`
    - `createdAt`, `updatedAt`

    Constraints and indexes: `@@unique([locationId, number])`, `@@index([workOrderId])`, `@@index([locationId, issuedAt])`.
  - `model Payment`, with these columns:
    - `id` uuid
    - `invoiceId` uuid FK, `onDelete: Restrict`
    - `method PaymentMethod`
    - `amountCents Int`
    - `reference String?`
    - `receivedOn DateTime @db.Date`
    - `recordedById` uuid FK to User
    - `createdAt`

    Index: `@@index([invoiceId])`.
  - The relations back-reference WorkOrder, Location and User.
  - The migration ends with this hand-added line: `CREATE UNIQUE INDEX "Invoice_one_active_per_work_order" ON "Invoice" ("workOrderId") WHERE "voidedAt" IS NULL;`

- [ ] **Step 1: Write failing test** `invoice-schema.int.test.ts`. Using the 2a `work-order-fixture.ts`:
  - Insert two Invoice rows with `voidedAt: null` for the same work order through Prisma. The second throws a unique-constraint error (`P2002`).
  - Insert two rows where the first has `voidedAt` set. This succeeds.
- [ ] **Step 2: Run** `pnpm --filter api test:int invoice-schema`. Expected: FAIL.
- [ ] **Step 3: Implement** the schema. Generate the migration with `pnpm --filter api exec prisma migrate dev --name invoices --create-only`, append the partial index, then apply. Never run `prisma migrate reset`. If the dev database is stale, use `docker compose --env-file .env.dev down -v`.
- [ ] **Step 4: Run** the Step 2 command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): invoice and payment tables`

---

### Task 3: Issue invoice, reopen, invoices on the work order

**Files:**
- Create: `apps/api/src/work-orders/invoices/{snapshot.ts, snapshot.test.ts, invoice.dto.ts, invoices.service.ts, invoices.controller.ts}`, `apps/api/test/invoices.int.test.ts`
- Modify: `apps/api/src/work-orders/rules/status.ts` (and its test), `work-orders.service.ts` (`loadDetail` includes invoices; the transition guard refuses `to: 'INVOICED'`; reopen clears `completedAt`), `work-order.dto.ts`, `work-orders.module.ts`, `packages/shared/src/work-orders.ts` (the `TransitionInput` docs only)

**Interfaces:**
- Consumes:
  - `lockForUpdate`, `loadDetail`, `assertEditable` and `visibleWhere` from 2a's `WorkOrdersService`
  - `allocateNumber(tx, locationId, 'INVOICE')`
  - the 2a label helpers in `work-order.dto.ts`
  - Task 1 types and Task 2 models
- Produces:
  - `buildInvoiceSnapshot(detail: WorkOrderDetail, location: { name; address; phone; taxRateBps }, customer: { address: string | null }, vehicle: { vin: string | null }): InvoiceSnapshot` (pure)
  - `toInvoice(row): Invoice` in `invoice.dto.ts`. It derives `status` and `balanceCents` with `invoiceStatus`. Payments are ordered by `receivedOn` and then `createdAt`.
  - `InvoicesService.issue(actor, workOrderId, input: IssueInvoiceInput): Promise<WorkOrderDetail>`
  - Route: `POST /api/work-orders/:id/invoices` (ADMIN, MANAGER, ADVISOR) returns `201` with `WorkOrderDetail`.
  - `rules/status.ts` `ALLOWED` gains `COMPLETED: ['IN_PROGRESS']`. Its comment names the reopen.
  - `loadDetail` returns `invoices` (newest `issuedAt` first) for non-technicians and `[]` for technicians.

- [ ] **Step 1: Write failing unit tests:**
  - `snapshot.test.ts`: a detail with one job, one labor line and one part line that has `unitCostCents: 900` produces a snapshot whose part line has no `unitCostCents` key. Location, customer and vehicle fields are copied as given.
  - The status test: `canTransition('COMPLETED','IN_PROGRESS')` is true, and `canTransition('COMPLETED','CANCELLED')` and `canTransition('INVOICED','COMPLETED')` are false.
- [ ] **Step 2: Write failing integration tests** in `invoices.int.test.ts`, on a COMPLETED order at a location with code `DT` and 825 bps tax:
  - The advisor issues. The response has `status: 'INVOICED'`, and `invoices[0]` has `number: 'DT-INV-1001'`, `status: 'UNPAID'`, `totalCents` equal to the order's `totals.totalCents`, and `taxRateBps: 825` in the snapshot. An audit row with action CREATE exists for the Invoice.
  - Issuing on an IN_PROGRESS order gives `409 INVALID_TRANSITION`.
  - Issuing twice gives `409 INVALID_TRANSITION` (the order is already INVOICED).
  - Issuing with a stale version gives `409 STALE_VERSION`.
  - **Review Focus 2:** after issue, rename the customer, change the vehicle plate and set the location tax to 0. `GET` the order. `invoices[0].snapshot` and its money columns are unchanged.
  - `POST /transitions {to:'INVOICED'}` on a COMPLETED order gives `409 INVALID_TRANSITION`.
  - Reopen: `POST /transitions {to:'IN_PROGRESS'}` on a COMPLETED order gives 200 with `completedAt: null` and `approvedTotalCents` unchanged. Lines are editable again.
  - A technician assigned to a job gets `403` on issue. Their `GET` of the INVOICED order returns `invoices: []`.
  - **Review Focus 5:** ten concurrent issue requests on ten different COMPLETED orders at one location get `DT-INV-1001` to `DT-INV-1010`, with no duplicates.
- [ ] **Step 3: Run** `pnpm --filter api test snapshot status && pnpm --filter api test:int invoices`. Expected: FAIL.
- [ ] **Step 4: Implement.** `issue` runs in one transaction, in this order:
  1. `lockForUpdate`
  2. `canTransition` check (COMPLETED only, otherwise `INVALID_TRANSITION`)
  3. `loadDetail`
  4. `allocateNumber`
  5. read the location, customer and vehicle config through their owning services, passing `tx`
  6. create the Invoice
  7. set the status to `INVOICED`
  8. write the audit rows
  9. `loadDetail` for the response

  `taxableCents` is copied from the totals. Make `assertEditable` keep refusing INVOICED orders (2a already does).
- [ ] **Step 5: Run** the Step 3 commands. Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): issue invoice and reopen work order`

---

### Task 4: Payments and void

**Files:**
- Modify: `apps/api/src/work-orders/invoices/{invoices.service.ts, invoices.controller.ts}`
- Create: `apps/api/test/payments.int.test.ts`

**Interfaces:**
- Consumes: Task 3's service, `lockForUpdate`, Task 1's `isReceivedOnAllowed`, `invoiceStatus`.
- Produces:
  - `recordPayment(actor, workOrderId, invoiceId, input: PaymentCreateInput): Promise<WorkOrderDetail>`, route `POST /api/work-orders/:id/invoices/:invoiceId/payments` (ADMIN, MANAGER, ADVISOR), returns `201`.
  - `deletePayment(actor, workOrderId, invoiceId, paymentId, query: VersionQuery): Promise<WorkOrderDetail>`, route `DELETE /api/work-orders/:id/invoices/:invoiceId/payments/:paymentId?version=` (ADMIN, MANAGER).
  - `voidInvoice(actor, workOrderId, invoiceId, input: VoidInvoiceInput): Promise<WorkOrderDetail>`, route `POST /api/work-orders/:id/invoices/:invoiceId/void` (ADMIN, MANAGER).
- Each runs in one transaction that starts with `lockForUpdate`, so it takes and bumps `version`. It updates `Invoice.paidCents` in the same transaction as the Payment write, writes the audit rows, and returns `loadDetail`.
- An `invoiceId` that is not on this order, or a `paymentId` that is not on this invoice, returns `404`.

- [ ] **Step 1: Write failing integration tests.** The fixture is an invoiced order with total `19748` (the 2a E2E numbers at 0% tax: 1.5 h × $95.00 + 2 × $24.99 + 1 × $5.00).
  - Pay `5000` CASH with `receivedOn` today. The response invoice has `paidCents 5000`, `balanceCents 14748` and `status 'PARTLY_PAID'`.
  - **Review Focus 3:** paying `14749` gives `409 OVERPAYMENT`. Paying `14748` gives `status 'PAID'` and `balanceCents 0`. Any further payment gives `409 OVERPAYMENT`.
  - **Review Focus 1:** two payments of `14748` sent with the same version get one `201` and one `409 STALE_VERSION` (use `Promise.allSettled`). `paidCents` equals the sum of the payment rows in the database.
  - **Review Focus 4:** `receivedOn` set to the server's UTC date + 1 day is accepted. UTC date + 2 days gives `400 VALIDATION_FAILED` with `fieldErrors.receivedOn`.
  - An advisor deleting a payment gets `403`. A manager deleting one gets 200, `paidCents` drops, and an audit row with action DELETE contains the payment's amount and method.
  - Voiding with payments gives `409 INVOICE_HAS_PAYMENTS`. After the manager deletes them, the void succeeds: the order is `COMPLETED`, the invoice `status` is `'VOID'`, and `voidReason` is stored trimmed. A second void gives `409 INVOICE_VOID`. A payment on the void invoice gives `409 INVOICE_VOID`.
  - An advisor voiding gets `403`. A blank reason gives `400`.
  - **Review Focus 5:** void, reopen, add a part line, complete, approve changes if flagged, and issue again. The order has two invoices: the newest is `DT-INV-1002` and UNPAID, and the older is `DT-INV-1001` and VOID.
  - A technician gets `403` on all three routes.
- [ ] **Step 2: Run** `pnpm --filter api test:int payments`. Expected: FAIL.
- [ ] **Step 3: Implement.** Guard order for a payment, after the lock:
  1. The invoice is found on this order, else `404`.
  2. It is not void, else `INVOICE_VOID`.
  3. `isReceivedOnAllowed(receivedOn, new Date())`, else `400` on `receivedOn`.
  4. `amountCents ≤ balanceCents`, else `OVERPAYMENT`.
- [ ] **Step 4: Run** the Step 2 command, then the full `pnpm --filter api test:int`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): payments and invoice void`

---

### Task 5: Invoice PDF and renderer hardening

**Files:**
- Create: `apps/api/src/work-orders/invoices/{invoice-html.ts, invoice-html.test.ts}`, `apps/api/test/invoice-pdf.int.test.ts`
- Modify: `invoices.controller.ts`, `apps/api/src/pdf/pdf.service.ts`, `apps/api/test/pdf.int.test.ts`, `apps/api/Dockerfile`

**Interfaces:**
- Consumes: `escapeHtml`, `PdfService.render`, the money formatter used by `estimate-html.ts`, and the `Invoice` type.
- Produces:
  - `renderInvoiceHtml(invoice: Invoice, printedAt: Date): string` (pure). It reads only `invoice.snapshot` and the invoice's own fields. It shows:
    - the `<h1>` "Invoice" and the number;
    - the issue date;
    - the location's details, the customer, the vehicle and its VIN;
    - the jobs and lines;
    - the labor, parts, tax and total amounts;
    - a payments table with received date, method, reference and amount;
    - the amount paid and the balance due.

    When void, it adds an element with `class="void-stamp"` and text `VOID`, plus the reason.
  - Route: `GET /api/work-orders/:id/invoices/:invoiceId/invoice.pdf` (ADMIN, MANAGER, ADVISOR). It returns `200 application/pdf`, `Content-Disposition: inline; filename="invoice-<number>.pdf"`, for active and void invoices alike.
  - `PdfService`:
    - launch args always include `--disable-dev-shm-usage`;
    - `render` waits while 2 renders are in flight (a small FIFO semaphore inside the service);
    - a failed render releases its slot.

- [ ] **Step 1: Write failing tests:**
  - `invoice-html.test.ts`:
    - A snapshot customer `O'Brien & Sons <b>Ltd</b>` prints escaped.
    - A payment reference `<img src=x>` prints escaped.
    - A void invoice contains `void-stamp` and the reason; an active one doesn't.
    - The output contains `DT-INV-1001`, `$197.48` and the balance.
  - `pdf.int.test.ts`: start 5 renders at once while counting concurrently open contexts through an instrumented subclass or spy. The maximum observed is 2. All 5 return `%PDF-`. A render whose HTML makes `setContent` throw (spy) releases its slot, and the next render succeeds.
  - `invoice-pdf.int.test.ts`:
    - The advisor gets `200`, `application/pdf`, and a body starting with `%PDF-`.
    - A technician gets `403`.
    - A void invoice still returns 200.
    - **Review Focus 2:** after the customer is renamed, the rendered HTML (call `renderInvoiceHtml` on the `GET` detail's invoice) still shows the old name.
- [ ] **Step 2: Run** `pnpm --filter api test invoice-html && pnpm --filter api test:int pdf invoice-pdf`. Expected: FAIL. Chromium launches here. Ruling R2 from 2a applies: warn the user and make no workarounds.
- [ ] **Step 3: Implement.** In the Dockerfile:
  - find the chromium version in the built image with `docker compose --env-file .env.dev --profile app run --rm --entrypoint sh api -c 'chromium --version'`;
  - pin the apk package to that version (`chromium=<version>`);
  - add a comment naming the `playwright-core` version it was checked against.

  If alpine doesn't keep old versions, so a pin would break future builds, don't pin. Instead write that reason in the comment and in the report.
- [ ] **Step 4: Run** the Step 2 commands. Then run `docker compose --env-file .env.dev --profile app down -v && docker compose --env-file .env.dev --profile app up -d --build --wait`, fetch an invoice PDF through `http://localhost:8080`, check for `%PDF-`, and run `down -v`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): invoice PDF; cap concurrent renders`

---

### Task 6: Invoices list and advisors endpoints

**Files:**
- Modify: `invoices.service.ts`, `invoices.controller.ts` (a second controller class for `/invoices` is fine), `apps/api/src/users/users.service.ts`, `apps/api/src/users/users.module.ts`
- Create: `apps/api/src/users/advisors.controller.ts`, `apps/api/test/invoices-list.int.test.ts`, `apps/api/test/advisors.int.test.ts`

**Interfaces:**
- Produces:
  - `InvoicesService.list(viewer, query: InvoiceListQuery): Promise<Page<InvoiceSummary>>`
  - `GET /api/invoices` (ADMIN, MANAGER, ADVISOR)
  - `UsersService.findAdvisors(locationId: string): Promise<AdvisorOption[]>`
  - `GET /api/advisors?locationId=` (ADMIN, MANAGER)
- Status filters in Prisma use field references (`prisma.invoice.fields.totalCents`):

  | Filter | Condition |
  |---|---|
  | `OUTSTANDING` | `voidedAt: null, paidCents < totalCents` |
  | `UNPAID` | `voidedAt: null, paidCents: 0` |
  | `PARTLY_PAID` | `voidedAt: null, paidCents > 0, paidCents < totalCents` |
  | `PAID` | `voidedAt: null, paidCents >= totalCents` |
  | `VOID` | `voidedAt: not null` |
  | `ALL` | no condition |

  The location goes through `LocationScope`, so an out-of-scope `locationId` returns 404, as the 2a list does.

- [ ] **Step 1: Write failing tests.**
  - `invoices-list.int.test.ts`: at one location, create one invoice in each state (unpaid, partly paid, paid, void).
    - The default (OUTSTANDING) returns unpaid and partly paid, newest first.
    - Each filter returns exactly its rows, and ALL returns 4.
    - `customerName` and `workOrder.number` are present.
    - A manager scoped to another location gets 404.
    - A technician gets 403.
  - `advisors.int.test.ts`: at location A, there is an advisor, a manager, a technician, an inactive advisor and an advisor assigned only to location B.
    - The admin gets the advisor and the manager (plus admins with access), sorted by name.
    - A manager gets the same.
    - An advisor gets 403.
- [ ] **Step 2: Run** `pnpm --filter api test:int invoices-list advisors`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the Step 2 command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): invoices list and advisors lookup`

---

### Task 7: Web — new work order form leftovers

**Files:**
- Modify: `apps/web/src/work-orders/NewWorkOrderPage.tsx`, `NewWorkOrderPage.test.tsx`, `apps/web/src/work-orders/api.ts`

**Interfaces:**
- Consumes: `GET /api/advisors`, plus `WorkOrderCreateInput.advisorId` and `promisedAt`, which already exist in 2a.
- Produces: `useAdvisors(locationId: string, enabled: boolean)` in `work-orders/api.ts`.

- [ ] **Step 1: Write failing tests:**
  - For a MANAGER, an "Advisor" select lists the mocked advisors and defaults to the current user. Choosing another sends `advisorId`.
  - For an ADVISOR, there is no select, no `/advisors` request, and no `advisorId` in the body.
  - A "Promised" `datetime-local` input, when filled, sends `promisedAt` as an ISO string ending in `Z`. When empty, it is omitted.
- [ ] **Step 2: Run** `pnpm --filter web test NewWorkOrderPage`. Expected: FAIL.
- [ ] **Step 3: Implement.** Reuse the `datetime-local` conversion from 2a's `HeaderEditor`. Move it into a shared helper if it is inline.
- [ ] **Step 4: Run** `pnpm --filter web test && pnpm --filter web typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): advisor picker and promised time on new work order`

---

### Task 8: Web — invoice panel on the work order page

**Files:**
- Create: `apps/web/src/work-orders/invoices/{InvoicePanel.tsx, PaymentForm.tsx, VoidInvoiceModal.tsx, InvoiceHistory.tsx, InvoicePanel.test.tsx}`
- Modify: `apps/web/src/work-orders/WorkOrderPage.tsx`, `StatusActions.tsx` (and its test), `apps/web/src/work-orders/status.ts` (if `INVOICED` needs a label)

**Interfaces:**
- Consumes:
  - 2a's `run` queue / `useWorkOrderMutation`. Every call passes the version from the cache.
  - `dollarsToCents` and `formatCurrency` from `src/money.ts`.
  - Tasks 3–5 routes.
- Behavior:
  - **COMPLETED:** `StatusActions` shows "Issue invoice" (advisor and above), which POSTs `/invoices`, and "Reopen", which POSTs a transition to `IN_PROGRESS`.
  - **Panel:** when an active invoice exists, `InvoicePanel` shows:
    - the number, issue date and a status badge (Unpaid, Partly paid, Paid or Void);
    - the labor, parts, tax and total amounts taken from the invoice, not from `order.totals`;
    - the amount paid and the balance due;
    - a payments table with received date, method, reference, amount and recorded by;
    - "Print invoice", an anchor with `target=_blank rel=noopener` to the PDF route.
  - **PaymentForm:** shown while the balance is above 0. The method select defaults to Card. The amount input is in dollars and defaults to the balance. "Received on" is a date input that defaults to the browser's local today and has `max` set to the local today. Reference is optional.
  - **Manager actions:** managers and admins see a delete control on each payment, with a confirm. They also see "Void invoice", which opens a modal with a required reason. The button is disabled while payments exist, with the text "Delete payments before voiding".
  - **History:** `InvoiceHistory` lists void invoices with their number, voided date, voided by, reason and a PDF link.
  - **Technicians** see none of this.
  - **Errors:** server 409s use the 2a notification path. `STALE_VERSION` uses the 2a modal.

- [ ] **Step 1: Write failing tests** in `InvoicePanel.test.tsx`:
  - **Review Focus 3:** a partly paid invoice (total 19748, paid 5000) shows a Balance due of `$147.48`, and the amount field holds `147.48`. Submitting POSTs `{ method:'CARD', amountCents:14748, receivedOn:<local today>, version }`.
  - **Review Focus 4:** with the clock mocked to `2026-12-30T23:30:00` local time, the default `receivedOn` is `2026-12-30` (not the UTC date), and the input's `max` is `2026-12-30`.
  - An advisor sees no delete or void controls. A manager sees "Void invoice" disabled with the explanation while payments exist. With no payments, a void with a reason POSTs `{ version, reason }`.
  - A COMPLETED order shows "Issue invoice" and "Reopen". Clicking "Issue invoice" POSTs `/invoices` with `version`.
  - A void invoice appears in the history with its reason.
- [ ] **Step 2: Run** `pnpm --filter web test InvoicePanel StatusActions`. Expected: FAIL.
- [ ] **Step 3: Implement.** For the local date use `new Date()` with local getters, never `toISOString().slice(0,10)`.
- [ ] **Step 4: Run** `pnpm --filter web test && pnpm --filter web typecheck && pnpm lint`. Expected: PASS, with pristine output.
- [ ] **Step 5: Commit** `feat(web): invoice panel, payments and void`

---

### Task 9: Web — Invoices page

**Files:**
- Create: `apps/web/src/invoices/{api.ts, InvoicesPage.tsx, InvoicesPage.test.tsx}`
- Modify: `apps/web/src/routes.tsx`, `apps/web/src/layout/AppLayout.tsx` (and its test), `apps/web/src/work-orders/api.ts` (invalidate `['invoices']`)

**Interfaces:**
- Produces:
  - `useInvoices(query: InvoiceListQuery)`, with query key `['invoices', query]`.
  - The 2a `useWorkOrderMutation` success handler also invalidates `['invoices']`.
- Behavior:
  - `/invoices` is limited to ADMIN, MANAGER and ADVISOR (route guard and nav item "Invoices").
  - It uses the current location.
  - The status select offers Outstanding (default), Unpaid, Partly paid, Paid, Void and All.
  - Columns: number, work order (linked to `/work-orders/<id>`), customer, issued, total, balance and status badge.
  - Paging works like the work order list.

- [ ] **Step 1: Write failing tests:**
  - Rows render from a mocked page. Balance `14748` shows `$147.48`.
  - Changing the status to Paid refetches with `status=PAID` and resets to page 1.
  - The nav shows "Invoices" for ADVISOR and hides it for TECHNICIAN.
- [ ] **Step 2: Run** `pnpm --filter web test InvoicesPage AppLayout`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web test && pnpm --filter web typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): invoices page`

---

### Task 10: End-to-end invoicing and docs

**Files:**
- Modify: `apps/web/e2e/service-workflow.spec.ts`, `README.md`

- [ ] **Step 1: Extend the E2E.** After the existing "Completed" step:
  1. Click "Issue invoice". The panel shows a number matching `/^[A-Z]{2,4}-INV-\d{4,}$/`, the badge "Unpaid", and Balance due `$197.48`.
  2. Record a Cash payment of `100.00`. The badge reads "Partly paid" and the balance is `$97.48`.
  3. Record a Card payment, accepting the default amount. The badge reads "Paid" and the balance is `$0.00`. The payment form is gone.
  4. Open "Print invoice". The popup's response `content-type` is `application/pdf`. Await the popup and the response together.
  5. Open `/invoices` and pick the "Paid" filter. The invoice's number is listed.
- [ ] **Step 2: Run** `docker compose --env-file .env.dev --profile app down -v && docker compose --env-file .env.dev --profile app up -d --build --wait && pnpm --filter web test:e2e`. Expected: both specs PASS.
- [ ] **Step 3: Update the README** "Work orders" section with:
  - issuing invoices;
  - payments, including received-on dates and overpayment refusal;
  - manager voids and payment deletion;
  - reopening;
  - the Invoices page;
  - that technicians never see invoices.
- [ ] **Step 4: Run** `pnpm lint && pnpm typecheck && pnpm test && pnpm test:int`. Expected: PASS. Finish with `docker compose --env-file .env.dev --profile app down -v`.
- [ ] **Step 5: Commit** `test(e2e): invoicing and payments; docs`
