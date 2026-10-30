# Automotive Service Management — Design

**Date:** 2026-10-30
**Status:** Draft for review

## 1. Purpose

A web application for running the service operation of a single organization — from one independent repair shop up to a multi-location dealership service department. It replaces paper and spreadsheets for customer/vehicle records, repair orders, estimates, invoicing, scheduling, parts inventory and reporting.

### Users

Front-counter and back-office staff on desktop browsers:

| Role | Can do |
|---|---|
| Admin | Everything, all locations; manage users, locations, rates |
| Manager | Everything within assigned locations, including reports, purchasing, voiding invoices |
| Advisor | Customers, vehicles, appointments, work orders, estimates, invoices, payments within assigned locations |
| Technician | Read work orders and appointments assigned to them within assigned locations (account exists for assignment and future shop-floor use) |

### Constraints

- One organization, one database. Not multi-tenant SaaS.
- Desktop browsers only (latest Chrome, Edge, Firefox). No mobile, offline, or customer portal.
- Open-source stack only.
- No external integrations: payments are recorded manually, invoices/estimates are printed or saved as PDF.
- Container-based deployment, hosting-agnostic.

### Assumptions

- Up to ~10 locations and a few hundred staff users; one API instance and one database are sufficient.
- Single currency. Sales tax is one configurable percentage per location, applied to taxable lines (parts taxable by default; labor taxable per location setting).
- No formal compliance regime; baseline security (hashed passwords, role and location enforcement, audit log).

### Success criteria

- An advisor can take a vehicle from intake through estimate, approval, work, invoice and payment entirely in the app.
- Stock levels reflect parts reserved and used on work orders and received on purchase orders.
- Managers can see revenue, car count, average repair order and technician billed hours per location and period.
- Non-admin users can never see or change data for locations they are not assigned to.

## 2. Delivery phases

The whole system is designed up front; implementation is phased, each phase deployable and useful on its own. Each phase gets its own implementation plan.

1. **Foundation** — monorepo, Docker Compose, CI, auth/sessions, users & roles, locations, customers, vehicles, audit log.
2. **Service workflow** — work orders, jobs, labor/part lines, estimate PDF, status workflow, invoices, invoice PDF, payments.
3. **Shop operations** — service bays, appointment calendar and check-in, parts catalog, stock levels, reservations, suppliers, purchase orders, receiving.
4. **Reporting** — revenue, car count, average repair order, technician billed hours, low-stock and open work order reports.

## 3. Architecture

### Stack

| Concern | Choice |
|---|---|
| Language | TypeScript everywhere |
| Monorepo | pnpm workspaces |
| Frontend | React + Vite, React Router, TanStack Query, Mantine UI |
| Backend | NestJS (modular monolith) |
| Database | PostgreSQL 16, Prisma ORM + migrations |
| Validation / contracts | Zod schemas in a shared package |
| Auth | Email + password, argon2 hashing, server-side sessions in Postgres, HTTP-only cookie |
| PDF | HTML templates rendered with Playwright Chromium in the API container |
| Logging | pino (structured JSON) |
| Testing | Vitest, Testcontainers (Postgres), Playwright E2E |
| CI | GitHub Actions |
| Runtime | Docker Compose: `web` (nginx serving static build, proxying `/api`), `api`, `postgres` |

### Repository layout

```
apps/
  web/        React SPA
  api/        NestJS service
packages/
  shared/     Zod schemas, DTO types, enums, money helpers
docker-compose.yml
docs/
```

### Backend modules

`auth` · `users` · `locations` · `customers` · `vehicles` · `work-orders` · `invoicing` · `scheduling` · `inventory` · `reporting` · `audit`

Rules:
- Each module owns its tables. Other modules call its exported service; they never query its tables directly. (`reporting` is the exception: it runs read-only SQL across tables.)
- Controllers are thin: validate input with shared Zod schemas, check roles, delegate to a service.
- Business rules (totals, status transitions, stock math) live in pure functions with no framework or DB dependencies so they can be unit tested.

