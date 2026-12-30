# Phase 2b: Invoices and Payments — Design

Status: approved by the user on 2026-12-30 ("sounds right, run with it").
Parent: `2026-12-30-phase-2-service-workflow-design.md`. Its "Invoicing and payments (2b)" decisions are binding. This document adds the screens, the rules that section left open, and the 2a leftovers folded into 2b.

## Intent

Close the loop the Phase 2 design promised. An advisor takes a car from intake to payment entirely in the app. After 2a, shops can estimate, approve and complete work. 2b lets them bill it, take money and see what is still owed.

## Goals

- Issue an invoice on a completed work order, with frozen totals and lines.
- Record payments and show the balance due.
- Let managers void an invoice or delete a payment, with an audit trail.
- Print an invoice PDF.
- Give the counter an Invoices page showing what is outstanding.
- Clear the 2a leftovers that touch the same screens or code (see below).

## Non-goals

- No email or SMS (parent spec).
- No refunds, credit notes, partial voids or payment editing. A wrong payment is deleted by a manager and re-entered.
- No card processing. The app records that a card payment happened; it does not take cards.
- No accounting export.
- Technicians get nothing new. They never see invoices or payments.

## Anti-goals

- An invoice total that changes after issue. Snapshotted means frozen, even if the location's tax rate, labor rate or the order's lines change later.
- Money silently disappearing: every void and every payment deletion is audited, with who, when and why.
- Balance or status computed in the browser.

## Approaches

1. **Invoice panel on the work order page, plus an Invoices list page (chosen).** The counter works the car's order as it does today, and the list answers "who owes us". The user approved this.
2. *Invoices only on the work order page.* Less to build, but there is no way to see outstanding balances across orders.
3. *A separate invoice detail page per invoice.* Duplicates the work order page and splits the advisor's attention.

## Decisions (parent spec, restated for the builder)

- **Issuing:** advisor and above, on a `COMPLETED` order. One transaction does all of the following:
  - creates the Invoice with snapshotted labor, parts, tax and total cents;
  - snapshots the tax rate in basis points;
  - stores a frozen copy of the jobs and lines (what the PDF and the panel show);
  - allocates the number;
  - sets the order to `INVOICED`;
  - writes the audit row.

  It requires the order's `version`. Only one active (non-void) invoice is allowed per work order.
- **Numbering:** `<location code>-INV-<sequence>`, per location, starting at 1001. It reuses the 2a counter (`allocateNumber(tx, locationId, kind)`) with a new kind.
- **Payments:** advisor and above can record one. Fields:
  - method: CASH, CARD, CHECK or OTHER;
  - amount in cents, greater than 0;
  - optional reference (max 100 characters).

  Balance due = total − sum of payments. A payment above the balance returns `409 OVERPAYMENT`. A payment on a void invoice returns `409 INVOICE_VOID`. A manager or above can delete a payment, and the deletion is audited.
- **Voids:** manager or above, with a required reason (1–500 characters). A void returns `409 INVOICE_HAS_PAYMENTS` while payments exist. Voiding marks the invoice void (records who, when and the reason) and returns the order to `COMPLETED`, in one transaction, audited.
- **Invoice PDF:**
  - same renderer and template style as the estimate;
  - shows the invoice number and issue date, payments, and the balance due;
  - is stamped VOID when voided;
  - is available to advisor and above, never to technicians.

## Decisions added in 2b

**Calls made by Claude, approved with the design:**

- **Invoice status is derived, never stored:**
  - VOID if voided;
  - otherwise PAID if the balance is 0;
  - PARTLY_PAID if some has been paid;
  - otherwise UNPAID.
- **Reopen after a void.** A `COMPLETED` order is locked for edits in 2a, so a void alone can't fix a wrong line. 2b adds one transition, `COMPLETED → IN_PROGRESS` ("Reopen"):
  - advisor and above, audited, requires `version`;
  - the order becomes editable again;
  - completing it again goes through the existing completion and re-approval guards;
  - re-issuing creates a new invoice with a new number;
  - voided invoices stay attached to the order as history.
- **Work order page, Completed:** an "Issue invoice" button (advisor and above). Reopen sits next to it.
- **Work order page, once issued:** an Invoice panel shows:
  - number, issue date and status badge;
  - the totals from the invoice snapshot;
  - amount paid and balance due;
  - a payments table: date, method, reference, amount, who recorded it;
  - a "Record payment" form, where the amount defaults to the balance due;
  - "Print invoice".

  Managers also get a delete control on each payment (with confirm) and a "Void invoice" button with a reason box. The button is disabled with an explanation while payments exist.
