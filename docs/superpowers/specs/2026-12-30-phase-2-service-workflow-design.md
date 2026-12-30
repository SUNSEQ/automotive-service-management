# Phase 2: Service Workflow — Design

**Date:** 2026-12-30
**Status:** Approved
**Parent spec:** `2026-10-30-automotive-service-management-design.md` (binding). This doc records only the Phase 2 decisions that the parent spec leaves open. Where the two disagree, this doc wins for Phase 2.

## Intent

An advisor takes a car from intake to payment entirely in the app: open a work order, add jobs with labor and part lines, print an estimate, record the customer's approval, assign technicians, complete the work, issue and print an invoice, and record payments. This is the parent spec's first success criterion. It turns the app from a customer list into the tool the counter runs on.

## Goals

- Work orders with jobs, labor lines and part lines, and server-calculated totals and tax.
- The status workflow from parent spec §4, with optimistic locking (`STALE_VERSION`).
- Estimate PDF and invoice PDF.
- Invoices with snapshotted totals, manager voids, and payments with balance due.
- Technicians see only the work orders that have a job assigned to them, within their locations.

## Non-goals (Phase 2)

- No parts catalog, stock levels or reservations. Part lines are free text (part number, description, cost, price). `PartLine.partId` arrives with the catalog in Phase 3, when reservation rules apply.
- No appointments or check-in (Phase 3), and no reports (Phase 4).
- No technician shop-floor editing: technicians read, they don't change.
- No email or SMS of estimates or invoices. Users print them or save them as PDF.

## Anti-goals

- Work the customer never approved reaching an invoice without anyone noticing.
- A technician or a user from another location seeing a customer's work order they shouldn't.
- Totals computed in the browser that differ from the server's.

## Approaches considered

**Approval of added work**
1. *Approval as a single status change, lines freely editable afterwards (the parent spec as written).* Simplest, but the total can rise with no customer OK.
2. *Single approval plus a "needs re-approval" flag (chosen).* When the total rises above the approved total, the order is flagged. The advisor confirms the customer's OK, which clears the flag and records the new approved total. It's cheap and covers the real risk.
3. *Full supplemental estimates (versioned estimate documents, per-line approval).* The most faithful to dealership practice, but much more data model and UI than a counter needs today.

**Delivery**
1. *One plan for the whole phase.* Long, and nothing is usable until invoices are done.
2. *Two plans (chosen).* **2a** covers work orders, jobs, lines, statuses, the estimate PDF and the technician view. **2b** covers invoices, the invoice PDF, payments and voids. After 2a, shops can write and print estimates and track work.

The user approved approach 2 for both on 2026-12-30.

## Decisions

**Work orders (2a)**
- **Numbering:** `<location code>-<sequence>`, for example `DT-1001`. The sequence is per location, starts at 1001, and is allocated inside the create transaction from a locked counter row, so concurrent creates never collide or skip.
- **Creation:** the advisor picks a customer and one of that customer's vehicles, and enters mileage in and the complaint, with an optional promised time. Status starts at `ESTIMATE`. The advisor is the creating user unless an admin or manager picks another advisor.
- **Lines:** labor lines default `rateCents` to the location's labor rate and `taxable` to the location's `laborTaxable`. Part lines default `taxable` to true. Lines are editable in `ESTIMATE`, `APPROVED` and `IN_PROGRESS` only.
- **Totals:** computed only on the server, by a pure function. Line amount = hours × rate or quantity × unit price, rounded half-up to the cent. Tax = location tax rate × the sum of taxable line amounts, rounded half-up once per work order, not per line. Every API response that returns a work order includes its totals. The web never computes totals itself.
- **Statuses:** the transitions in parent spec §4, enforced by a pure transition table. Each transition is audited and requires the current `version`.
- **Re-approval:** moving to `APPROVED` snapshots `approvedTotalCents`. While the order is `APPROVED` or `IN_PROGRESS`, any change that makes the total exceed `approvedTotalCents` sets `needsReapproval`. A "Customer approved changes" action by an advisor or above clears the flag and re-snapshots the total; it is audited. A total that drops never sets the flag. *Call made by Claude:* `COMPLETED` is refused with `409 REAPPROVAL_REQUIRED` while the flag is set, so unapproved work can't reach an invoice.
- **Estimate PDF:** printable at any status before `INVOICED`. It shows the shop location's details, customer, vehicle, jobs and lines, and totals. Rendered from an HTML template by Playwright Chromium in the API container (parent spec §3).
- **Technicians:**
  - The work order list and detail return only orders with at least one job assigned to the requesting technician, within their locations. Anything else returns 404.
  - Technicians can't create, edit or transition orders.
  - They see customer name and vehicle only as part of a work order. Customer and vehicle routes stay advisor-and-up, as today.
  - The web shows technicians a "My jobs" list.
- **Location scope:** every work order query applies `LocationScope`, and out-of-scope means 404. Before any work order code, add the scope tests the Phase 1 final review asked for: empty scope and class-level `@Roles`.

**Invoicing and payments (2b)**
- **Issuing:** issuing on a `COMPLETED` order creates the Invoice with snapshotted subtotal, tax and total, plus a frozen copy of its lines for the PDF, and sets the order to `INVOICED`, in one transaction. One active invoice per work order.
- **Invoice numbering:** `<location code>-INV-<sequence>`, a separate per-location counter starting at 1001.
- **Payments:** CASH, CARD, CHECK or OTHER, with an optional reference. Balance due = total − payments. An overpaying payment returns `409 OVERPAYMENT`. A manager or above can delete a payment, and it is audited.
- **Voids:** manager or above, with a required reason. A void is refused with `409 INVOICE_HAS_PAYMENTS` while payments exist. Voiding returns the order to `COMPLETED`.
- **Invoice PDF:** same renderer and template style as the estimate, marked VOID when voided.

## Constraints

Everything in the parent spec: the stack, roles, `LocationScope`, the audit log in the same transaction, integer cents, the error shape, and the open-source-only rule. Also the Phase 1 conventions: shared Zod schemas for every request, `AppError` codes, and the test harness. Any new error codes join the shared `ErrorCode` union.

## Left to the builder

The exact page layouts in Mantine, the PDF template styling, the Prisma model and index details beyond what's stated, and how the Chromium renderer is started and reused inside the API process. The API image must stay non-root.