### Access control

- `RolesGuard` checks the route's required roles against the session user.
- `LocationScope` resolves the user's permitted location IDs per request (all for admins). Services take that scope and apply it to every query on location-owned data; a request for a record outside scope returns 404.
- The web app keeps a "current location" selector for users with access to more than one location; it is a UI convenience — the API enforces scope independently.

### Audit

Every create, update, status change and delete on business records writes an `AuditLog` row: user, entity type, entity ID, action, changed fields (before/after JSON), timestamp. Written in the same transaction as the change.

## 4. Data model

All tables have `id` (UUID), `createdAt`, `updatedAt`. Money is stored as integer cents. Quantities of parts are decimals (to allow fluids by litre); labor hours are decimals to two places.

### Foundation

- **Location** — name, code (short prefix, e.g. `DT`), address, phone, taxRate (basis points), laborRateCents, laborTaxable (bool), active.
- **User** — name, email (unique), passwordHash, role (`ADMIN | MANAGER | ADVISOR | TECHNICIAN`), active.
- **UserLocation** — userId, locationId (unique pair).
- **Session** — id, userId, expiresAt, lastSeenAt.
- **Customer** — firstName, lastName, companyName?, phone, email?, address?, notes?. Shared across locations.
- **Vehicle** — customerId, vin? (unique when present), year, make, model, trim?, licensePlate?, color?, lastMileage?.
- **AuditLog** — userId, entityType, entityId, action, changes (JSON), createdAt.

### Service workflow

- **WorkOrder** — number (unique per location, `<code>-<sequence>`), locationId, customerId, vehicleId, advisorId, mileageIn, complaint, status, version (optimistic lock), promisedAt?, completedAt?.
- **WorkOrderJob** — workOrderId, title, technicianId?, cause?, correction?, sortOrder.
- **LaborLine** — jobId, description, hours, rateCents, taxable.
- **PartLine** — jobId, partId? (inventory link), partNumber, description, quantity, unitCostCents, unitPriceCents, taxable.
- **Invoice** — workOrderId (one active invoice per work order), number (unique per location), subtotalCents, taxCents, totalCents, issuedAt, issuedById, voidedAt?, voidedById?, voidReason?.
- **Payment** — invoiceId, amountCents, method (`CASH | CARD | CHECK | OTHER`), reference?, receivedAt, recordedById.

Work order status transitions:

```
ESTIMATE ──► APPROVED ──► IN_PROGRESS ──► COMPLETED ──► INVOICED
    │            │              │
    └────────────┴──────────────┴──► CANCELLED
```

- Lines are editable in `ESTIMATE`, `APPROVED` and `IN_PROGRESS`; read-only from `COMPLETED` onward.
- `COMPLETED` requires at least one job and every job to have at least one line.
- Voiding an invoice (manager+) returns the work order to `COMPLETED` so it can be corrected and reissued. Payments on a voided invoice must be removed or moved first.

### Shop operations

- **ServiceBay** — locationId, name, active.
- **Appointment** — locationId, customerId, vehicleId, bayId?, technicianId?, startsAt, endsAt, reason, status (`SCHEDULED | CHECKED_IN | NO_SHOW | CANCELLED`), workOrderId?.
- **Part** — partNumber (unique), description, defaultCostCents, defaultPriceCents, taxable, active.
- **StockLevel** — partId, locationId (unique pair), onHand, reserved, reorderPoint, reorderQty.
- **StockMovement** — partId, locationId, type (`RECEIPT | ISSUE | ADJUSTMENT | RESERVE | RELEASE`), quantity, workOrderId?, purchaseOrderId?, userId, note?, createdAt. Append-only.
- **Supplier** — name, contactName?, phone?, email?, accountNumber?.
- **PurchaseOrder** — locationId, supplierId, number, status (`DRAFT | ORDERED | RECEIVED | CANCELLED`), orderedAt?, receivedAt?.
- **PurchaseOrderLine** — purchaseOrderId, partId, quantityOrdered, quantityReceived, unitCostCents.