- **Invoice history:** voided invoices are listed under the panel (number, voided date, by whom, reason) with a link to their PDF.
- **Invoices page** (`/invoices`, advisor and above):
  - lists invoices for the current location;
  - filters by derived status (unpaid, partly paid, paid, void); the default is "unpaid + partly paid";
  - columns: number, work order number (linked), customer, issued date, total, balance due, status;
  - newest first;
  - nav item "Invoices".
- **Concurrency:** payments and voids change the invoice and must not race. Payment create, payment delete and void all take the work order's `version` and bump it, using the same `lockForUpdate` as every other mutation. Two people recording payments at once get `409 STALE_VERSION` on the second, never an overpayment.
- **Totals on the work order** stay live (2a rules). The invoice's totals are its own snapshot, and the panel and PDF show the invoice's numbers once issued.

**Settled after the builder check (calls made by Claude):**

- **The invoice freezes everything it prints.** At issue time the snapshot records:
  - the customer's name, company and address;
  - the vehicle label, VIN, plate and mileage in;
  - the location's name, address, phone and tax rate;
  - the jobs and lines.

  The invoice panel and the PDF read only the snapshot. Editing a customer or a location never changes an issued invoice, even a void one.
- **Locking after issue.** An `INVOICED` order stays locked for every edit, header included, as `assertEditable` already does in 2a.
- **Versions.** Payment create, payment delete and void each take the work order's `version` and bump it. Each returns the full `WorkOrderDetail`, which now embeds its invoices (active and voided, with payments and the derived balance and status). The web keeps using `useWorkOrderMutation`, and its queue chains actions.
- **Transitions:**
  - Nothing cancels a `COMPLETED` or `INVOICED` order.
  - The only way out of `INVOICED` is a void, which needs zero payments.
  - A fully paid invoice is final. To correct it: a manager deletes the payments, voids the invoice and reopens the order; an advisor then fixes it, completes it, issues a new invoice and re-records the payments. This fits the "no refunds" non-goal.
- **Reopen keeps `approvedTotalCents`.** It already equals the last amount the customer agreed to, so the order is flagged only if the total rises above that.
- **Invoices page:**
  - covers the location selected in the header, the same as the Work orders page;
  - paged like the work order list, newest first;
  - status filter options: Outstanding (the default, meaning unpaid and partly paid), Unpaid, Partly paid, Paid, Void and All;
  - no customer search and no totals row in 2b.
- **Advisor picker data.** A new `GET /api/advisors?locationId=` mirrors `/technicians`. It returns active users with ADMIN, MANAGER or ADVISOR roles who can access that location. Admin and manager can call it.

**Payment received date (user's decision, 2026-12-30):**
- A payment has a `receivedOn` calendar date (date only, no time).
- In the form it defaults to today and may be any earlier day, but never a future day. The API returns `400 VALIDATION_FAILED` for a future date, judged against the server's current UTC date plus one day of tolerance for time zones.
- The panel, the payments table and the PDF show `receivedOn`.
- `createdAt` and the recording user are still stored and audited.

**2a leftovers folded into 2b (user-approved):**
- **New work order form:**
  - an advisor picker, for admin and manager only, defaulting to self;
  - an optional promised-time field (the API already accepts both).
- **CI:** build `packages/shared` once at the root before the per-app typecheck and test steps. This removes the concurrent-tsup race.
- **Chromium:**
  - add `--disable-dev-shm-usage`;
  - cap concurrent renders at 2 (a small in-process queue);
  - pin alpine `chromium` to a version compatible with the pinned `playwright-core`, or document why it can't be.

**Still deferred** (from the 2a ledger): the `(locationId, createdAt)` index, LineForms deduplication, the job-delete cascade audit, and HeaderEditor's base-version capture.

## Constraints

Everything in the parent spec and Phase 1 conventions:
- shared Zod schemas for every request;
- `AppError` codes, with new codes joining the shared `ErrorCode` union;
- `LocationScope`, so out-of-scope means 404;
- audit in the same transaction;
- integer cents;
- a non-root API image;
- open-source dependencies only.

## Left to the builder

- Prisma model and index details;
- how the frozen line copy is stored (JSON column or child rows);
- the PDF styling;
- Mantine layouts;
- the exact page-size defaults.