Stock rules:
- `available = onHand − reserved`. Reserving more than available is rejected.
- A linked PartLine reserves stock when the work order is `APPROVED` or `IN_PROGRESS`; changing or deleting the line adjusts the reservation; cancelling releases it.
- Completing the work order converts reservations into issues (`onHand` and `reserved` both decrease).
- Receiving a purchase order increases `onHand` and writes `RECEIPT` movements. Partial receipt is supported per line.
- Every change to StockLevel writes a matching StockMovement in the same transaction.

### Reporting

No tables. Read-only SQL queries filtered by location scope and date range:
- Revenue (invoiced, net of voids) by location and period, split labor / parts / tax.
- Car count (invoiced work orders) and average repair order value.
- Technician billed hours (labor hours on jobs assigned to each technician, by invoice date).
- Open work orders by status and age.
- Low stock (available below reorder point).

Reports display in tables and can be exported as CSV.

## 5. Key flows

1. **Intake** — advisor searches customer by name/phone/plate/VIN, or creates customer and vehicle; creates work order (`ESTIMATE`) with complaint and mileage; adds jobs and labor/part lines. Server recalculates totals on each change.
2. **Estimate & approval** — advisor generates the estimate PDF, obtains customer approval offline, marks `APPROVED`.
3. **Work** — advisor assigns technicians per job, sets `IN_PROGRESS`. Inventory-linked parts are reserved.
4. **Completion** — `COMPLETED` issues reserved stock.
5. **Invoice & payment** — issuing creates the Invoice with snapshotted totals and the invoice PDF, sets `INVOICED`. Payments are recorded; balance due = total − sum(payments). Overpayment is rejected.
6. **Scheduling** — day/week calendar with columns per bay or per technician; create, drag to move/resize, cancel, mark no-show. "Check in" creates a work order prefilled from the appointment and links it.
7. **Purchasing** — low-stock list → create draft PO for a supplier → mark ordered → receive (full or partial).

## 6. Error handling

- Request validation via shared Zod schemas → `400` with field-level errors, shown inline in forms.
- Business rule violations (invalid transition, editing locked record, insufficient stock, overpayment) → `409` with a machine-readable code and human message.
- Out-of-scope or missing records → `404`. Insufficient role → `403`.
- Optimistic locking on WorkOrder via `version`; a stale update → `409 STALE_VERSION`, UI prompts to reload.
- Multi-step operations (complete work order, issue/void invoice, receive PO, check in appointment) run in a single DB transaction.
- Unexpected errors → `500` with a correlation ID logged by pino; no stack traces sent to the client.

## 7. Security

- argon2id password hashing; minimum password length 12.
- Session cookie: HTTP-only, `SameSite=Lax`, `Secure` in production; 12-hour idle expiry.
- CSRF protection via `SameSite` cookie plus required custom header on mutating requests.
- Login rate limiting per email and IP.
- Admin creates users with a temporary password; user must change it at first login.

## 8. Testing

- **Unit (Vitest):** totals and tax calculation, status transition table, stock reservation math, invoice void rules.
- **API integration (Vitest + Testcontainers Postgres):** each module's endpoints, including role checks and location scoping (a user must get 404 for another location's records).
- **E2E (Playwright):** intake → estimate → approve → in progress → complete → invoice → payment; appointment → check in → work order; PO receive updates stock.
- **CI:** lint, typecheck, unit, integration, E2E on every pull request.

## 9. Out of scope

Customer portal, technician mobile/tablet UI, offline mode, email/SMS, card processing, accounting export, VIN decoding, supplier APIs, multi-currency, multi-tenancy. The separate API and shared contracts leave room to add any of these later.
